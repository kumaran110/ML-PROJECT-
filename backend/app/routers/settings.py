"""Settings, Failure Scenario Injection, Global Search & Audit Logs (/api/settings)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event, require_roles
from backend.app.models.entities import Anomaly, AuditEvent, Incident, ModelVersion, Service
from backend.app.schemas.api_schemas import ScenarioRequest
from backend.app.services.telemetry_loop import generate_and_persist_tick, runtime
from data_simulator.simulator import SCENARIO_PROFILES

router = APIRouter(prefix="/settings", tags=["Settings & Control"])


@router.get("")
def get_settings(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    audits = db.query(AuditEvent).order_by(AuditEvent.created_at.desc()).limit(30).all()
    return {
        "thresholds": runtime.alert_thresholds,
        "active_scenarios": {env: val["name"] for env, val in runtime.active_scenarios.items()},
        "available_scenarios": [
            {"id": key, "label": val["label"], "root_service": val["root_service"], "description": val["description"]}
            for key, val in SCENARIO_PROFILES.items()
        ],
        "audit_events": [
            {
                "id": a.id,
                "actor_email": a.actor_email,
                "action": a.action,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "details": a.details_json,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits
        ],
    }


@router.put("/thresholds")
def update_thresholds(
    thresholds: dict[str, float],
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre")),
):
    for key in list(runtime.alert_thresholds.keys()):
        if key in thresholds:
            runtime.alert_thresholds[key] = float(thresholds[key])
    log_audit_event(db, "THRESHOLDS_UPDATE", user=user, resource_type="settings", details=runtime.alert_thresholds)
    return {"thresholds": runtime.alert_thresholds}


@router.post("/scenario")
def inject_scenario(
    payload: ScenarioRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre")),
):
    """Switch the live telemetry simulator scenario and immediately push 1 tick."""
    runtime.set_scenario(payload.environment, payload.scenario)
    tick = generate_and_persist_tick(db, environment=payload.environment)
    log_audit_event(
        db,
        "SCENARIO_INJECT",
        user=user,
        resource_type="simulator",
        resource_id=payload.scenario,
        details={"environment": payload.environment},
    )
    return {
        "status": "ok",
        "scenario": payload.scenario,
        "environment": payload.environment,
        "tick_timestamp": tick["timestamp"],
    }


@router.get("/search")
def global_search(
    q: str = Query(..., min_length=1, max_length=80),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    term = f"%{q}%"
    services = db.query(Service).filter((Service.name.ilike(term)) | (Service.slug.ilike(term))).limit(5).all()
    incidents = db.query(Incident).filter((Incident.title.ilike(term)) | (Incident.incident_code.ilike(term))).limit(5).all()
    models = db.query(ModelVersion).filter((ModelVersion.name.ilike(term)) | (ModelVersion.version.ilike(term))).limit(4).all()
    anomalies = db.query(Anomaly).filter(Anomaly.summary.ilike(term)).limit(4).all()
    return {
        "services": [{"slug": s.slug, "name": s.name, "status": s.status, "route": "/monitoring"} for s in services],
        "incidents": [{"id": i.id, "code": i.incident_code, "title": i.title, "severity": i.severity, "route": "/incidents"} for i in incidents],
        "models": [{"id": m.id, "name": m.name, "version": m.version, "route": "/models"} for m in models],
        "anomalies": [{"id": a.id, "summary": a.summary, "severity": a.severity, "route": "/anomalies"} for a in anomalies],
    }
