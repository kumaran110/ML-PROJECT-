"""Idempotent database bootstrap: roles, demo users, topology, historical telemetry, ML models & incidents."""
from __future__ import annotations

import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from sqlalchemy.orm import Session

from backend.app.core.security import hash_password
from backend.app.models.entities import (
    Anomaly,
    AuditEvent,
    Dataset,
    Incident,
    LogEntry,
    ModelVersion,
    Prediction,
    Role,
    Service,
    ServiceDependency,
    Telemetry,
    TraceRecord,
    User,
)
from backend.app.services.dependency_engine import rank_root_causes
from backend.app.services.telemetry_loop import runtime
from data_simulator.simulator import (
    DEFAULT_DEPENDENCIES,
    DEFAULT_SERVICES,
    generate_distributed_trace,
    generate_historical_dataset,
    generate_log_entry,
)
from ml_engine.anomaly_detector import score_telemetry_batch, train_isolation_forest
from ml_engine.failure_predictor import predict_failure_risk, train_failure_predictor
from ml_engine.model_registry import load_model_artifact, save_model_artifact
from ml_engine.preprocessing import analyze_missing_values
from ml_engine.timeseries_forecaster import forecast_series

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
DATASETS_DIR = ROOT_DIR / "datasets"
DATASETS_DIR.mkdir(parents=True, exist_ok=True)


def _seed_roles_and_users(db: Session) -> None:
    roles_spec = [
        ("admin", "Full platform administration, model governance, RBAC, and dataset management.", ["*"]),
        ("sre", "Site Reliability Engineer — incidents, live monitoring, anomaly triage, and scenario drills.", ["read", "incidents:write", "anomalies:write", "scenarios:run"]),
        ("ml_engineer", "ML Engineer — dataset curation, model training, evaluation, and activation.", ["read", "models:train", "datasets:write"]),
        ("viewer", "Read-only executive observability access.", ["read"]),
    ]
    role_map: dict[str, Role] = {}
    for name, desc, perms in roles_spec:
        role = db.query(Role).filter(Role.name == name).first()
        if not role:
            role = Role(name=name, description=desc, permissions_json=perms)
            db.add(role)
            db.flush()
        role_map[name] = role

    users_spec = [
        ("admin@cascadeiq.ai", "Elena Vance", "CascadeAdmin!2026", "admin", "Principal Platform Architect"),
        ("sre@cascadeiq.ai", "Marcus Chen", "CascadeSRE!2026", "sre", "Staff Site Reliability Engineer"),
        ("ml@cascadeiq.ai", "Priya Nair", "CascadeML!2026", "ml_engineer", "Lead ML Engineer"),
    ]
    for email, name, pwd, role_name, title in users_spec:
        if not db.query(User).filter(User.email == email).first():
            db.add(
                User(
                    email=email,
                    full_name=name,
                    hashed_password=hash_password(pwd),
                    role_id=role_map[role_name].id,
                    title=title,
                    is_active=True,
                )
            )
    db.commit()


def _seed_services_and_dependencies(db: Session) -> dict[str, Service]:
    svc_map: dict[str, Service] = {}
    for item in DEFAULT_SERVICES:
        svc = db.query(Service).filter(Service.slug == item["slug"]).first()
        if not svc:
            svc = Service(
                slug=item["slug"],
                name=item["name"],
                category=item["category"],
                tier=item["tier"],
                owner=item["owner"],
                region=item["region"],
                version=item["version"],
                description=item["description"],
                baseline_json=item["baseline"],
                status="healthy",
            )
            db.add(svc)
            db.flush()
        svc_map[svc.slug] = svc
    db.commit()

    for dep in DEFAULT_DEPENDENCIES:
        src = svc_map[dep["source"]]
        tgt = svc_map[dep["target"]]
        exists = (
            db.query(ServiceDependency)
            .filter(ServiceDependency.source_service_id == src.id, ServiceDependency.target_service_id == tgt.id)
            .first()
        )
        if not exists:
            db.add(
                ServiceDependency(
                    source_service_id=src.id,
                    target_service_id=tgt.id,
                    protocol=dep["protocol"],
                    weight=dep["weight"],
                    criticality=dep["criticality"],
                )
            )
    db.commit()
    return svc_map


def _seed_dataset_and_models(db: Session) -> tuple[pd.DataFrame, object, object]:
    sample_csv = DATASETS_DIR / "sample_telemetry.csv"
    if sample_csv.exists():
        df = pd.read_csv(sample_csv)
    else:
        df = generate_historical_dataset(n_steps=420, step_minutes=5, environment="production", seed=42)
        df.to_csv(sample_csv, index=False)

    if not db.query(Dataset).filter(Dataset.filename == "sample_telemetry.csv").first():
        schema = [{"column": col, "dtype": str(df[col].dtype)} for col in df.columns]
        numeric_cols = df.select_dtypes(include="number").columns.tolist()
        stats = {
            col: {
                "mean": round(float(df[col].mean()), 3),
                "std": round(float(df[col].std()), 3),
                "min": round(float(df[col].min()), 3),
                "max": round(float(df[col].max()), 3),
                "p95": round(float(df[col].quantile(0.95)), 3),
            }
            for col in numeric_cols[:8]
        }
        db.add(
            Dataset(
                name="CASCADEIQ Multi-Service AIOps Benchmark",
                filename="sample_telemetry.csv",
                version="v1.0",
                source_type="simulated",
                row_count=int(len(df)),
                column_count=int(len(df.columns)),
                file_path=str(sample_csv),
                schema_json=schema,
                stats_json=stats,
                missing_values_json=analyze_missing_values(df),
                preprocessing_history_json=[
                    {"step": "Initial Synthetic Generation", "details": "Generated 420 intervals × 10 services with 4 labeled cascading incidents (simulated)."},
                    {"step": "Missing Value Audit", "details": "Injected ~0.8% realistic missing telemetry sensors for imputation validation."},
                ],
            )
        )
        db.commit()

    # Load or train Isolation Forest, Random Forest, and XGBoost
    artifacts_dir = ROOT_DIR / "artifacts" / "models"
    artifacts_dir.mkdir(parents=True, exist_ok=True)

    iso_path = artifacts_dir / "iso-forest-v1.0.joblib"
    iso_bundle = load_model_artifact(str(iso_path)) if iso_path.exists() else None
    if iso_bundle is None:
        iso_bundle = train_isolation_forest(df, version="iso-forest-v1.0", contamination=0.10, n_estimators=200)
        save_model_artifact(iso_bundle.version, iso_bundle)

    rf_path = artifacts_dir / "random-forest-v1.0.joblib"
    rf_bundle = load_model_artifact(str(rf_path)) if rf_path.exists() else None
    if rf_bundle is None:
        rf_bundle = train_failure_predictor(df, model_type="random_forest", version="random-forest-v1.0")
        save_model_artifact(rf_bundle.version, rf_bundle)

    xgb_path = artifacts_dir / "xgboost-v1.0.joblib"
    xgb_bundle = load_model_artifact(str(xgb_path)) if xgb_path.exists() else None
    if xgb_bundle is None:
        xgb_bundle = train_failure_predictor(df, model_type="xgboost", version="xgboost-v1.0")
        save_model_artifact(xgb_bundle.version, xgb_bundle)

    for bundle, m_name, m_type, active, path, notes in [
        (iso_bundle, "Isolation Forest Anomaly Detector", "isolation_forest", True, str(iso_path), "Primary unsupervised telemetry anomaly detector with per-metric robust z-score attribution."),
        (rf_bundle, "Random Forest Failure Predictor", "random_forest", False, str(rf_path), "Class-balanced baseline ensemble evaluated on chronological holdout split."),
        (xgb_bundle, "XGBoost Failure Risk Predictor", "xgboost", True, str(xgb_path), "Active gradient-boosted 30m incident probability predictor with temporal feature engineering."),
    ]:
        if not db.query(ModelVersion).filter(ModelVersion.version == bundle.version).first():
            db.add(
                ModelVersion(
                    name=m_name,
                    version=bundle.version,
                    model_type=m_type,
                    dataset_name="sample_telemetry.csv",
                    status="active" if active else "trained",
                    is_active=active,
                    hyperparameters_json={"threshold": bundle.metrics.get("threshold"), "split": "temporal 60/20/20"},
                    metrics_json=bundle.metrics,
                    feature_importance_json=getattr(bundle, "feature_importance", []),
                    confusion_matrix_json=getattr(bundle, "confusion_matrix_dict", bundle.metrics.get("confusion_matrix", {})),
                    artifact_path=path,
                    notes=notes,
                )
            )
    db.commit()

    runtime.anomaly_bundle = iso_bundle
    runtime.predictor_bundle = xgb_bundle
    return df, iso_bundle, xgb_bundle


def _seed_telemetry_and_intelligence(db: Session, svc_map: dict[str, Service], iso_bundle, xgb_bundle) -> None:
    if db.query(Telemetry).count() > 0:
        return

    rng = random.Random(77)
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)

    # Seed recent 60 timesteps across environments (more detail in production)
    for env, steps, active_ep in [
        ("production", 60, (44, 60, "db_latency_cascade")),
        ("staging", 32, (22, 30, "auth_cpu_saturation")),
        ("development", 24, (None, None, "normal")),
    ]:
        df_env = generate_historical_dataset(n_steps=steps, step_minutes=5, environment=env, seed=42 if env == "production" else 88)
        # Keep timestamps fresh ending right at `now`
        df_env["timestamp"] = pd.to_datetime(df_env["timestamp"], utc=True)
        max_ts = df_env["timestamp"].max()
        shift = now - max_ts
        df_env["timestamp"] = df_env["timestamp"] + shift

        # Inject a clean active tail episode for production so UI immediately showcases live intelligence
        if env == "production":
            tail_df = generate_historical_dataset(n_steps=60, step_minutes=5, environment="production", seed=123)
            # Re-label final 14 ticks as db_latency_cascade cleanly using simulate points
            from data_simulator.simulator import generate_metric_point

            rows = []
            for s_idx in range(60):
                ts = now - timedelta(minutes=(59 - s_idx) * 5)
                sc = "db_latency_cascade" if s_idx >= 46 else "normal"
                sc_step = max(0, s_idx - 46)
                for idx_svc, svc_def in enumerate(DEFAULT_SERVICES):
                    pt = generate_metric_point(svc_def, ts, environment="production", scenario=sc, step_in_scenario=sc_step, rng=rng, phase_offset=idx_svc * 0.35)
                    rows.append(pt)
            df_env = pd.DataFrame(rows)

        # Insert telemetry
        telemetry_objs = []
        for _, row in df_env.iterrows():
            svc = svc_map.get(str(row["service_slug"]))
            if not svc:
                continue
            ts = row["timestamp"].to_pydatetime() if hasattr(row["timestamp"], "to_pydatetime") else row["timestamp"]
            telemetry_objs.append(
                Telemetry(
                    service_id=svc.id,
                    environment=env,
                    timestamp=ts,
                    cpu_usage=None if pd.isna(row["cpu_usage"]) else float(row["cpu_usage"]),
                    memory_usage=None if pd.isna(row["memory_usage"]) else float(row["memory_usage"]),
                    response_latency_ms=None if pd.isna(row["response_latency_ms"]) else float(row["response_latency_ms"]),
                    request_rate_rps=None if pd.isna(row["request_rate_rps"]) else float(row["request_rate_rps"]),
                    error_rate_pct=None if pd.isna(row["error_rate_pct"]) else float(row["error_rate_pct"]),
                    network_throughput_mbps=None if pd.isna(row["network_throughput_mbps"]) else float(row["network_throughput_mbps"]),
                    db_query_latency_ms=None if pd.isna(row["db_query_latency_ms"]) else float(row["db_query_latency_ms"]),
                    uptime_pct=None if pd.isna(row["uptime_pct"]) else float(row["uptime_pct"]),
                    is_simulated=True,
                )
            )
        db.bulk_save_objects(telemetry_objs)
        db.commit()

        # Score the most recent 18 intervals with real Isolation Forest to populate authentic anomalies
        recent_slice = df_env.tail(10 * 18).copy()
        scored = score_telemetry_batch(iso_bundle, recent_slice)
        anom_objs = []
        for item in scored:
            if not item["is_anomaly"]:
                continue
            svc = svc_map.get(item["service_slug"])
            if not svc:
                continue
            top_m = next(iter(item["contributing_metrics"].keys()), "response_latency_ms")
            ts = item["timestamp"].to_pydatetime() if hasattr(item["timestamp"], "to_pydatetime") else item["timestamp"]
            anom_objs.append(
                Anomaly(
                    service_id=svc.id,
                    environment=env,
                    detected_at=ts,
                    anomaly_score=item["anomaly_score"],
                    severity=item["severity"],
                    model_version=iso_bundle.version,
                    contributing_metrics_json=item["contributing_metrics"],
                    summary=f"Isolation Forest flagged {top_m.replace('_', ' ')} drift on {svc.name} (score {item['anomaly_score']:.2f}).",
                    status="open" if item["anomaly_score"] >= 0.65 else "acknowledged",
                    is_simulated=True,
                )
            )
        if anom_objs:
            db.bulk_save_objects(anom_objs[-45:])
            db.commit()

        # Run XGBoost failure risk predictions on latest timestamp per service
        recent_ctx = df_env.tail(10 * 8).copy()
        recent_ctx_sorted = recent_ctx.sort_values(["service_slug", "timestamp"]).reset_index(drop=True)
        preds_all = predict_failure_risk(xgb_bundle, recent_ctx_sorted)
        # Keep strictly the latest prediction per service_slug
        latest_preds_by_slug: dict[str, dict] = {}
        for p in preds_all:
            latest_preds_by_slug[p["service_slug"]] = p
        latest_preds = list(latest_preds_by_slug.values())
        for p in latest_preds:
            svc = svc_map.get(p["service_slug"])
            if not svc:
                continue
            svc_series = df_env[df_env["service_slug"] == p["service_slug"]]["response_latency_ms"].dropna().tolist()[-24:]
            forecast = forecast_series(svc_series, horizon=6, lags=5, clamp_min=0.5)
            db.add(
                Prediction(
                    service_id=svc.id,
                    environment=env,
                    predicted_at=now,
                    horizon_minutes=p["horizon_minutes"],
                    failure_probability=p["failure_probability"],
                    risk_level=p["risk_level"],
                    model_version=xgb_bundle.version,
                    explanation_json=p["explanation"],
                    forecast_series_json=forecast,
                    is_simulated=True,
                )
            )
            if env == "production":
                if p["failure_probability"] >= 0.72:
                    svc.status = "critical"
                elif p["failure_probability"] >= 0.45:
                    svc.status = "degraded"
                else:
                    svc.status = "healthy"
        db.commit()

        # Seed logs & traces
        tail_rows = df_env.tail(10 * 6)
        log_objs = []
        for _, r in tail_rows.iterrows():
            svc = svc_map.get(str(r["service_slug"]))
            if not svc:
                continue
            if rng.random() < 0.65 or float(r["error_rate_pct"]) > 1.5:
                pt_dict = r.to_dict()
                pt_dict["timestamp"] = r["timestamp"].to_pydatetime() if hasattr(r["timestamp"], "to_pydatetime") else r["timestamp"]
                l = generate_log_entry(svc.slug, pt_dict, environment=env, rng=rng)
                log_objs.append(
                    LogEntry(
                        service_id=svc.id,
                        environment=env,
                        timestamp=l["timestamp"],
                        level=l["level"],
                        message=l["message"],
                        trace_id=l["trace_id"],
                        metadata_json=l["metadata_json"],
                        is_simulated=True,
                    )
                )
        db.bulk_save_objects(log_objs)
        db.commit()

        trace_data = generate_distributed_trace(
            root_service="api-gateway",
            scenario="db_latency_cascade" if env == "production" else "normal",
            timestamp=now - timedelta(minutes=3),
            environment=env,
        )
        db.add(
            TraceRecord(
                trace_id=trace_data["trace_id"],
                environment=env,
                root_service=trace_data["root_service"],
                timestamp=trace_data["timestamp"],
                total_duration_ms=trace_data["total_duration_ms"],
                status=trace_data["status"],
                spans_json=trace_data["spans"],
                is_simulated=True,
            )
        )
        db.commit()

    # Seed realistic incidents including an active cascading DB incident
    if db.query(Incident).count() == 0:
        rca_report = rank_root_causes(db, affected_service_slug="order-service", environment="production", lookback_minutes=180)
        top_cand = rca_report.get("top_candidate") or {}
        incidents_seed = [
            Incident(
                incident_code="INC-2409",
                title="Cascading checkout latency originating from PostgreSQL Primary I/O pressure",
                description="Elevated WAL fsync and query lock contention on postgres-primary propagated through payment-service to order-service and web-bff checkout endpoints.",
                severity="critical",
                status="investigating",
                environment="production",
                affected_service_id=svc_map["order-service"].id,
                probable_root_cause=top_cand.get("service_name", "PostgreSQL Primary"),
                confidence_score=top_cand.get("confidence_score", 0.87),
                detected_at=now - timedelta(minutes=38),
                resolution_notes="",
                related_anomalies_json=["postgres-primary", "payment-service", "order-service", "web-bff"],
                history_json=[
                    {"at": (now - timedelta(minutes=38)).isoformat(), "actor": "CASCADEIQ Anomaly Engine", "event": "Detected initial abnormal DB query latency spike on postgres-primary."},
                    {"at": (now - timedelta(minutes=31)).isoformat(), "actor": "Failure Propagation AI", "event": "Flagged downstream propagation risk affecting payment-service and order-service."},
                    {"at": (now - timedelta(minutes=24)).isoformat(), "actor": "Marcus Chen (SRE)", "event": "Claimed incident and started analyzing active connection pool contention."},
                ],
                root_cause_report_json=rca_report,
                assigned_to="Marcus Chen",
            ),
            Incident(
                incident_code="INC-2408",
                title="Payment Service connection pool saturation warning",
                description="HikariPool wait times breached 280ms p95 during peak reconciliation batch.",
                severity="high",
                status="mitigating",
                environment="production",
                affected_service_id=svc_map["payment-service"].id,
                probable_root_cause="PostgreSQL Primary",
                confidence_score=0.79,
                detected_at=now - timedelta(hours=2, minutes=15),
                resolution_notes="Temporarily raised pool ceiling from 60 to 90 and throttled non-critical ledger sweeps.",
                related_anomalies_json=["payment-service", "postgres-primary"],
                history_json=[
                    {"at": (now - timedelta(hours=2, minutes=15)).isoformat(), "actor": "XGBoost Predictor", "event": "Predicted 78% failure risk 20 minutes before p95 latency breach."},
                    {"at": (now - timedelta(hours=1, minutes=40)).isoformat(), "actor": "Priya Nair (ML)", "event": "Verified feature attribution pointed to db_query_latency_ms_roll3_mean."},
                ],
                assigned_to="Marcus Chen",
            ),
            Incident(
                incident_code="INC-2405",
                title="Auth Service RS256 token verification CPU spike",
                description="Staging load test triggered burst JWT signing saturation and elevated gateway 503s.",
                severity="medium",
                status="resolved",
                environment="staging",
                affected_service_id=svc_map["auth-service"].id,
                probable_root_cause="Auth Service",
                confidence_score=0.84,
                detected_at=now - timedelta(hours=9),
                resolved_at=now - timedelta(hours=8, minutes=12),
                resolution_notes="Enabled JWKS local caching and scaled auth-service HPA minReplicas from 3 to 6.",
                related_anomalies_json=["auth-service", "api-gateway"],
                history_json=[
                    {"at": (now - timedelta(hours=9)).isoformat(), "actor": "CASCADEIQ Anomaly Engine", "event": "Flagged CPU >91% on auth-service."},
                    {"at": (now - timedelta(hours=8, minutes=12)).isoformat(), "actor": "Elena Vance", "event": "Resolved after deploying JWKS cache config."},
                ],
                assigned_to="Elena Vance",
            ),
            Incident(
                incident_code="INC-2401",
                title="Redis Session Cache eviction pressure during RDB snapshot",
                description="Short-lived memory pressure triggered volatile-lru key evictions and cache miss fallback.",
                severity="high",
                status="resolved",
                environment="production",
                affected_service_id=svc_map["redis-cache"].id,
                probable_root_cause="Redis Session Cache",
                confidence_score=0.91,
                detected_at=now - timedelta(days=1, hours=6),
                resolved_at=now - timedelta(days=1, hours=5, minutes=18),
                resolution_notes="Moved RDB snapshots to read replica and increased maxmemory headroom by 35%.",
                related_anomalies_json=["redis-cache", "auth-service"],
                history_json=[
                    {"at": (now - timedelta(days=1, hours=6)).isoformat(), "actor": "CASCADEIQ Anomaly Engine", "event": "Detected memory usage & eviction spike."},
                    {"at": (now - timedelta(days=1, hours=5, minutes=18)).isoformat(), "actor": "Marcus Chen", "event": "Migrated snapshots to replica; latency stabilized."},
                ],
                assigned_to="Marcus Chen",
            ),
        ]
        db.add_all(incidents_seed)
        db.add(
            AuditEvent(
                actor_email="system@cascadeiq.ai",
                action="PLATFORM_BOOTSTRAP",
                resource_type="system",
                resource_id="cascadeiq-v1",
                details_json={"services_seeded": len(svc_map), "simulated_data": True},
            )
        )
        db.commit()


def bootstrap_database(db: Session) -> None:
    _seed_roles_and_users(db)
    svc_map = _seed_services_and_dependencies(db)
    _, iso_bundle, xgb_bundle = _seed_dataset_and_models(db)
    _seed_telemetry_and_intelligence(db, svc_map, iso_bundle, xgb_bundle)
    runtime.load_active_models(db)
