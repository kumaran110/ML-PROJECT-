"""Services inventory & detail API (/api/services)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import Anomaly, Prediction, Service, ServiceDependency, Telemetry

router = APIRouter(prefix="/services", tags=["Services"])


@router.get("")
def list_services(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    services = db.query(Service).order_by(Service.tier.asc(), Service.name.asc()).all()
    out = []
    for svc in services:
        tel = (
            db.query(Telemetry)
            .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .first()
        )
        pred = (
            db.query(Prediction)
            .filter(Prediction.service_id == svc.id, Prediction.environment == environment)
            .order_by(Prediction.predicted_at.desc())
            .first()
        )
        out.append(
            {
                "id": svc.id,
                "slug": svc.slug,
                "name": svc.name,
                "category": svc.category,
                "tier": svc.tier,
                "owner": svc.owner,
                "region": svc.region,
                "version": svc.version,
                "description": svc.description,
                "status": svc.status,
                "latest_metrics": {
                    "cpu_usage": round(float(tel.cpu_usage or 0), 1) if tel else 0,
                    "memory_usage": round(float(tel.memory_usage or 0), 1) if tel else 0,
                    "response_latency_ms": round(float(tel.response_latency_ms or 0), 1) if tel else 0,
                    "request_rate_rps": round(float(tel.request_rate_rps or 0), 0) if tel else 0,
                    "error_rate_pct": round(float(tel.error_rate_pct or 0), 2) if tel else 0,
                    "network_throughput_mbps": round(float(tel.network_throughput_mbps or 0), 1) if tel else 0,
                    "db_query_latency_ms": round(float(tel.db_query_latency_ms or 0), 1) if tel else 0,
                    "uptime_pct": round(float(tel.uptime_pct or 99.9), 2) if tel else 99.9,
                },
                "failure_probability": round(float(pred.failure_probability), 3) if pred else 0.05,
                "is_simulated": True,
            }
        )
    return {"services": out, "environment": environment}


@router.get("/{service_slug}")
def get_service_detail(
    service_slug: str,
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    svc = db.query(Service).filter(Service.slug == service_slug).first()
    if not svc:
        raise HTTPException(status_code=404, detail="Service not found.")

    tel_rows = (
        db.query(Telemetry)
        .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
        .order_by(Telemetry.timestamp.desc())
        .limit(40)
        .all()
    )
    tel_rows.reverse()

    deps_out = (
        db.query(ServiceDependency).filter(ServiceDependency.source_service_id == svc.id).all()
    )
    deps_in = (
        db.query(ServiceDependency).filter(ServiceDependency.target_service_id == svc.id).all()
    )
    anoms = (
        db.query(Anomaly)
        .filter(Anomaly.service_id == svc.id, Anomaly.environment == environment)
        .order_by(Anomaly.detected_at.desc())
        .limit(10)
        .all()
    )
    return {
        "service": {
            "id": svc.id,
            "slug": svc.slug,
            "name": svc.name,
            "category": svc.category,
            "tier": svc.tier,
            "owner": svc.owner,
            "region": svc.region,
            "version": svc.version,
            "description": svc.description,
            "status": svc.status,
            "baseline": svc.baseline_json,
        },
        "dependencies_out": [
            {"slug": d.target_service.slug, "name": d.target_service.name, "protocol": d.protocol, "weight": d.weight, "criticality": d.criticality}
            for d in deps_out
        ],
        "dependents_in": [
            {"slug": d.source_service.slug, "name": d.source_service.name, "protocol": d.protocol, "weight": d.weight, "criticality": d.criticality}
            for d in deps_in
        ],
        "telemetry": [
            {
                "timestamp": r.timestamp.isoformat(),
                "time": r.timestamp.strftime("%H:%M"),
                "cpu_usage": r.cpu_usage,
                "memory_usage": r.memory_usage,
                "response_latency_ms": r.response_latency_ms,
                "request_rate_rps": r.request_rate_rps,
                "error_rate_pct": r.error_rate_pct,
                "network_throughput_mbps": r.network_throughput_mbps,
                "db_query_latency_ms": r.db_query_latency_ms,
                "uptime_pct": r.uptime_pct,
            }
            for r in tel_rows
        ],
        "recent_anomalies": [
            {
                "id": a.id,
                "anomaly_score": round(float(a.anomaly_score), 3),
                "severity": a.severity,
                "summary": a.summary,
                "detected_at": a.detected_at.isoformat(),
                "contributing_metrics": a.contributing_metrics_json,
            }
            for a in anoms
        ],
        "is_simulated": True,
    }
