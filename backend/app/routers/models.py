"""ML Model Laboratory API (/api/models) — train, evaluate, compare, activate."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event, require_roles
from backend.app.models.entities import Dataset, ModelVersion
from backend.app.schemas.api_schemas import TrainModelRequest
from backend.app.services.telemetry_loop import runtime
from ml_engine.anomaly_detector import train_isolation_forest
from ml_engine.failure_predictor import train_failure_predictor
from ml_engine.model_registry import load_model_artifact, save_model_artifact
from ml_engine.timeseries_forecaster import build_optional_lstm_spec

router = APIRouter(prefix="/models", tags=["ML Model Laboratory"])


def _serialize(mv: ModelVersion) -> dict:
    return {
        "id": mv.id,
        "name": mv.name,
        "version": mv.version,
        "model_type": mv.model_type,
        "dataset_name": mv.dataset_name,
        "status": mv.status,
        "is_active": bool(mv.is_active),
        "hyperparameters": mv.hyperparameters_json or {},
        "metrics": mv.metrics_json or {},
        "feature_importance": mv.feature_importance_json or [],
        "confusion_matrix": mv.confusion_matrix_json or {},
        "trained_at": mv.trained_at.isoformat() if mv.trained_at else None,
        "notes": mv.notes or "",
    }


@router.get("")
def list_models(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    rows = db.query(ModelVersion).order_by(ModelVersion.trained_at.desc()).all()
    return {
        "models": [_serialize(r) for r in rows],
        "active": {
            "anomaly_detector": runtime.anomaly_bundle.version if runtime.anomaly_bundle else None,
            "failure_predictor": runtime.predictor_bundle.version if runtime.predictor_bundle else None,
        },
        "lstm_extension": build_optional_lstm_spec(),
    }


@router.post("/train", status_code=status.HTTP_201_CREATED)
def train_new_model(
    payload: TrainModelRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "ml_engineer")),
):
    """Train a real ML model version on a selected dataset using chronological validation."""
    if payload.dataset_id:
        ds = db.query(Dataset).filter(Dataset.id == payload.dataset_id).first()
    else:
        ds = db.query(Dataset).order_by(Dataset.created_at.asc()).first()

    if not ds or not Path(ds.file_path).exists():
        raise HTTPException(status_code=404, detail="Selected dataset file not found.")

    df = pd.read_csv(ds.file_path)
    if len(df) < 40:
        raise HTTPException(status_code=400, detail="Dataset must contain at least 40 rows for temporal validation.")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    version_slug = (payload.version_label or f"{payload.model_type.replace('_', '-')}-{stamp}").strip()

    if db.query(ModelVersion).filter(ModelVersion.version == version_slug).first():
        version_slug = f"{version_slug}-{stamp[-4:]}"

    if payload.model_type == "isolation_forest":
        bundle = train_isolation_forest(df, version=version_slug, contamination=payload.contamination, n_estimators=200)
        artifact_path = save_model_artifact(version_slug, bundle)
        mv = ModelVersion(
            name=f"Isolation Forest ({version_slug})",
            version=version_slug,
            model_type="isolation_forest",
            dataset_name=ds.filename,
            status="trained",
            is_active=False,
            hyperparameters_json={"contamination": payload.contamination, "n_estimators": 200, "split": "temporal 60/20/20"},
            metrics_json=bundle.metrics,
            feature_importance_json=[],
            confusion_matrix_json=bundle.metrics.get("confusion_matrix", {}),
            artifact_path=artifact_path,
            notes=payload.notes or "Trained via ML Model Laboratory.",
        )
    else:
        bundle = train_failure_predictor(df, model_type=payload.model_type, version=version_slug, horizon_minutes=payload.horizon_minutes)
        artifact_path = save_model_artifact(version_slug, bundle)
        label_name = "XGBoost" if bundle.model_type == "xgboost" else "Random Forest"
        mv = ModelVersion(
            name=f"{label_name} Predictor ({version_slug})",
            version=version_slug,
            model_type=bundle.model_type,
            dataset_name=ds.filename,
            status="trained",
            is_active=False,
            hyperparameters_json={"horizon_minutes": payload.horizon_minutes, "threshold": bundle.threshold, "split": "temporal 60/20/20"},
            metrics_json=bundle.metrics,
            feature_importance_json=bundle.feature_importance,
            confusion_matrix_json=bundle.confusion_matrix_dict,
            artifact_path=artifact_path,
            notes=payload.notes or f"Trained {label_name} model with class imbalance weighting and temporal split.",
        )

    db.add(mv)
    db.commit()
    db.refresh(mv)
    log_audit_event(db, "MODEL_TRAIN", user=user, resource_type="model", resource_id=mv.version, details={"dataset": ds.filename, "type": mv.model_type})
    return _serialize(mv)


@router.post("/{model_id}/activate")
def activate_model(
    model_id: int,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "ml_engineer")),
):
    mv = db.query(ModelVersion).filter(ModelVersion.id == model_id).first()
    if not mv:
        raise HTTPException(status_code=404, detail="Model version not found.")

    bundle = load_model_artifact(mv.artifact_path)
    if bundle is None:
        raise HTTPException(status_code=404, detail="Serialized model artifact missing from disk.")

    if mv.model_type == "isolation_forest":
        db.query(ModelVersion).filter(ModelVersion.model_type == "isolation_forest").update({"is_active": False, "status": "trained"})
        runtime.anomaly_bundle = bundle
    else:
        db.query(ModelVersion).filter(ModelVersion.model_type.in_(["xgboost", "random_forest"])).update({"is_active": False, "status": "trained"})
        runtime.predictor_bundle = bundle

    mv.is_active = True
    mv.status = "active"
    db.commit()
    db.refresh(mv)
    log_audit_event(db, "MODEL_ACTIVATE", user=user, resource_type="model", resource_id=mv.version)
    return _serialize(mv)
