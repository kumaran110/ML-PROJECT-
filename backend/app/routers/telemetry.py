"""Telemetry REST API + WebSocket live streaming (/api/telemetry)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import Service, Telemetry
from backend.app.services.telemetry_loop import generate_and_persist_tick, runtime

router = APIRouter(prefix="/telemetry", tags=["Telemetry"])

RANGE_MINUTES = {"15m": 45, "1h": 90, "6h": 360, "24h": 1440, "7d": 10080}


@router.get("")
def query_telemetry(
    service_slug: str = Query("order-service"),
    compare_slug: str | None = Query(None),
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    time_range: str = Query("6h", pattern="^(15m|1h|6h|24h|7d)$"),
    limit: int = Query(60, ge=10, le=300),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    svc = db.query(Service).filter(Service.slug == service_slug).first()
    if not svc:
        raise HTTPException(status_code=404, detail="Service not found.")

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=RANGE_MINUTES.get(time_range, 360))
    rows = (
        db.query(Telemetry)
        .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment, Telemetry.timestamp >= cutoff)
        .order_by(Telemetry.timestamp.desc())
        .limit(limit)
        .all()
    )
    if not rows:
        rows = (
            db.query(Telemetry)
            .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .limit(limit)
            .all()
        )
    rows.reverse()

    compare_map: dict[str, Telemetry] = {}
    if compare_slug:
        c_svc = db.query(Service).filter(Service.slug == compare_slug).first()
        if c_svc:
            c_rows = (
                db.query(Telemetry)
                .filter(Telemetry.service_id == c_svc.id, Telemetry.environment == environment)
                .order_by(Telemetry.timestamp.desc())
                .limit(limit)
                .all()
            )
            for r in c_rows:
                compare_map[r.timestamp.strftime("%H:%M")] = r

    series = []
    for r in rows:
        t_label = r.timestamp.strftime("%H:%M:%S")
        short_label = r.timestamp.strftime("%H:%M")
        comp = compare_map.get(short_label)
        series.append(
            {
                "timestamp": r.timestamp.isoformat(),
                "time": short_label,
                "time_full": t_label,
                "cpu_usage": round(float(r.cpu_usage or 0), 2),
                "memory_usage": round(float(r.memory_usage or 0), 2),
                "response_latency_ms": round(float(r.response_latency_ms or 0), 2),
                "request_rate_rps": round(float(r.request_rate_rps or 0), 1),
                "error_rate_pct": round(float(r.error_rate_pct or 0), 3),
                "network_throughput_mbps": round(float(r.network_throughput_mbps or 0), 2),
                "db_query_latency_ms": round(float(r.db_query_latency_ms or 0), 2),
                "uptime_pct": round(float(r.uptime_pct or 99.9), 3),
                "compare_latency_ms": round(float(comp.response_latency_ms or 0), 2) if comp else None,
                "compare_cpu_usage": round(float(comp.cpu_usage or 0), 2) if comp else None,
                "compare_error_rate_pct": round(float(comp.error_rate_pct or 0), 3) if comp else None,
            }
        )

    latest = series[-1] if series else {}
    return {
        "service": {"slug": svc.slug, "name": svc.name, "status": svc.status, "category": svc.category, "version": svc.version, "owner": svc.owner},
        "compare_slug": compare_slug,
        "environment": environment,
        "time_range": time_range,
        "active_scenario": runtime.active_scenarios.get(environment, {"name": "normal"})["name"],
        "latest": latest,
        "series": series,
        "is_simulated": True,
    }


@router.post("/tick")
def trigger_manual_tick(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    """Trigger an immediate simulated telemetry sample and real-time ML inference."""
    return generate_and_persist_tick(db, environment=environment)


@router.websocket("/ws")
async def telemetry_websocket(websocket: WebSocket):
    await websocket.accept()
    runtime.ws_clients.add(websocket)
    try:
        while True:
            # Keep alive; ignore client pings gracefully
            await websocket.receive_text()
    except WebSocketDisconnect:
        runtime.ws_clients.discard(websocket)
    except Exception:
        runtime.ws_clients.discard(websocket)
