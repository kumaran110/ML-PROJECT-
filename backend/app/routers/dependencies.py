"""Service Dependency Graph & Failure Propagation Intelligence API (/api/dependencies)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.services.dependency_engine import compute_propagation_impact, get_dependency_graph_payload

router = APIRouter(prefix="/dependencies", tags=["Service Dependencies"])


@router.get("")
def get_dependency_map(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    return get_dependency_graph_payload(db, environment=environment)


@router.get("/propagation/{service_slug}")
def get_failure_propagation(
    service_slug: str,
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    """Analyze Failure Propagation Intelligence starting from a suspect service."""
    return compute_propagation_impact(db, origin_slug=service_slug, environment=environment)
