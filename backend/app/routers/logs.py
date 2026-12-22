"""Application Logs & Distributed Traces API (/api/logs)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import LogEntry, Service, TraceRecord

router = APIRouter(prefix="/logs", tags=["Logs & Traces"])


@router.get("")
def list_logs(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    service_slug: str | None = Query(None),
    level: str | None = Query(None),
    search: str | None = Query(None),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    q = db.query(LogEntry).filter(LogEntry.environment == environment)
    if service_slug:
        svc = db.query(Service).filter(Service.slug == service_slug).first()
        if svc:
            q = q.filter(LogEntry.service_id == svc.id)
    if level:
        q = q.filter(LogEntry.level == level.upper())
    if search:
        q = q.filter(LogEntry.message.ilike(f"%{search}%"))

    rows = q.order_by(LogEntry.timestamp.desc()).limit(limit).all()
    return {
        "logs": [
            {
                "id": r.id,
                "service_slug": r.service.slug if r.service else "unknown",
                "service_name": r.service.name if r.service else "Unknown",
                "level": r.level,
                "message": r.message,
                "trace_id": r.trace_id,
                "timestamp": r.timestamp.isoformat(),
                "metadata": r.metadata_json,
                "is_simulated": r.is_simulated,
            }
            for r in rows
        ]
    }


@router.get("/traces")
def list_traces(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    limit: int = Query(10, ge=1, le=40),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    rows = (
        db.query(TraceRecord)
        .filter(TraceRecord.environment == environment)
        .order_by(TraceRecord.timestamp.desc())
        .limit(limit)
        .all()
    )
    return {
        "traces": [
            {
                "trace_id": r.trace_id,
                "root_service": r.root_service,
                "timestamp": r.timestamp.isoformat(),
                "total_duration_ms": r.total_duration_ms,
                "status": r.status,
                "spans": r.spans_json,
                "is_simulated": r.is_simulated,
            }
            for r in rows
        ]
    }
