"""Failure Risk Prediction & Time-Series Forecasting API (/api/predictions)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user
from backend.app.models.entities import Prediction, Service, Telemetry
from backend.app.services.telemetry_loop import runtime
from ml_engine.timeseries_forecaster import build_optional_lstm_spec, forecast_series

router = APIRouter(prefix="/predictions", tags=["Failure Prediction"])


@router.get("")
def list_predictions(
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    services = db.query(Service).all()
    items = []
    for svc in services:
        pred = (
            db.query(Prediction)
            .filter(Prediction.service_id == svc.id, Prediction.environment == environment)
            .order_by(Prediction.predicted_at.desc())
            .first()
        )
        if not pred:
            continue
        # Ensure forecast series exists
        forecast = pred.forecast_series_json or []
        if not forecast:
            rows = (
                db.query(Telemetry.response_latency_ms)
                .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
                .order_by(Telemetry.timestamp.desc())
                .limit(20)
                .all()
            )
            forecast = forecast_series([float(r[0]) for r in reversed(rows) if r[0] is not None], horizon=6)

        items.append(
            {
                "id": pred.id,
                "service_slug": svc.slug,
                "service_name": svc.name,
                "category": svc.category,
                "tier": svc.tier,
                "owner": svc.owner,
                "predicted_at": pred.predicted_at.isoformat(),
                "horizon_minutes": pred.horizon_minutes,
                "failure_probability": round(float(pred.failure_probability), 4),
                "risk_level": pred.risk_level,
                "model_version": pred.model_version,
                "explanation": pred.explanation_json,
                "forecast_series": forecast,
                "is_simulated": pred.is_simulated,
            }
        )

    items.sort(key=lambda x: x["failure_probability"], reverse=True)
    return {
        "environment": environment,
        "model_version": runtime.predictor_bundle.version if runtime.predictor_bundle else "unloaded",
        "model_type": runtime.predictor_bundle.model_type if runtime.predictor_bundle else "none",
        "horizon_minutes": runtime.predictor_bundle.horizon_minutes if runtime.predictor_bundle else 30,
        "lstm_extension": build_optional_lstm_spec(),
        "predictions": items,
    }


@router.get("/{service_slug}/forecast")
def service_metric_forecast(
    service_slug: str,
    metric: str = Query("response_latency_ms", pattern="^(response_latency_ms|cpu_usage|memory_usage|error_rate_pct|db_query_latency_ms)$"),
    environment: str = Query("production", pattern="^(development|staging|production)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    svc = db.query(Service).filter(Service.slug == service_slug).first()
    if not svc:
        return {"history": [], "forecast": []}

    col = getattr(Telemetry, metric)
    rows = (
        db.query(Telemetry.timestamp, col)
        .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
        .order_by(Telemetry.timestamp.desc())
        .limit(24)
        .all()
    )
    rows.reverse()
    values = [float(r[1]) for r in rows if r[1] is not None]
    clamp_max = 100.0 if metric in ("cpu_usage", "memory_usage", "error_rate_pct") else None
    fc = forecast_series(values, horizon=6, lags=5, clamp_min=0.0, clamp_max=clamp_max)

    return {
        "service_slug": service_slug,
        "metric": metric,
        "history": [{"time": r[0].strftime("%H:%M"), "value": round(float(r[1]), 2)} for r in rows if r[1] is not None],
        "forecast": [{"time": f"+{f['horizon_min']}m", **f} for f in fc],
    }
