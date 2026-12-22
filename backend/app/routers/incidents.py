"""Incident Management API (/api/incidents)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event, require_roles
from backend.app.models.entities import Incident, Service
from backend.app.schemas.api_schemas import IncidentCreateRequest, IncidentUpdateRequest
from backend.app.services.dependency_engine import rank_root_causes

router = APIRouter(prefix="/incidents", tags=["Incidents"])


def _serialize(inc: Incident) -> dict:
    return {
        "id": inc.id,
        "incident_code": inc.incident_code,
        "title": inc.title,
        "description": inc.description,
        "severity": inc.severity,
        "status": inc.status,
        "environment": inc.environment,
        "affected_service_slug": inc.affected_service.slug if inc.affected_service else "unknown",
        "affected_service_name": inc.affected_service.name if inc.affected_service else "Unknown",
        "probable_root_cause": inc.probable_root_cause,
        "confidence_score": inc.confidence_score,
        "detected_at": inc.detected_at.isoformat(),
        "resolved_at": inc.resolved_at.isoformat() if inc.resolved_at else None,
        "resolution_notes": inc.resolution_notes or "",
        "related_anomalies": inc.related_anomalies_json or [],
        "history": inc.history_json or [],
        "assigned_to": inc.assigned_to or "On-Call SRE",
    }


@router.get("")
def list_incidents(
    environment: str | None = Query(None),
    severity: str | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    search: str | None = Query(None),
    sort_by: str = Query("detected_at", pattern="^(detected_at|severity|confidence_score)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    q = db.query(Incident)
    if environment:
        q = q.filter(Incident.environment == environment)
    if severity:
        q = q.filter(Incident.severity == severity.lower())
    if status_filter:
        q = q.filter(Incident.status == status_filter.lower())
    if search:
        like = f"%{search}%"
        q = q.filter((Incident.title.ilike(like)) | (Incident.incident_code.ilike(like)) | (Incident.probable_root_cause.ilike(like)))

    if sort_by == "confidence_score":
        q = q.order_by(Incident.confidence_score.desc())
    elif sort_by == "severity":
        q = q.order_by(Incident.severity.asc(), Incident.detected_at.desc())
    else:
        q = q.order_by(Incident.detected_at.desc())

    rows = q.all()
    return {"incidents": [_serialize(i) for i in rows], "total": len(rows)}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_incident(
    payload: IncidentCreateRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre")),
):
    svc = db.query(Service).filter(Service.slug == payload.affected_service_slug).first()
    if not svc:
        raise HTTPException(status_code=404, detail="Affected service not found.")

    count = db.query(Incident).count()
    code = f"INC-{2410 + count}"
    rca = rank_root_causes(db, affected_service_slug=svc.slug, environment=payload.environment)
    top = rca.get("top_candidate") or {}
    now = datetime.now(timezone.utc)

    inc = Incident(
        incident_code=code,
        title=payload.title.strip(),
        description=payload.description.strip(),
        severity=payload.severity,
        status="investigating",
        environment=payload.environment,
        affected_service_id=svc.id,
        probable_root_cause=top.get("service_name", svc.name),
        confidence_score=top.get("confidence_score", 0.5),
        detected_at=now,
        related_anomalies_json=[c["service_slug"] for c in rca.get("candidates", [])[:3]],
        history_json=[
            {"at": now.isoformat(), "actor": user.full_name, "event": f"Created incident {code} for {svc.name}."},
            {"at": now.isoformat(), "actor": "CASCADEIQ Root-Cause Engine", "event": f"Top probable root cause ranked: {top.get('service_name', svc.name)} ({int(top.get('confidence_score', 0.5)*100)}% score)."},
        ],
        root_cause_report_json=rca,
        assigned_to=payload.assigned_to or user.full_name,
    )
    db.add(inc)
    db.commit()
    db.refresh(inc)
    log_audit_event(db, "INCIDENT_CREATE", user=user, resource_type="incident", resource_id=inc.incident_code)
    return _serialize(inc)


@router.patch("/{incident_id}")
def update_incident(
    incident_id: int,
    payload: IncidentUpdateRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "sre")),
):
    inc = db.query(Incident).filter(Incident.id == incident_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found.")

    history = list(inc.history_json or [])
    now_iso = datetime.now(timezone.utc).isoformat()

    if payload.status and payload.status != inc.status:
        old = inc.status
        inc.status = payload.status
        if payload.status in ("resolved", "closed"):
            inc.resolved_at = datetime.now(timezone.utc)
        history.append({"at": now_iso, "actor": user.full_name, "event": f"Status changed from '{old}' to '{payload.status}'."})

    if payload.severity and payload.severity != inc.severity:
        inc.severity = payload.severity
        history.append({"at": now_iso, "actor": user.full_name, "event": f"Severity updated to '{payload.severity}'."})

    if payload.resolution_notes is not None:
        inc.resolution_notes = payload.resolution_notes
    if payload.assigned_to is not None:
        inc.assigned_to = payload.assigned_to
    if payload.note:
        history.append({"at": now_iso, "actor": user.full_name, "event": payload.note.strip()})

    inc.history_json = history
    db.commit()
    db.refresh(inc)
    log_audit_event(db, "INCIDENT_UPDATE", user=user, resource_type="incident", resource_id=inc.incident_code, details={"status": inc.status})
    return _serialize(inc)
