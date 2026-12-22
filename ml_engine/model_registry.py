"""Disk-backed ML model registry using joblib serialization."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import joblib

ROOT_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = ROOT_DIR / "artifacts" / "models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)


def save_model_artifact(version: str, bundle: Any) -> str:
    safe_name = version.replace("/", "_").replace(" ", "_")
    path = MODELS_DIR / f"{safe_name}.joblib"
    joblib.dump(bundle, path)
    return str(path)


def load_model_artifact(artifact_path: str) -> Any | None:
    p = Path(artifact_path)
    if not p.exists():
        return None
    return joblib.load(p)
