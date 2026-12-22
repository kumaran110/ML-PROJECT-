"""Security Sentinel API (/api/sentinel) — Permanent Deep Analyzer, Event Log, Feedback & Multi-Solutions."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event
from backend.app.models.entities import FindingFeedback, MonitoredSite, SiteEventLog, SiteMetricSample
from backend.app.services.sentinel_engine import run_deep_sentinel_scan
from backend.app.services.telemetry_loop import runtime
from backend.app.services.web_analyzer import normalize_and_validate_url

router = APIRouter(prefix="/sentinel", tags=["Security Sentinel"])


class PinUrlRequest(BaseModel):
    url: str = Field(..., min_length=3, max_length=1024)
    label: str = Field("", max_length=180)
    poll_interval_sec: int = Field(20, ge=10, le=300)


class FeedbackCreateRequest(BaseModel):
    finding_key: str = Field(..., min_length=1, max_length=160)
    finding_title: str = Field(..., min_length=1, max_length=260)
    triage_status: str = Field("acknowledged", pattern="^(open|acknowledged|resolved|accepted_risk|false_positive)$")
    rating: str = Field("helpful", pattern="^(helpful|needs_review)$")
    chosen_solution: str = Field("", max_length=160)
    comment: str = Field("", max_length=1200)


def _serialize_event(e: SiteEventLog) -> dict:
    return {
        "id": e.id,
        "site_id": e.site_id,
        "timestamp": e.timestamp.isoformat() if e.timestamp else None,
        "event_type": e.event_type,
        "severity": e.severity,
        "title": e.title,
        "detail": e.detail,
        "before_value": e.before_value,
        "after_value": e.after_value,
    }


def _serialize_feedback(f: FindingFeedback) -> dict:
    return {
        "id": f.id,
        "site_id": f.site_id,
        "finding_key": f.finding_key,
        "finding_title": f.finding_title,
        "triage_status": f.triage_status,
        "rating": f.rating,
        "chosen_solution": f.chosen_solution,
        "comment": f.comment,
        "author_email": f.author_email,
        "created_at": f.created_at.isoformat() if f.created_at else None,
    }


@router.get("/overview")
def sentinel_overview(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    sites = db.query(MonitoredSite).order_by(MonitoredSite.last_checked_at.desc().nullslast()).all()
    total_events = db.query(SiteEventLog).count()
    total_feedback = db.query(FindingFeedback).count()

    site_cards = []
    open_findings = 0
    for s in sites:
        sent = (s.latest_report_json or {}).get("sentinel") or {}
        cnt = (sent.get("counts") or {}).get("total", 0)
        open_findings += cnt
        ev_count = db.query(SiteEventLog).filter(SiteEventLog.site_id == s.id).count()
        site_cards.append(
            {
                "id": s.id,
                "url": s.url,
                "host": s.host,
                "label": s.label or s.host,
                "status": s.status,
                "is_active": bool(s.is_active),
                "security_grade": s.security_grade,
                "security_score": sent.get("security_score"),
                "health_score": s.health_score,
                "findings_count": cnt,
                "events_count": ev_count,
                "latest_latency_ms": s.latest_latency_ms,
                "latest_http_status": s.latest_http_status,
                "last_checked_at": s.last_checked_at.isoformat() if s.last_checked_at else None,
            }
        )

    return {
        "total_sites": len(sites),
        "total_events": total_events,
        "total_feedback": total_feedback,
        "open_findings": open_findings,
        "sites": site_cards,
    }


@router.post("/pin", status_code=status.HTTP_201_CREATED)
async def pin_and_scan_site(
    payload: PinUrlRequest,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """Permanently pin a website to Security Sentinel and run an immediate deep scan."""
    try:
        norm_url, host, _ = normalize_and_validate_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    site = db.query(MonitoredSite).filter(MonitoredSite.url == norm_url).first()
    if not site:
        site = MonitoredSite(
            url=norm_url,
            host=host,
            label=payload.label.strip() or host,
            poll_interval_sec=payload.poll_interval_sec,
            is_active=True,
            created_by=user.email,
        )
        db.add(site)
        db.commit()
        db.refresh(site)

    try:
        result = await run_deep_sentinel_scan(
            db, site, anomaly_bundle=runtime.anomaly_bundle, predictor_bundle=runtime.predictor_bundle
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Deep scan failed: {exc}") from exc

    log_audit_event(db, "SENTINEL_PIN_SCAN", user=user, resource_type="monitored_site", resource_id=site.id, details={"url": norm_url})
    return {"site_id": site.id, "host": site.host, **result}


@router.get("/sites/{site_id}")
def get_sentinel_dossier(site_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")

    events = db.query(SiteEventLog).filter(SiteEventLog.site_id == site.id).order_by(SiteEventLog.timestamp.desc()).limit(60).all()
    feedback = db.query(FindingFeedback).filter(FindingFeedback.site_id == site.id).order_by(FindingFeedback.created_at.desc()).limit(60).all()
    samples = db.query(SiteMetricSample).filter(SiteMetricSample.site_id == site.id).order_by(SiteMetricSample.timestamp.desc()).limit(30).all()
    samples.reverse()

    report = site.latest_report_json or {}
    return {
        "site": {
            "id": site.id,
            "url": site.url,
            "host": site.host,
            "label": site.label or site.host,
            "status": site.status,
            "is_active": bool(site.is_active),
            "poll_interval_sec": site.poll_interval_sec,
            "health_score": site.health_score,
            "failure_risk_pct": site.failure_risk_pct,
            "anomaly_score": site.anomaly_score,
            "security_grade": site.security_grade,
            "latest_http_status": site.latest_http_status,
            "latest_latency_ms": site.latest_latency_ms,
            "last_checked_at": site.last_checked_at.isoformat() if site.last_checked_at else None,
        },
        "report": report,
        "sentinel": report.get("sentinel") or None,
        "events": [_serialize_event(e) for e in events],
        "feedback": [_serialize_feedback(f) for f in feedback],
        "samples": [
            {
                "time": s.timestamp.strftime("%H:%M:%S"),
                "latency_ms": s.latency_ms,
                "anomaly_score": round(float(s.anomaly_score or 0.0), 3),
                "http_status": s.http_status,
                "is_ok": bool(s.is_ok),
            }
            for s in samples
        ],
    }


@router.post("/sites/{site_id}/deep-scan")
async def trigger_deep_scan(site_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")

    try:
        result = await run_deep_sentinel_scan(
            db, site, anomaly_bundle=runtime.anomaly_bundle, predictor_bundle=runtime.predictor_bundle
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Deep scan failed: {exc}") from exc

    log_audit_event(db, "SENTINEL_DEEP_SCAN", user=user, resource_type="monitored_site", resource_id=site.id)
    return result


@router.post("/sites/{site_id}/feedback", status_code=status.HTTP_201_CREATED)
def submit_feedback(
    site_id: int,
    payload: FeedbackCreateRequest,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Monitored site not found.")

    fb = FindingFeedback(
        site_id=site.id,
        finding_key=payload.finding_key,
        finding_title=payload.finding_title,
        triage_status=payload.triage_status,
        rating=payload.rating,
        chosen_solution=payload.chosen_solution,
        comment=payload.comment.strip(),
        author_email=user.email,
        created_at=datetime.now(timezone.utc),
    )
    db.add(fb)

    # Record user feedback as an event inside the site's permanent move log
    db.add(
        SiteEventLog(
            site_id=site.id,
            timestamp=datetime.now(timezone.utc),
            event_type="feedback",
            severity="info",
            title=f"Feedback on: {payload.finding_title[:120]}",
            detail=f"{user.email} marked '{payload.triage_status}' ({payload.rating}). {payload.comment.strip()}",
            before_value="open",
            after_value=payload.triage_status,
        )
    )
    db.commit()
    db.refresh(fb)
    return _serialize_feedback(fb)


@router.get("/sites/{site_id}/events")
def list_site_events(
    site_id: int,
    event_type: str | None = Query(None),
    limit: int = Query(80, ge=5, le=200),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    q = db.query(SiteEventLog).filter(SiteEventLog.site_id == site_id)
    if event_type:
        q = q.filter(SiteEventLog.event_type == event_type)
    rows = q.order_by(SiteEventLog.timestamp.desc()).limit(limit).all()
    return {"events": [_serialize_event(r) for r in rows]}
