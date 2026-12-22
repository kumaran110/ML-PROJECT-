"""Root Cause Analysis Investigation API (/api/root-cause)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import TraceRecord
from backend.app.services.dependency_engine import compute_propagation_impact, rank_root_causes

router = APIRouter(prefix="/root-cause", tags=["Root Cause Analysis"])


@router.get("")
def analyze_root_cause(
    affected_service: str = Query("order-service"),
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    lookback_minutes: int = Query(180, ge=30, le=1440),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    report = rank_root_causes(db, affected_service_slug=affected_service, environment=environment, lookback_minutes=lookback_minutes)
    top_slug = (report.get("top_candidate") or {}).get("service_slug") or affected_service
    propagation = compute_propagation_impact(db, origin_slug=top_slug, environment=environment)

    latest_trace = (
        db.query(TraceRecord)
        .filter(TraceRecord.environment == environment)
        .order_by(TraceRecord.timestamp.desc())
        .first()
    )
    trace_payload = None
    if latest_trace:
        trace_payload = {
            "trace_id": latest_trace.trace_id,
            "root_service": latest_trace.root_service,
            "total_duration_ms": latest_trace.total_duration_ms,
            "status": latest_trace.status,
            "spans": latest_trace.spans_json,
            "timestamp": latest_trace.timestamp.isoformat(),
        }

    return {
        **report,
        "propagation": propagation,
        "trace": trace_payload,
        "is_simulated": True,
    }
