"""Live telemetry simulation hub, real-time ML inference, and WebSocket broadcaster."""
from __future__ import annotations

import asyncio
import json
import random
from datetime import datetime, timezone
from typing import Any

import pandas as pd
from fastapi import WebSocket
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.models.entities import Anomaly, LogEntry, ModelVersion, Prediction, Service, Telemetry
from data_simulator.simulator import DEFAULT_SERVICES, generate_log_entry, generate_metric_point
from ml_engine.anomaly_detector import AnomalyDetectorBundle, score_telemetry_batch
from ml_engine.failure_predictor import FailurePredictorBundle, predict_failure_risk
from ml_engine.model_registry import load_model_artifact
from ml_engine.timeseries_forecaster import forecast_series


class RuntimeState:
    """In-memory runtime registry for active ML models, scenario state, and WS clients."""

    def __init__(self) -> None:
        self.anomaly_bundle: AnomalyDetectorBundle | None = None
        self.predictor_bundle: FailurePredictorBundle | None = None
        self.active_scenarios: dict[str, dict[str, Any]] = {
            "production": {"name": "db_latency_cascade", "step": 6},
            "staging": {"name": "normal", "step": 0},
            "development": {"name": "normal", "step": 0},
        }
        self.alert_thresholds: dict[str, float] = {
            "anomaly_score_warning": 0.52,
            "anomaly_score_critical": 0.78,
            "failure_prob_warning": 0.45,
            "failure_prob_critical": 0.72,
            "retention_days_telemetry": 30,
            "retention_days_logs": 14,
        }
        self.ws_clients: set[WebSocket] = set()
        self.rng = random.Random(2026)

    def load_active_models(self, db: Session) -> None:
        iso_mv = (
            db.query(ModelVersion)
            .filter(ModelVersion.model_type == "isolation_forest", ModelVersion.is_active == True)  # noqa: E712
            .order_by(ModelVersion.trained_at.desc())
            .first()
        )
        if iso_mv and iso_mv.artifact_path:
            loaded = load_model_artifact(iso_mv.artifact_path)
            if loaded is not None:
                self.anomaly_bundle = loaded

        pred_mv = (
            db.query(ModelVersion)
            .filter(ModelVersion.model_type.in_(["xgboost", "random_forest"]), ModelVersion.is_active == True)  # noqa: E712
            .order_by(ModelVersion.trained_at.desc())
            .first()
        )
        if pred_mv and pred_mv.artifact_path:
            loaded = load_model_artifact(pred_mv.artifact_path)
            if loaded is not None:
                self.predictor_bundle = loaded

    def set_scenario(self, environment: str, scenario_name: str) -> None:
        self.active_scenarios[environment] = {"name": scenario_name, "step": 2 if scenario_name != "normal" else 0}

    async def broadcast(self, payload: dict[str, Any]) -> None:
        if not self.ws_clients:
            return
        message = json.dumps(payload, default=str)
        dead: list[WebSocket] = []
        for ws in list(self.ws_clients):
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.ws_clients.discard(ws)


runtime = RuntimeState()


def generate_and_persist_tick(db: Session, environment: str = "production") -> dict[str, Any]:
    """Generate one telemetry tick for all services, run ML inference, and persist."""
    sc_state = runtime.active_scenarios.get(environment, {"name": "normal", "step": 0})
    scenario_name = sc_state["name"]
    step = sc_state["step"]
    if scenario_name != "normal":
        # Loop gentle wave between steps 2..16 so active fault scenarios stay visibly rich
        sc_state["step"] = 2 if step >= 16 else step + 1

    now = datetime.now(timezone.utc)
    services = db.query(Service).all()
    svc_by_slug = {s.slug: s for s in services}

    points: list[dict[str, Any]] = []
    for idx, svc_def in enumerate(DEFAULT_SERVICES):
        if svc_def["slug"] not in svc_by_slug:
            continue
        pt = generate_metric_point(
            service=svc_def,
            timestamp=now,
            environment=environment,
            scenario=scenario_name,
            step_in_scenario=step,
            rng=runtime.rng,
            phase_offset=idx * 0.35,
        )
        points.append(pt)
        svc = svc_by_slug[svc_def["slug"]]
        db.add(
            Telemetry(
                service_id=svc.id,
                environment=environment,
                timestamp=now,
                cpu_usage=pt["cpu_usage"],
                memory_usage=pt["memory_usage"],
                response_latency_ms=pt["response_latency_ms"],
                request_rate_rps=pt["request_rate_rps"],
                error_rate_pct=pt["error_rate_pct"],
                network_throughput_mbps=pt["network_throughput_mbps"],
                db_query_latency_ms=pt["db_query_latency_ms"],
                uptime_pct=pt["uptime_pct"],
                is_simulated=True,
            )
        )
        # Emit a structured log line on notable events or periodically
        if pt["error_rate_pct"] > 1.8 or pt["is_anomaly_gt"] or runtime.rng.random() < 0.35:
            log_d = generate_log_entry(svc_def["slug"], pt, environment=environment, rng=runtime.rng)
            db.add(
                LogEntry(
                    service_id=svc.id,
                    environment=environment,
                    timestamp=now,
                    level=log_d["level"],
                    message=log_d["message"],
                    trace_id=log_d["trace_id"],
                    metadata_json=log_d["metadata_json"],
                    is_simulated=True,
                )
            )
    db.commit()

    # Score live tick with real ML models if loaded
    new_anomalies: list[dict[str, Any]] = []
    new_predictions: list[dict[str, Any]] = []

    if points:
        tick_df = pd.DataFrame(points)
        if runtime.anomaly_bundle is not None:
            scored = score_telemetry_batch(runtime.anomaly_bundle, tick_df)
            for item in scored:
                svc = svc_by_slug.get(item["service_slug"])
                if not svc:
                    continue
                if item["is_anomaly"] and item["anomaly_score"] >= runtime.alert_thresholds["anomaly_score_warning"]:
                    top_metric = next(iter(item["contributing_metrics"].keys()), "latency")
                    summary = f"Abnormal {top_metric.replace('_', ' ')} behaviour on {svc.name} (score {item['anomaly_score']:.2f})."
                    anom = Anomaly(
                        service_id=svc.id,
                        environment=environment,
                        detected_at=now,
                        anomaly_score=item["anomaly_score"],
                        severity=item["severity"],
                        model_version=item["model_version"],
                        contributing_metrics_json=item["contributing_metrics"],
                        summary=summary,
                        status="open",
                        is_simulated=True,
                    )
                    db.add(anom)
                    new_anomalies.append({**item, "service_name": svc.name, "summary": summary})
                # Update service live status badge
                if environment == "production":
                    if item["anomaly_score"] >= runtime.alert_thresholds["anomaly_score_critical"]:
                        svc.status = "critical"
                    elif item["anomaly_score"] >= runtime.alert_thresholds["anomaly_score_warning"]:
                        svc.status = "degraded"
                    else:
                        svc.status = "healthy"

        if runtime.predictor_bundle is not None:
            preds = predict_failure_risk(runtime.predictor_bundle, tick_df)
            for p in preds:
                svc = svc_by_slug.get(p["service_slug"])
                if not svc:
                    continue
                # Generate concise latency forecast for top-risk or sampled services
                lat_rows = (
                    db.query(Telemetry.response_latency_ms)
                    .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
                    .order_by(Telemetry.timestamp.desc())
                    .limit(18)
                    .all()
                )
                lat_vals = [float(r[0]) for r in reversed(lat_rows) if r[0] is not None]
                forecast = forecast_series(lat_vals, horizon=6, lags=5, clamp_min=0.5)
                db.add(
                    Prediction(
                        service_id=svc.id,
                        environment=environment,
                        predicted_at=now,
                        horizon_minutes=p["horizon_minutes"],
                        failure_probability=p["failure_probability"],
                        risk_level=p["risk_level"],
                        model_version=p["model_version"],
                        explanation_json=p["explanation"],
                        forecast_series_json=forecast,
                        is_simulated=True,
                    )
                )
                new_predictions.append({**p, "service_name": svc.name})

        db.commit()

    # Keep DB lean by pruning very old simulated rows beyond 1600 per env? Leave recent history intact!
    return {
        "type": "telemetry_tick",
        "environment": environment,
        "scenario": scenario_name,
        "timestamp": now.isoformat(),
        "is_simulated": True,
        "services": [
            {
                "service_slug": pt["service_slug"],
                "cpu_usage": pt["cpu_usage"],
                "memory_usage": pt["memory_usage"],
                "response_latency_ms": pt["response_latency_ms"],
                "request_rate_rps": pt["request_rate_rps"],
                "error_rate_pct": pt["error_rate_pct"],
                "network_throughput_mbps": pt["network_throughput_mbps"],
                "db_query_latency_ms": pt["db_query_latency_ms"],
                "uptime_pct": pt["uptime_pct"],
            }
            for pt in points
        ],
        "new_anomalies": new_anomalies[:5],
        "predictions": new_predictions,
    }


async def telemetry_background_loop() -> None:
    """Async background loop polling real monitored websites and streaming live ML metrics."""
    from backend.app.models.entities import MonitoredSite, SiteMetricSample
    from backend.app.services.web_analyzer import quick_live_probe, score_with_ml_engine

    await asyncio.sleep(3.0)
    while True:
        try:
            now = datetime.now(timezone.utc)
            db = SessionLocal()
            try:
                active_sites = db.query(MonitoredSite).filter(MonitoredSite.is_active == True).all()  # noqa: E712
                due_sites = []
                for s in active_sites:
                    if not s.last_checked_at:
                        due_sites.append(s)
                    else:
                        last_ts = s.last_checked_at
                        if last_ts.tzinfo is None:
                            last_ts = last_ts.replace(tzinfo=timezone.utc)
                        if (now - last_ts).total_seconds() >= max(10, s.poll_interval_sec or 20):
                            due_sites.append(s)
                due_ids = [(s.id, s.url, s.host) for s in due_sites]
            finally:
                db.close()

            for site_id, url, host in due_ids:
                probe = await quick_live_probe(url)
                db = SessionLocal()
                try:
                    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
                    if not site:
                        continue
                    hist_rows = (
                        db.query(SiteMetricSample.latency_ms)
                        .filter(SiteMetricSample.site_id == site.id)
                        .order_by(SiteMetricSample.timestamp.desc())
                        .limit(24)
                        .all()
                    )
                    hist_lats = [float(r[0]) for r in reversed(hist_rows) if r[0] is not None]
                    report = site.latest_report_json or {}
                    sec_pct = float((report.get("security") or {}).get("score_pct", 50.0))

                    ml_info = score_with_ml_engine(
                        latency_ms=probe["latency_ms"],
                        jitter_ms=0.0,
                        payload_kb=probe["payload_kb"],
                        error_rate_pct=probe["error_rate_pct"],
                        dns_ms=probe["dns_ms"],
                        tls_ms=float((report.get("tls") or {}).get("handshake_ms") or 0.0),
                        requests_checked=int(report.get("pages_checked", 1)) + int(report.get("assets_checked", 0)),
                        security_score_pct=sec_pct,
                        history_latencies=hist_lats,
                        anomaly_bundle=runtime.anomaly_bundle,
                        predictor_bundle=runtime.predictor_bundle,
                    )

                    sample = SiteMetricSample(
                        site_id=site.id,
                        timestamp=probe["timestamp"],
                        http_status=probe["http_status"],
                        dns_ms=probe["dns_ms"],
                        tls_ms=float((report.get("tls") or {}).get("handshake_ms") or 0.0),
                        latency_ms=probe["latency_ms"],
                        payload_kb=probe["payload_kb"],
                        error_rate_pct=probe["error_rate_pct"],
                        broken_resources=site.broken_count or 0,
                        anomaly_score=ml_info["anomaly_score"],
                        failure_probability=ml_info["ml_failure_probability"],
                        is_ok=probe["is_ok"],
                        error=probe["error"],
                    )
                    db.add(sample)
                    site.latest_http_status = probe["http_status"]
                    site.latest_latency_ms = probe["latency_ms"]
                    site.latest_payload_kb = probe["payload_kb"]
                    site.latest_error_rate_pct = probe["error_rate_pct"]
                    site.anomaly_score = ml_info["anomaly_score"]
                    site.forecast_latency_30m = ml_info["forecast_latency_30m"]
                    site.last_checked_at = probe["timestamp"]
                    if not probe["is_ok"]:
                        site.status = "critical"
                    elif probe["latency_ms"] >= 900 or ml_info["anomaly_score"] >= 0.72:
                        site.status = "degraded"
                    else:
                        site.status = "healthy"
                    db.commit()

                    event = {
                        "type": "site_tick",
                        "site_id": site.id,
                        "host": host,
                        "status": site.status,
                        "sample": {
                            "timestamp": sample.timestamp.isoformat(),
                            "time": sample.timestamp.strftime("%H:%M:%S"),
                            "http_status": sample.http_status,
                            "dns_ms": sample.dns_ms,
                            "latency_ms": sample.latency_ms,
                            "payload_kb": sample.payload_kb,
                            "error_rate_pct": sample.error_rate_pct,
                            "anomaly_score": ml_info["anomaly_score"],
                            "failure_probability": ml_info["ml_failure_probability"],
                            "is_ok": sample.is_ok,
                        },
                        "ml_intelligence": ml_info,
                    }
                finally:
                    db.close()
                await runtime.broadcast(event)
        except asyncio.CancelledError:
            break
        except Exception:
            pass
        await asyncio.sleep(5.0)
