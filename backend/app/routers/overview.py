"""Overview Command Center API (/api/overview)."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import Anomaly, Incident, Prediction, Service, Telemetry
from backend.app.services.telemetry_loop import runtime

router = APIRouter(prefix="/overview", tags=["Overview"])

RANGE_MINUTES = {"15m": 30, "1h": 60, "6h": 360, "24h": 1440, "7d": 10080}


@router.get("")
def get_overview(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    time_range: str = Query("6h", pattern="^(15m|1h|6h|24h|7d)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    services = db.query(Service).order_by(Service.tier.asc(), Service.name.asc()).all()
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(minutes=RANGE_MINUTES.get(time_range, 360))

    # Latest telemetry per service for environment
    latest_tel_map: dict[int, Telemetry] = {}
    all_recent_tel = (
        db.query(Telemetry)
        .filter(Telemetry.environment == environment, Telemetry.timestamp >= cutoff)
        .order_by(Telemetry.timestamp.asc())
        .all()
    )
    if not all_recent_tel:
        all_recent_tel = (
            db.query(Telemetry)
            .filter(Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .limit(240)
            .all()
        )
        all_recent_tel.reverse()

    for t in all_recent_tel:
        latest_tel_map[t.service_id] = t

    # Latest predictions per service
    latest_preds: dict[int, Prediction] = {}
    for p in (
        db.query(Prediction)
        .filter(Prediction.environment == environment)
        .order_by(Prediction.predicted_at.desc())
        .limit(120)
        .all()
    ):
        latest_preds.setdefault(p.service_id, p)

    # Recent anomalies
    recent_anoms = (
        db.query(Anomaly)
        .filter(Anomaly.environment == environment)
        .order_by(Anomaly.detected_at.desc())
        .limit(12)
        .all()
    )
    open_anom_count = (
        db.query(Anomaly)
        .filter(Anomaly.environment == environment, Anomaly.status.in_(["open", "investigating"]))
        .count()
    )
    latest_anom_by_svc: dict[int, Anomaly] = {}
    for a in recent_anoms:
        latest_anom_by_svc.setdefault(a.service_id, a)

    # Incidents
    active_incidents = (
        db.query(Incident)
        .filter(Incident.environment == environment, Incident.status.in_(["open", "investigating", "mitigating"]))
        .order_by(Incident.detected_at.desc())
        .all()
    )
    critical_incidents = sum(1 for i in active_incidents if i.severity == "critical")

    # Per-service health rollups
    healthy = degraded = critical = 0
    latencies, rps_list, err_list, uptimes, risk_probs = [], [], [], [], []
    service_health = []

    for svc in services:
        tel = latest_tel_map.get(svc.id)
        pred = latest_preds.get(svc.id)
        anom = latest_anom_by_svc.get(svc.id)

        lat = float(tel.response_latency_ms or 0.0) if tel else 0.0
        rps = float(tel.request_rate_rps or 0.0) if tel else 0.0
        err = float(tel.error_rate_pct or 0.0) if tel else 0.0
        cpu = float(tel.cpu_usage or 0.0) if tel else 0.0
        mem = float(tel.memory_usage or 0.0) if tel else 0.0
        up = float(tel.uptime_pct or 99.9) if tel else 99.9
        prob = float(pred.failure_probability) if pred else 0.08
        ascore = float(anom.anomaly_score) if anom else 0.12

        if err >= 3.5 or prob >= 0.72 or ascore >= 0.78:
            status = "critical"
            critical += 1
        elif err >= 1.2 or prob >= 0.45 or ascore >= 0.52:
            status = "degraded"
            degraded += 1
        else:
            status = "healthy"
            healthy += 1

        latencies.append(lat)
        rps_list.append(rps)
        err_list.append(err)
        uptimes.append(up)
        risk_probs.append(prob)

        service_health.append(
            {
                "id": svc.id,
                "slug": svc.slug,
                "name": svc.name,
                "category": svc.category,
                "tier": svc.tier,
                "status": status,
                "cpu_usage": round(cpu, 1),
                "memory_usage": round(mem, 1),
                "response_latency_ms": round(lat, 1),
                "request_rate_rps": round(rps, 0),
                "error_rate_pct": round(err, 2),
                "uptime_pct": round(up, 2),
                "failure_probability": round(prob, 3),
                "anomaly_score": round(ascore, 3),
            }
        )

    # Aggregate performance timeline by bucketed timestamp (rounded to 5 min or raw tick)
    buckets: dict[str, dict[str, list[float]]] = defaultdict(lambda: {"lat": [], "rps": [], "err": [], "cpu": []})
    for t in all_recent_tel:
        key = t.timestamp.strftime("%H:%M")
        if t.response_latency_ms is not None:
            buckets[key]["lat"].append(float(t.response_latency_ms))
        if t.request_rate_rps is not None:
            buckets[key]["rps"].append(float(t.request_rate_rps))
        if t.error_rate_pct is not None:
            buckets[key]["err"].append(float(t.error_rate_pct))
        if t.cpu_usage is not None:
            buckets[key]["cpu"].append(float(t.cpu_usage))

    perf_timeline = []
    for k in list(buckets.keys())[-28:]:
        b = buckets[k]
        avg_lat = sum(b["lat"]) / len(b["lat"]) if b["lat"] else 0.0
        sum_rps = sum(b["rps"]) if b["rps"] else 0.0
        avg_err = sum(b["err"]) / len(b["err"]) if b["err"] else 0.0
        avg_cpu = sum(b["cpu"]) / len(b["cpu"]) if b["cpu"] else 0.0
        # Derive failure risk trend from normalized composite pressure
        risk_idx = min(98.0, max(6.0, avg_lat * 0.14 + avg_err * 9.5 + avg_cpu * 0.28))
        perf_timeline.append(
            {
                "time": k,
                "latency_ms": round(avg_lat, 1),
                "throughput_rps": round(sum_rps, 0),
                "error_rate_pct": round(avg_err, 2),
                "cpu_usage": round(avg_cpu, 1),
                "risk_score": round(risk_idx, 1),
            }
        )

    sc_state = runtime.active_scenarios.get(environment, {"name": "normal"})

    return {
        "environment": environment,
        "time_range": time_range,
        "is_simulated": True,
        "active_scenario": sc_state["name"],
        "kpis": {
            "total_services": len(services),
            "healthy_services": healthy,
            "degraded_services": degraded,
            "critical_services": critical,
            "critical_incidents": critical_incidents,
            "active_incidents": len(active_incidents),
            "availability_pct": round(sum(uptimes) / max(len(uptimes), 1), 2),
            "avg_latency_ms": round(sum(latencies) / max(len(latencies), 1), 1),
            "request_throughput_rps": round(sum(rps_list), 0),
            "error_rate_pct": round(sum(err_list) / max(len(err_list), 1), 2),
            "anomaly_count": open_anom_count,
            "predicted_incident_risk": round(max(risk_probs, default=0.0) * 100.0, 1),
        },
        "health_distribution": [
            {"name": "Healthy", "value": healthy, "color": "#20C997"},
            {"name": "Degraded", "value": degraded, "color": "#F5B942"},
            {"name": "Critical", "value": critical, "color": "#F06472"},
        ],
        "performance_timeline": perf_timeline,
        "service_health": service_health,
        "recent_anomalies": [
            {
                "id": a.id,
                "service_slug": a.service.slug if a.service else "unknown",
                "service_name": a.service.name if a.service else "Unknown",
                "anomaly_score": round(float(a.anomaly_score), 3),
                "severity": a.severity,
                "summary": a.summary,
                "status": a.status,
                "detected_at": a.detected_at.isoformat(),
                "contributing_metrics": a.contributing_metrics_json,
            }
            for a in recent_anoms[:8]
        ],
        "critical_alerts": [
            {
                "id": inc.id,
                "incident_code": inc.incident_code,
                "title": inc.title,
                "severity": inc.severity,
                "status": inc.status,
                "probable_root_cause": inc.probable_root_cause,
                "confidence_score": inc.confidence_score,
                "detected_at": inc.detected_at.isoformat(),
            }
            for inc in active_incidents[:6]
        ],
        "active_models": {
            "anomaly_detector": runtime.anomaly_bundle.version if runtime.anomaly_bundle else "unloaded",
            "failure_predictor": runtime.predictor_bundle.version if runtime.predictor_bundle else "unloaded",
        },
    }
