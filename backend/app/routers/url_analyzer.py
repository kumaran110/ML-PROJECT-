"""Live Web URL Analyzer & Real-Time Site Monitor API (/api/url-analyzer)."""
from __future__ import annotations

import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event
from backend.app.models.entities import MonitoredSite, SiteMetricSample, UrlScan
from backend.app.services.telemetry_loop import runtime
from backend.app.services.web_analyzer import (
    analyze_website_url,
    normalize_and_validate_url,
    quick_live_probe,
    score_with_ml_engine,
)

router = APIRouter(prefix="/url-analyzer", tags=["Web URL Analyzer"])


class UrlScanRequest(BaseModel):
    url: str = Field(..., min_length=3, max_length=1024)
    mode: str = Field("full", pattern="^(quick|full)$")
    monitor: bool = True
    poll_interval_sec: int = Field(20, ge=10, le=300)


class MonitoredSiteUpdate(BaseModel):
    is_active: bool | None = None
    poll_interval_sec: int | None = Field(None, ge=10, le=300)
    label: str | None = Field(None, max_length=180)


def _serialize_summary(row: UrlScan) -> dict:
    return {
        "id": row.id,
        "url": row.url,
        "final_url": row.final_url,
        "host": row.host,
        "scan_mode": row.scan_mode,
        "status": row.status,
        "health_score": row.health_score,
        "failure_risk_pct": row.failure_risk_pct,
        "security_grade": row.security_grade,
        "http_status": row.http_status,
        "latency_ms": row.latency_ms,
        "pages_checked": row.pages_checked,
        "assets_checked": row.assets_checked,
        "broken_count": row.broken_count,
        "title": row.title,
        "created_by": row.created_by,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _serialize_site(site: MonitoredSite) -> dict:
    return {
        "id": site.id,
        "url": site.url,
        "host": site.host,
        "label": site.label or site.host,
        "poll_interval_sec": site.poll_interval_sec,
        "is_active": bool(site.is_active),
        "status": site.status,
        "health_score": round(float(site.health_score or 0.0), 1),
        "failure_risk_pct": round(float(site.failure_risk_pct or 0.0), 1),
        "anomaly_score": round(float(site.anomaly_score or 0.0), 3),
        "security_grade": site.security_grade,
        "latest_http_status": site.latest_http_status,
        "latest_latency_ms": site.latest_latency_ms,
        "latest_p95_ms": site.latest_p95_ms,
        "latest_error_rate_pct": site.latest_error_rate_pct,
        "latest_payload_kb": site.latest_payload_kb,
        "broken_count": site.broken_count,
        "forecast_latency_30m": site.forecast_latency_30m,
        "last_checked_at": site.last_checked_at.isoformat() if site.last_checked_at else None,
        "created_at": site.created_at.isoformat() if site.created_at else None,
    }


@router.post("/scan", status_code=status.HTTP_201_CREATED)
async def scan_url(
    payload: UrlScanRequest,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    # Look up existing historical latencies for real ML time-series forecasting
    hist_latencies: list[float] = []
    existing_site: MonitoredSite | None = None
    try:
        norm_url, _, _ = normalize_and_validate_url(payload.url)
        existing_site = db.query(MonitoredSite).filter(MonitoredSite.url == norm_url).first()
        if existing_site:
            rows = (
                db.query(SiteMetricSample.latency_ms)
                .filter(SiteMetricSample.site_id == existing_site.id)
                .order_by(SiteMetricSample.timestamp.desc())
                .limit(30)
                .all()
            )
            hist_latencies = [float(r[0]) for r in reversed(rows) if r[0] is not None]
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    try:
        report = await analyze_website_url(
            payload.url,
            mode=payload.mode,
            history_latencies=hist_latencies,
            anomaly_bundle=runtime.anomaly_bundle,
            predictor_bundle=runtime.predictor_bundle,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Scan failed: {exc}") from exc

    now = datetime.now(timezone.utc)
    ml = report.get("ml_intelligence", {})

    scan_row = UrlScan(
        url=report["url"],
        final_url=report["final_url"],
        host=report["host"],
        scan_mode=report["scan_mode"],
        status=report["status"],
        health_score=report["health_score"],
        failure_risk_pct=report["failure_risk_pct"],
        security_grade=report["security"]["grade"],
        http_status=report["http_status"],
        latency_ms=report["latency_ms"],
        pages_checked=report["pages_checked"],
        assets_checked=report["assets_checked"],
        broken_count=report["broken_count"],
        title=(report["seo"].get("title") or "")[:300],
        report_json=report,
        created_by=user.email,
    )
    db.add(scan_row)

    site_payload = None
    if payload.monitor:
        site = existing_site or db.query(MonitoredSite).filter(MonitoredSite.url == report["url"]).first()
        if not site:
            site = MonitoredSite(
                url=report["url"],
                host=report["host"],
                label=(report["seo"].get("title") or report["host"])[:120],
                poll_interval_sec=payload.poll_interval_sec,
                is_active=True,
                created_by=user.email,
            )
            db.add(site)
            db.flush()

        site.host = report["host"]
        site.label = (report["seo"].get("title") or site.label or report["host"])[:120]
        site.is_active = True
        site.status = report["status"]
        site.health_score = report["health_score"]
        site.failure_risk_pct = report["failure_risk_pct"]
        site.anomaly_score = ml.get("anomaly_score", 0.0)
        site.security_grade = report["security"]["grade"]
        site.latest_http_status = report["http_status"]
        site.latest_latency_ms = report["latency_ms"]
        site.latest_p95_ms = report.get("p95_latency_ms", report["latency_ms"])
        site.latest_error_rate_pct = report.get("error_rate_pct", 0.0)
        site.latest_payload_kb = report.get("payload_kb", 0.0)
        site.broken_count = report.get("broken_count", 0)
        site.forecast_latency_30m = ml.get("forecast_latency_30m")
        site.last_checked_at = now
        site.latest_report_json = report

        db.add(
            SiteMetricSample(
                site_id=site.id,
                timestamp=now,
                http_status=report["http_status"],
                dns_ms=report["dns"]["dns_time_ms"],
                tls_ms=float(report["tls"].get("handshake_ms") or 0.0),
                latency_ms=report["latency_ms"],
                payload_kb=report["payload_kb"],
                error_rate_pct=report.get("error_rate_pct", 0.0),
                broken_resources=report.get("broken_count", 0),
                anomaly_score=ml.get("anomaly_score", 0.0),
                failure_probability=ml.get("ml_failure_probability", 0.0),
                is_ok=200 <= report["http_status"] < 400,
            )
        )
        db.commit()
        db.refresh(site)
        site_payload = _serialize_site(site)
    else:
        db.commit()

    db.refresh(scan_row)
    log_audit_event(db, "URL_REALTIME_SCAN", user=user, resource_type="url_scan", resource_id=scan_row.id, details={"url": report["url"], "status": report["status"], "monitored": payload.monitor})
    return {**_serialize_summary(scan_row), "site": site_payload, "report": report}


@router.get("/sites")
def list_monitored_sites(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    sites = db.query(MonitoredSite).order_by(MonitoredSite.last_checked_at.desc().nullslast(), MonitoredSite.id.desc()).all()
    return {"sites": [_serialize_site(s) for s in sites]}


@router.get("/sites/{site_id}/live")
def get_site_live_detail(site_id: int, limit: int = Query(40, ge=5, le=200), db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")

    samples = (
        db.query(SiteMetricSample)
        .filter(SiteMetricSample.site_id == site.id)
        .order_by(SiteMetricSample.timestamp.desc())
        .limit(limit)
        .all()
    )
    samples.reverse()
    return {
        "site": _serialize_site(site),
        "samples": [
            {
                "timestamp": s.timestamp.isoformat(),
                "time": s.timestamp.strftime("%H:%M:%S"),
                "http_status": s.http_status,
                "dns_ms": s.dns_ms,
                "tls_ms": s.tls_ms,
                "latency_ms": s.latency_ms,
                "payload_kb": s.payload_kb,
                "error_rate_pct": s.error_rate_pct,
                "broken_resources": s.broken_resources,
                "anomaly_score": round(float(s.anomaly_score or 0.0), 3),
                "failure_probability": round(float(s.failure_probability or 0.0), 3),
                "is_ok": bool(s.is_ok),
                "error": s.error,
            }
            for s in samples
        ],
        "report": site.latest_report_json or {},
    }


@router.post("/sites/{site_id}/probe")
async def probe_site_now(site_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")

    probe = await quick_live_probe(site.url)
    hist_rows = (
        db.query(SiteMetricSample.latency_ms)
        .filter(SiteMetricSample.site_id == site.id)
        .order_by(SiteMetricSample.timestamp.desc())
        .limit(24)
        .all()
    )
    hist_lats = [float(r[0]) for r in reversed(hist_rows) if r[0] is not None]
    report = site.latest_report_json or {}
    sec_pct = float((report.get("security") or {}).get("score_pct", 50.0))

    ml_info = score_with_ml_engine(
        latency_ms=probe["latency_ms"],
        jitter_ms=0.0,
        payload_kb=probe["payload_kb"],
        error_rate_pct=probe["error_rate_pct"],
        dns_ms=probe["dns_ms"],
        tls_ms=float((report.get("tls") or {}).get("handshake_ms") or 0.0),
        requests_checked=int(report.get("pages_checked", 1)) + int(report.get("assets_checked", 0)),
        security_score_pct=sec_pct,
        history_latencies=hist_lats,
        anomaly_bundle=runtime.anomaly_bundle,
        predictor_bundle=runtime.predictor_bundle,
    )

    sample = SiteMetricSample(
        site_id=site.id,
        timestamp=probe["timestamp"],
        http_status=probe["http_status"],
        dns_ms=probe["dns_ms"],
        tls_ms=float((report.get("tls") or {}).get("handshake_ms") or 0.0),
        latency_ms=probe["latency_ms"],
        payload_kb=probe["payload_kb"],
        error_rate_pct=probe["error_rate_pct"],
        broken_resources=site.broken_count or 0,
        anomaly_score=ml_info["anomaly_score"],
        failure_probability=ml_info["ml_failure_probability"],
        is_ok=probe["is_ok"],
        error=probe["error"],
    )
    db.add(sample)

    site.latest_http_status = probe["http_status"]
    site.latest_latency_ms = probe["latency_ms"]
    site.latest_payload_kb = probe["payload_kb"]
    site.latest_error_rate_pct = probe["error_rate_pct"]
    site.anomaly_score = ml_info["anomaly_score"]
    site.forecast_latency_30m = ml_info["forecast_latency_30m"]
    site.last_checked_at = probe["timestamp"]
    if not probe["is_ok"]:
        site.status = "critical"
    elif probe["latency_ms"] >= 900 or ml_info["anomaly_score"] >= 0.72:
        site.status = "degraded"
    else:
        site.status = "healthy"

    db.commit()
    db.refresh(site)

    event = {
        "type": "site_tick",
        "site_id": site.id,
        "host": site.host,
        "site": _serialize_site(site),
        "sample": {
            "timestamp": sample.timestamp.isoformat(),
            "time": sample.timestamp.strftime("%H:%M:%S"),
            "http_status": sample.http_status,
            "dns_ms": sample.dns_ms,
            "latency_ms": sample.latency_ms,
            "payload_kb": sample.payload_kb,
            "error_rate_pct": sample.error_rate_pct,
            "anomaly_score": ml_info["anomaly_score"],
            "failure_probability": ml_info["ml_failure_probability"],
            "is_ok": sample.is_ok,
        },
        "ml_intelligence": ml_info,
    }
    await runtime.broadcast(event)
    return event


@router.patch("/sites/{site_id}")
def update_monitored_site(site_id: int, payload: MonitoredSiteUpdate, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")
    if payload.is_active is not None:
        site.is_active = payload.is_active
    if payload.poll_interval_sec is not None:
        site.poll_interval_sec = payload.poll_interval_sec
    if payload.label is not None:
        site.label = payload.label.strip()
    db.commit()
    db.refresh(site)
    return _serialize_site(site)


@router.delete("/sites/{site_id}")
def delete_monitored_site(site_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")
    db.delete(site)
    db.commit()
    return {"status": "deleted", "id": site_id}


@router.get("/export-csv/{site_id}")
def export_site_csv(site_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")
    samples = db.query(SiteMetricSample).filter(SiteMetricSample.site_id == site.id).order_by(SiteMetricSample.timestamp.asc()).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["timestamp", "host", "http_status", "dns_ms", "tls_ms", "latency_ms", "payload_kb", "error_rate_pct", "broken_resources", "anomaly_score", "failure_probability", "is_ok"])
    for s in samples:
        writer.writerow([s.timestamp.isoformat(), site.host, s.http_status, s.dns_ms, s.tls_ms, s.latency_ms, s.payload_kb, s.error_rate_pct, s.broken_resources, s.anomaly_score, s.failure_probability, int(bool(s.is_ok))])
    buf.seek(0)
    filename = f"{site.host.replace('.', '_')}_realtime_telemetry.csv"
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.get("/history")
def list_scan_history(limit: int = Query(20, ge=1, le=50), db: Session = Depends(get_db), _user=Depends(get_current_user)):
    rows = db.query(UrlScan).order_by(UrlScan.created_at.desc()).limit(limit).all()
    return {"scans": [_serialize_summary(r) for r in rows]}


@router.get("/{scan_id}")
def get_scan_detail(scan_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    row = db.query(UrlScan).filter(UrlScan.id == scan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Scan report not found.")
    return {**_serialize_summary(row), "report": row.report_json}


@router.delete("/{scan_id}")
def delete_scan(scan_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    row = db.query(UrlScan).filter(UrlScan.id == scan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Scan report not found.")
    db.delete(row)
    db.commit()
    return {"status": "deleted", "id": scan_id}
