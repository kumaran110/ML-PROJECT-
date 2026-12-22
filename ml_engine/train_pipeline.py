"""Standalone ML training & evaluation pipeline for CASCADEIQ AI.

Usage:
    python -m ml_engine.train_pipeline
"""
from __future__ import annotations

import json
from pathlib import Path

from data_simulator.simulator import generate_historical_dataset
from ml_engine.anomaly_detector import train_isolation_forest
from ml_engine.failure_predictor import train_failure_predictor
from ml_engine.model_registry import save_model_artifact

ROOT_DIR = Path(__file__).resolve().parent.parent
DATASETS_DIR = ROOT_DIR / "datasets"
DATASETS_DIR.mkdir(parents=True, exist_ok=True)


def run_pipeline() -> dict:
    sample_csv = DATASETS_DIR / "sample_telemetry.csv"
    df = generate_historical_dataset(n_steps=420, step_minutes=5, environment="production", seed=42)
    df.to_csv(sample_csv, index=False)

    iso_bundle = train_isolation_forest(df, version="iso-forest-v1.0", contamination=0.10, n_estimators=200)
    iso_path = save_model_artifact(iso_bundle.version, iso_bundle)

    rf_bundle = train_failure_predictor(df, model_type="random_forest", version="random-forest-v1.0")
    rf_path = save_model_artifact(rf_bundle.version, rf_bundle)

    xgb_bundle = train_failure_predictor(df, model_type="xgboost", version="xgboost-v1.0")
    xgb_path = save_model_artifact(xgb_bundle.version, xgb_bundle)

    report = {
        "dataset": {"path": str(sample_csv), "rows": len(df), "columns": len(df.columns), "simulated": True},
        "models": {
            iso_bundle.version: {"artifact": iso_path, "metrics": iso_bundle.metrics},
            rf_bundle.version: {"artifact": rf_path, "metrics": rf_bundle.metrics, "confusion_matrix": rf_bundle.confusion_matrix_dict},
            xgb_bundle.version: {"artifact": xgb_path, "metrics": xgb_bundle.metrics, "confusion_matrix": xgb_bundle.confusion_matrix_dict},
        },
    }
    print(json.dumps(report, indent=2))
    return report


if __name__ == "__main__":
    run_pipeline()
