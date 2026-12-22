"""Unit & integration tests for CASCADEIQ AI ML Engine."""
from __future__ import annotations

import pandas as pd

from data_simulator.simulator import generate_historical_dataset
from ml_engine.anomaly_detector import score_telemetry_batch, train_isolation_forest
from ml_engine.failure_predictor import predict_failure_risk, train_failure_predictor
from ml_engine.preprocessing import engineer_features, temporal_train_val_test_split
from ml_engine.timeseries_forecaster import forecast_series


def test_historical_dataset_generation_and_missing_values():
    df = generate_historical_dataset(n_steps=80, step_minutes=5, seed=11)
    assert len(df) == 800
    assert {"service_slug", "cpu_usage", "response_latency_ms", "is_anomaly_gt", "failure_within_horizon"}.issubset(df.columns)
    assert df["is_simulated"].all()


def test_temporal_split_preserves_order():
    df = generate_historical_dataset(n_steps=60, seed=12)
    feat_df = engineer_features(df)
    train_df, val_df, test_df = temporal_train_val_test_split(feat_df, 0.6, 0.2)
    assert len(train_df) > 0 and len(val_df) > 0 and len(test_df) > 0
    assert train_df["timestamp"].max() <= val_df["timestamp"].min()
    assert val_df["timestamp"].max() <= test_df["timestamp"].min()


def test_isolation_forest_train_and_score():
    df = generate_historical_dataset(n_steps=90, seed=13)
    bundle = train_isolation_forest(df, version="test-iso-v1", contamination=0.1, n_estimators=60)
    assert "f1_score" in bundle.metrics
    assert 0.0 <= bundle.metrics["pr_auc"] <= 1.0

    scored = score_telemetry_batch(bundle, df.tail(20))
    assert len(scored) == 20
    assert all(0.0 <= s["anomaly_score"] <= 1.0 for s in scored)
    assert all("contributing_metrics" in s for s in scored)


def test_failure_predictor_xgboost_and_rf():
    df = generate_historical_dataset(n_steps=100, seed=14)
    xgb_bundle = train_failure_predictor(df, model_type="xgboost", version="test-xgb-v1")
    assert xgb_bundle.metrics["pr_auc"] >= 0.5
    assert len(xgb_bundle.feature_importance) > 0

    preds = predict_failure_risk(xgb_bundle, df.tail(15))
    assert len(preds) == 15
    assert all(0.0 < p["failure_probability"] < 1.0 for p in preds)
    assert all("top_factors" in p["explanation"] for p in preds)

    rf_bundle = train_failure_predictor(df, model_type="random_forest", version="test-rf-v1")
    assert rf_bundle.model_type == "random_forest"
    assert "confusion_matrix" not in rf_bundle.metrics or isinstance(rf_bundle.confusion_matrix_dict, dict)


def test_timeseries_forecast_bounds():
    vals = [20.0 + i * 0.8 for i in range(25)]
    fc = forecast_series(vals, horizon=6, lags=5, clamp_min=0.0)
    assert len(fc) == 6
    assert all(pt["lower"] <= pt["predicted"] <= pt["upper"] for pt in fc)
