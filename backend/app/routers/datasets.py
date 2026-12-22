"""Dataset Management API (/api/datasets) — CSV upload, preview, stats, missing audit, synthetic generator."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event, require_roles, validate_csv_filename
from backend.app.models.entities import Dataset
from backend.app.schemas.api_schemas import GenerateSyntheticDatasetRequest
from data_simulator.simulator import generate_historical_dataset
from ml_engine.preprocessing import analyze_missing_values

router = APIRouter(prefix="/datasets", tags=["Datasets"])

ROOT_DIR = Path(__file__).resolve().parent.parent.parent.parent
DATASETS_DIR = ROOT_DIR / "datasets"
DATASETS_DIR.mkdir(parents=True, exist_ok=True)


def _safe_float(val) -> float:
    f = float(val)
    if pd.isna(f) or f in (float("inf"), float("-inf")):
        return 0.0
    return round(f, 3)


def _compute_stats(df: pd.DataFrame) -> dict:
    numeric = df.select_dtypes(include="number")
    out = {}
    for col in numeric.columns[:10]:
        s = numeric[col].dropna()
        if len(s) == 0:
            continue
        out[col] = {
            "mean": _safe_float(s.mean()),
            "std": _safe_float(s.std()),
            "min": _safe_float(s.min()),
            "max": _safe_float(s.max()),
            "p95": _safe_float(s.quantile(0.95)),
        }
    return out


def _serialize(ds: Dataset) -> dict:
    return {
        "id": ds.id,
        "name": ds.name,
        "filename": ds.filename,
        "version": ds.version,
        "source_type": ds.source_type,
        "row_count": ds.row_count,
        "column_count": ds.column_count,
        "schema": ds.schema_json or [],
        "stats": ds.stats_json or {},
        "missing_values": ds.missing_values_json or {},
        "preprocessing_history": ds.preprocessing_history_json or [],
        "created_at": ds.created_at.isoformat() if ds.created_at else None,
    }


@router.get("")
def list_datasets(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    rows = db.query(Dataset).order_by(Dataset.created_at.desc()).all()
    return {"datasets": [_serialize(r) for r in rows]}


@router.get("/{dataset_id}/preview")
def preview_dataset(dataset_id: int, limit: int = 25, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    ds = db.query(Dataset).filter(Dataset.id == dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found.")
    path = Path(ds.file_path)
    if not path.exists():
        raise HTTPException(status_code=404, detail="Dataset file missing on disk.")

    df = pd.read_csv(path).head(min(max(limit, 5), 100))
    # Replace NaN / Inf with None for strict JSON compliance (pandas 3.x keeps float NaN unless cast to object)
    records = [
        {k: (None if isinstance(v, float) and (pd.isna(v) or v in (float("inf"), float("-inf"))) else (None if pd.isna(v) else v)) for k, v in row.items()}
        for row in df.to_dict(orient="records")
    ]
    return {
        "dataset": _serialize(ds),
        "columns": list(df.columns),
        "rows": records,
    }


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_csv_dataset(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "ml_engineer")),
):
    safe_name = validate_csv_filename(file.filename or "upload.csv")
    raw = await file.read()
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    if len(raw) == 0:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail=f"File exceeds {settings.MAX_UPLOAD_MB} MB limit.")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    stored_name = f"{stamp}_{safe_name}"
    dest = DATASETS_DIR / stored_name
    dest.write_bytes(raw)

    try:
        df = pd.read_csv(dest)
    except Exception as exc:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Unable to parse CSV file: {exc}") from exc

    if df.empty or len(df.columns) < 2:
        dest.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="CSV must contain at least 1 row and 2 columns.")

    ds = Dataset(
        name=safe_name.replace(".csv", "").replace("_", " ").replace("-", " ").title(),
        filename=stored_name,
        version="v1.0",
        source_type="uploaded",
        row_count=int(len(df)),
        column_count=int(len(df.columns)),
        file_path=str(dest),
        schema_json=[{"column": c, "dtype": str(df[c].dtype)} for c in df.columns],
        stats_json=_compute_stats(df),
        missing_values_json=analyze_missing_values(df),
        preprocessing_history_json=[
            {"step": "CSV Upload & Validation", "details": f"Validated {len(df)} rows × {len(df.columns)} columns. Size: {round(len(raw)/1024, 1)} KB."},
            {"step": "Missing Value Audit", "details": f"Detected {int(df.isna().sum().sum())} missing cells across dataset."},
        ],
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    log_audit_event(db, "DATASET_UPLOAD", user=user, resource_type="dataset", resource_id=ds.id, details={"filename": stored_name, "rows": len(df)})
    return _serialize(ds)


@router.post("/generate-synthetic", status_code=status.HTTP_201_CREATED)
def generate_synthetic(
    payload: GenerateSyntheticDatasetRequest,
    db: Session = Depends(get_db),
    user=Depends(require_roles("admin", "ml_engineer", "sre")),
):
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    filename = f"synthetic_{payload.environment}_{stamp}.csv"
    dest = DATASETS_DIR / filename

    df = generate_historical_dataset(
        n_steps=payload.n_steps,
        step_minutes=5,
        environment=payload.environment,
        seed=payload.seed,
    )
    df.to_csv(dest, index=False)

    ds = Dataset(
        name=payload.name.strip(),
        filename=filename,
        version="v1.0",
        source_type="simulated",
        row_count=int(len(df)),
        column_count=int(len(df.columns)),
        file_path=str(dest),
        schema_json=[{"column": c, "dtype": str(df[c].dtype)} for c in df.columns],
        stats_json=_compute_stats(df),
        missing_values_json=analyze_missing_values(df),
        preprocessing_history_json=[
            {"step": "Synthetic Telemetry Generation", "details": f"Generated {payload.n_steps} intervals × 10 services ({payload.environment}, seed={payload.seed}). Explicitly labeled simulated."},
        ],
    )
    db.add(ds)
    db.commit()
    db.refresh(ds)
    log_audit_event(db, "DATASET_SYNTHETIC_GENERATE", user=user, resource_type="dataset", resource_id=ds.id, details={"rows": len(df)})
    return _serialize(ds)
