"""AI Anomaly Detection API (/api/anomalies)."""
from __future__ import annotations

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event, require_roles
from backend.app.models.entities import Anomaly, Service, Telemetry
from backend.app.schemas.api_schemas import AnomalyStatusRequest
from backend.app.services.telemetry_loop import runtime
from ml_engine.anomaly_detector import score_telemetry_batch

router = APIRouter(prefix="/anomalies", tags=["Anomaly Detection"])


@router.get("")
def list_anomalies(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    severity: str | None = Query(None),
    service_slug: str | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    limit: int = Query(80, ge=1, le=250),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    q = db.query(Anomaly).filter(Anomaly.environment == environment)
    if severity:
        q = q.filter(Anomaly.severity == severity.lower())
    if status_filter:
        q = q.filter(Anomaly.status == status_filter.lower())
    if service_slug:
        svc = db.query(Service).filter(Service.slug == service_slug).first()
        if svc:
            q = q.filter(Anomaly.service_id == svc.id)

    rows = q.order_by(Anomaly.detected_at.desc()).limit(limit).all()

    by_sev = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    by_svc: dict[str, int] = {}
    for r in rows:
        by_sev[r.severity] = by_sev.get(r.severity, 0) + 1
        name = r.service.name if r.service else "Unknown"
        by_svc[name] = by_svc.get(name, 0) + 1

    return {
        "model_version": runtime.anomaly_bundle.version if runtime.anomaly_bundle else "unloaded",
        "threshold": runtime.anomaly_bundle.threshold if runtime.anomaly_bundle else 0.62,
        "summary": {
            "total": len(rows),
            "by_severity": by_sev,
            "by_service": [{"service": k, "count": v} for k, v in sorted(by_svc.items(), key=lambda x: x[1], reverse=True)[:8]],
        },
        "anomalies": [
            {
                "id": r.id,
                "service_slug": r.service.slug if r.service else "unknown",
                "service_name": r.service.name if r.service else "Unknown",
                "detected_at": r.detected_at.isoformat(),
                "anomaly_score": round(float(r.anomaly_score), 4),
                "severity": r.severity,
                "model_version": r.model_version,
                "contributing_metrics": r.contributing_metrics_json,
                "summary": r.summary,
                "status": r.status,
                "is_simulated": r.is_simulated,
            }
            for r in rows
        ],
    }


@router.post("/scan")
def run_anomaly_scan(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre", "ml_engineer")),
):
    """Run an on-demand Isolation Forest scan over the latest telemetry across all services."""
    if runtime.anomaly_bundle is None:
        raise HTTPException(status_code=503, detail="Anomaly detection model is not loaded.")

    services = db.query(Service).all()
    svc_by_slug = {s.slug: s for s in services}
    rows_data = []
    for svc in services:
        tel_rows = (
            db.query(Telemetry)
            .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .limit(8)
            .all()
        )
        for t in reversed(tel_rows):
            rows_data.append(
                {
                    "service_slug": svc.slug,
                    "timestamp": t.timestamp,
                    "cpu_usage": t.cpu_usage,
                    "memory_usage": t.memory_usage,
                    "response_latency_ms": t.response_latency_ms,
                    "request_rate_rps": t.request_rate_rps,
                    "error_rate_pct": t.error_rate_pct,
                    "network_throughput_mbps": t.network_throughput_mbps,
                    "db_query_latency_ms": t.db_query_latency_ms,
                }
            )
    if not rows_data:
        return {"scanned": 0, "detected": 0}

    df = pd.DataFrame(rows_data)
    scored = score_telemetry_batch(runtime.anomaly_bundle, df)
    # Check only latest point per service to avoid duplicating historical rows
    latest_by_svc: dict[str, dict] = {}
    for item in scored:
        latest_by_svc[item["service_slug"]] = item

    created = 0
    for slug, item in latest_by_svc.items():
        if item["is_anomaly"]:
            svc = svc_by_slug[slug]
            top_m = next(iter(item["contributing_metrics"].keys()), "latency")
            db.add(
                Anomaly(
                    service_id=svc.id,
                    environment=environment,
                    detected_at=item["timestamp"],
                    anomaly_score=item["anomaly_score"],
                    severity=item["severity"],
                    model_version=item["model_version"],
                    contributing_metrics_json=item["contributing_metrics"],
                    summary=f"On-demand Isolation Forest scan flagged {top_m.replace('_', ' ')} anomaly on {svc.name} ({item['anomaly_score']:.2f}).",
                    status="open",
                    is_simulated=True,
                )
            )
            created += 1
    db.commit()
    log_audit_event(db, "ANOMALY_SCAN_RUN", user=user, resource_type="model", resource_id=runtime.anomaly_bundle.version, details={"detected": created, "env": environment})
    return {"scanned": len(latest_by_svc), "detected": created, "model_version": runtime.anomaly_bundle.version}


@router.patch("/{anomaly_id}")
def update_anomaly_status(
    anomaly_id: int,
    payload: AnomalyStatusRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre")),
):
    anom = db.query(Anomaly).filter(Anomaly.id == anomaly_id).first()
    if not anom:
        raise HTTPException(status_code=404, detail="Anomaly not found.")
    anom.status = payload.status
    db.commit()
    log_audit_event(db, "ANOMALY_STATUS_UPDATE", user=user, resource_type="anomaly", resource_id=anom.id, details={"status": payload.status})
    return {"id": anom.id, "status": anom.status}
