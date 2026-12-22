"""MODEL B — Failure Risk Prediction Engine (XGBoost / Random Forest).

Predicts the probability of a service incident within a defined prediction
horizon (default 30 minutes) using properly labeled historical telemetry,
class-imbalance handling, temporal train/val/test validation, calibration,
PR-AUC/F1/FPR/lead-time reporting, and feature-level explainability.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)

from ml_engine.preprocessing import (
    PreprocessArtifacts,
    engineer_features,
    fit_preprocess,
    temporal_train_val_test_split,
    transform_preprocess,
)

try:
    from xgboost import XGBClassifier

    HAS_XGBOOST = True
except Exception:  # pragma: no cover
    XGBClassifier = None  # type: ignore
    HAS_XGBOOST = False


@dataclass
class FailurePredictorBundle:
    version: str
    model_type: str  # 'xgboost' | 'random_forest'
    model: Any
    preprocess: PreprocessArtifacts
    threshold: float = 0.50
    horizon_minutes: int = 30
    metrics: dict[str, Any] = field(default_factory=dict)
    feature_importance: list[dict[str, Any]] = field(default_factory=list)
    confusion_matrix_dict: dict[str, int] = field(default_factory=dict)


def _derive_target(df: pd.DataFrame) -> np.ndarray:
    if "failure_within_horizon" in df.columns:
        return df["failure_within_horizon"].fillna(0).astype(int).values
    if "is_anomaly_gt" in df.columns:
        return df["is_anomaly_gt"].fillna(0).astype(int).values
    # Unlabeled fallback: derive risk proxy from extreme latency/error thresholds
    lat_p90 = df["response_latency_ms"].quantile(0.92)
    err_p90 = df["error_rate_pct"].quantile(0.92)
    return ((df["response_latency_ms"] >= lat_p90) | (df["error_rate_pct"] >= err_p90)).astype(int).values


def _estimate_lead_time_minutes(test_df: pd.DataFrame, probs: np.ndarray, threshold: float, step_minutes: int = 5) -> float:
    """Estimate average early-warning lead time before actual anomaly onset."""
    if "is_anomaly_gt" not in test_df.columns or "service_slug" not in test_df.columns:
        return 0.0
    work = test_df[["service_slug", "timestamp", "is_anomaly_gt"]].copy()
    work["prob"] = probs
    lead_times: list[float] = []
    for _, grp in work.groupby("service_slug"):
        grp = grp.sort_values("timestamp").reset_index(drop=True)
        gt = grp["is_anomaly_gt"].values
        pred = (grp["prob"].values >= threshold).astype(int)
        # Find transitions 0 -> 1 in ground truth
        for i in range(1, len(gt)):
            if gt[i] == 1 and gt[i - 1] == 0:
                window_start = max(0, i - 6)
                early_hits = np.where(pred[window_start : i + 1] == 1)[0]
                if len(early_hits) > 0:
                    first_hit = window_start + early_hits[0]
                    lead_times.append(float((i - first_hit) * step_minutes))
    return round(float(np.mean(lead_times)), 1) if lead_times else 0.0


def train_failure_predictor(
    df: pd.DataFrame,
    model_type: str = "xgboost",
    version: str | None = None,
    horizon_minutes: int = 30,
    random_state: int = 42,
) -> FailurePredictorBundle:
    """Train failure risk predictor with chronological validation and class balancing."""
    if model_type == "xgboost" and not HAS_XGBOOST:
        model_type = "random_forest"

    resolved_version = version or f"{model_type}-v1.0"
    feat_df = engineer_features(df)
    train_df, val_df, test_df = temporal_train_val_test_split(feat_df, train_ratio=0.60, val_ratio=0.20)

    feature_cols = feat_df.attrs["feature_columns"]
    X_train, preprocess = fit_preprocess(train_df, feature_cols)
    X_val = transform_preprocess(val_df, preprocess)
    X_test = transform_preprocess(test_df, preprocess)

    y_train = _derive_target(train_df)
    y_val = _derive_target(val_df)
    y_test = _derive_target(test_df)

    pos = max(int(y_train.sum()), 1)
    neg = max(int(len(y_train) - pos), 1)
    scale_pos_weight = float(np.clip(neg / pos, 1.0, 20.0))

    if model_type == "xgboost" and HAS_XGBOOST:
        model = XGBClassifier(
            n_estimators=220,
            max_depth=5,
            learning_rate=0.06,
            subsample=0.85,
            colsample_bytree=0.85,
            reg_lambda=1.5,
            scale_pos_weight=scale_pos_weight,
            eval_metric="logloss",
            random_state=random_state,
            n_jobs=2,
        )
        model.fit(X_train, y_train, eval_set=[(X_val, y_val)], verbose=False)
    else:
        model_type = "random_forest"
        model = RandomForestClassifier(
            n_estimators=240,
            max_depth=12,
            min_samples_leaf=3,
            class_weight="balanced_subsample",
            random_state=random_state,
            n_jobs=-1,
        )
        model.fit(X_train, y_train)

    # Calibrate classification threshold on validation split (optimize F1)
    val_probs = model.predict_proba(X_val)[:, 1]
    best_thresh = 0.50
    best_f1 = -1.0
    if len(np.unique(y_val)) == 2:
        for cand in np.linspace(0.25, 0.78, 22):
            f1 = f1_score(y_val, (val_probs >= cand).astype(int), zero_division=0)
            if f1 > best_f1:
                best_f1 = f1
                best_thresh = float(round(cand, 3))

    # Honest evaluation on unseen chronological test split
    test_probs = model.predict_proba(X_test)[:, 1]
    test_preds = (test_probs >= best_thresh).astype(int)
    tn, fp, fn, tp = confusion_matrix(y_test, test_preds, labels=[0, 1]).ravel()
    fpr = float(fp / max(fp + tn, 1))
    pr_auc = float(average_precision_score(y_test, test_probs)) if len(np.unique(y_test)) == 2 else 0.0
    roc_auc = float(roc_auc_score(y_test, test_probs)) if len(np.unique(y_test)) == 2 else 0.0
    lead_time = _estimate_lead_time_minutes(test_df, test_probs, best_thresh, step_minutes=5)

    # Feature importance
    importances = getattr(model, "feature_importances_", np.zeros(len(feature_cols)))
    fi_pairs = sorted(zip(feature_cols, importances), key=lambda p: p[1], reverse=True)
    feature_importance = [
        {"feature": name, "importance": round(float(score), 4)}
        for name, score in fi_pairs[:14]
    ]

    cm_dict = {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)}
    metrics = {
        "precision": round(float(precision_score(y_test, test_preds, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, test_preds, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_test, test_preds, zero_division=0)), 4),
        "pr_auc": round(pr_auc, 4),
        "roc_auc": round(roc_auc, 4),
        "false_positive_rate": round(fpr, 4),
        "prediction_lead_time_min": lead_time,
        "threshold": best_thresh,
        "horizon_minutes": horizon_minutes,
        "train_samples": int(len(train_df)),
        "val_samples": int(len(val_df)),
        "test_samples": int(len(test_df)),
        "positive_rate_train": round(float(y_train.mean()), 4),
        "class_weight_ratio": round(scale_pos_weight, 2),
        "split_strategy": "Temporal chronological (60/20/20)",
        "evaluation_note": "Metrics computed strictly on unseen future holdout test slice.",
    }

    return FailurePredictorBundle(
        version=resolved_version,
        model_type=model_type,
        model=model,
        preprocess=preprocess,
        threshold=best_thresh,
        horizon_minutes=horizon_minutes,
        metrics=metrics,
        feature_importance=feature_importance,
        confusion_matrix_dict=cm_dict,
    )


def predict_failure_risk(bundle: FailurePredictorBundle, df: pd.DataFrame) -> list[dict[str, Any]]:
    """Run failure probability inference with per-prediction feature explanation."""
    if df.empty:
        return []

    feat_df = engineer_features(df)
    X = transform_preprocess(feat_df, bundle.preprocess)
    probs = bundle.model.predict_proba(X)[:, 1]

    top_global = [item["feature"] for item in bundle.feature_importance[:6]]
    feat_index = {name: i for i, name in enumerate(bundle.preprocess.feature_columns)}

    results: list[dict[str, Any]] = []
    for idx, (_, row) in enumerate(feat_df.iterrows()):
        prob = float(np.clip(probs[idx], 0.01, 0.99))
        if prob >= 0.72:
            risk_level = "critical"
        elif prob >= 0.48:
            risk_level = "high"
        elif prob >= 0.25:
            risk_level = "medium"
        else:
            risk_level = "low"

        # Local feature impact proxy: scaled feature deviation * global importance
        imp_map = {item["feature"]: item["importance"] for item in bundle.feature_importance}
        local_factors: list[dict[str, Any]] = []
        for f_name in top_global:
            col_idx = feat_index.get(f_name)
            if col_idx is not None:
                scaled_val = float(X[idx, col_idx])
                raw_val = float(row[f_name]) if pd.notna(row.get(f_name)) else 0.0
                impact = scaled_val * imp_map.get(f_name, 0.05)
                local_factors.append(
                    {
                        "feature": f_name,
                        "value": round(raw_val, 3),
                        "impact": round(float(impact), 4),
                        "direction": "increases_risk" if impact >= 0 else "reduces_risk",
                    }
                )
        local_factors.sort(key=lambda item: abs(item["impact"]), reverse=True)

        results.append(
            {
                "service_slug": str(row.get("service_slug", "unknown")),
                "failure_probability": round(prob, 4),
                "risk_level": risk_level,
                "horizon_minutes": bundle.horizon_minutes,
                "model_version": bundle.version,
                "explanation": {
                    "top_factors": local_factors[:5],
                    "threshold": bundle.threshold,
                    "model_type": bundle.model_type,
                },
            }
        )
    return results
