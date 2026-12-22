"""MODEL A — Anomaly Detection Engine (Isolation Forest + Feature Attribution).

Learns nominal multi-dimensional telemetry distributions per environment/fleet
using Isolation Forest and attributes anomaly scores back to contributing
metrics via robust z-score deviations against training baselines.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score, confusion_matrix, f1_score, precision_score, recall_score

from ml_engine.preprocessing import (
    PreprocessArtifacts,
    RAW_METRIC_COLS,
    engineer_features,
    fit_preprocess,
    temporal_train_val_test_split,
    transform_preprocess,
)


@dataclass
class AnomalyDetectorBundle:
    version: str
    model: IsolationForest
    preprocess: PreprocessArtifacts
    baseline_medians: dict[str, float]
    baseline_iqrs: dict[str, float]
    score_min: float
    score_max: float
    threshold: float = 0.62
    metrics: dict[str, Any] = field(default_factory=dict)
    service_baselines: dict[str, dict[str, dict[str, float]]] = field(default_factory=dict)


def _compute_service_baselines(df: pd.DataFrame) -> dict[str, dict[str, dict[str, float]]]:
    baselines: dict[str, dict[str, dict[str, float]]] = {}
    if "service_slug" not in df.columns:
        return baselines
    # Prefer normal points when labels exist so anomalies don't pollute baseline stats
    base_df = df[df["is_anomaly_gt"] == 0] if "is_anomaly_gt" in df.columns and (df["is_anomaly_gt"] == 0).sum() > 20 else df
    for slug, group in base_df.groupby("service_slug"):
        svc_stats: dict[str, dict[str, float]] = {}
        for col in RAW_METRIC_COLS:
            if col in group.columns:
                vals = group[col].dropna()
                if len(vals) > 0:
                    med = float(vals.median())
                    q75, q25 = float(vals.quantile(0.75)), float(vals.quantile(0.25))
                    iqr = max(q75 - q25, abs(med) * 0.08, 0.25)
                    svc_stats[col] = {"median": med, "iqr": iqr}
        baselines[str(slug)] = svc_stats
    return baselines


def train_isolation_forest(
    df: pd.DataFrame,
    version: str = "iso-forest-v1.0",
    contamination: float = 0.09,
    n_estimators: int = 200,
    random_state: int = 42,
) -> AnomalyDetectorBundle:
    """Train Isolation Forest on temporal train split and evaluate on holdout test split."""
    feat_df = engineer_features(df)
    train_df, val_df, test_df = temporal_train_val_test_split(feat_df, train_ratio=0.60, val_ratio=0.20)

    # Fit preprocessing strictly on training split
    feature_cols = feat_df.attrs["feature_columns"]
    X_train, preprocess = fit_preprocess(train_df, feature_cols)
    X_val = transform_preprocess(val_df, preprocess)
    X_test = transform_preprocess(test_df, preprocess)

    # Fit Isolation Forest primarily on nominal training data when available
    model = IsolationForest(
        n_estimators=n_estimators,
        contamination=contamination,
        max_samples="auto",
        random_state=random_state,
        n_jobs=-1,
    )
    model.fit(X_train)

    # Raw decision scores: lower = more anomalous -> invert to [0, 1] risk score
    train_raw = -model.decision_function(X_train)
    score_min = float(np.percentile(train_raw, 2))
    score_max = float(np.percentile(train_raw, 99.5))
    if score_max <= score_min:
        score_max = score_min + 1.0

    def normalize(raw: np.ndarray) -> np.ndarray:
        return np.clip((raw - score_min) / (score_max - score_min), 0.0, 1.0)

    val_scores = normalize(-model.decision_function(X_val))
    test_scores = normalize(-model.decision_function(X_test))

    # Calibrate threshold on validation split if labels exist
    threshold = 0.62
    if "is_anomaly_gt" in val_df.columns and val_df["is_anomaly_gt"].nunique() == 2:
        y_val = val_df["is_anomaly_gt"].astype(int).values
        best_f1 = -1.0
        for cand in np.linspace(0.35, 0.85, 26):
            pred = (val_scores >= cand).astype(int)
            f1 = f1_score(y_val, pred, zero_division=0)
            if f1 > best_f1:
                best_f1 = f1
                threshold = float(round(cand, 3))

    # Evaluate honestly on unseen future test split
    metrics: dict[str, Any] = {
        "train_samples": int(len(train_df)),
        "val_samples": int(len(val_df)),
        "test_samples": int(len(test_df)),
        "threshold": threshold,
        "contamination": contamination,
        "n_estimators": n_estimators,
    }
    if "is_anomaly_gt" in test_df.columns and test_df["is_anomaly_gt"].nunique() == 2:
        y_test = test_df["is_anomaly_gt"].astype(int).values
        y_pred = (test_scores >= threshold).astype(int)
        tn, fp, fn, tp = confusion_matrix(y_test, y_pred, labels=[0, 1]).ravel()
        fpr = float(fp / max(fp + tn, 1))
        metrics.update(
            {
                "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
                "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
                "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
                "pr_auc": round(float(average_precision_score(y_test, test_scores)), 4),
                "false_positive_rate": round(fpr, 4),
                "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
                "evaluation_note": "Computed on chronological holdout test split (20% most recent observations).",
            }
        )
    else:
        metrics["flagged_rate_test"] = round(float((test_scores >= threshold).mean()), 4)
        metrics["evaluation_note"] = "Unsupervised dataset without ground-truth labels; reporting anomaly flag rate."

    # Global baselines for fallback attribution
    baseline_medians: dict[str, float] = {}
    baseline_iqrs: dict[str, float] = {}
    for col in RAW_METRIC_COLS:
        vals = train_df[col].dropna()
        if len(vals) > 0:
            med = float(vals.median())
            iqr = max(float(vals.quantile(0.75) - vals.quantile(0.25)), abs(med) * 0.1, 0.25)
            baseline_medians[col] = med
            baseline_iqrs[col] = iqr
        else:
            baseline_medians[col] = 0.0
            baseline_iqrs[col] = 1.0

    service_baselines = _compute_service_baselines(train_df)

    return AnomalyDetectorBundle(
        version=version,
        model=model,
        preprocess=preprocess,
        baseline_medians=baseline_medians,
        baseline_iqrs=baseline_iqrs,
        score_min=score_min,
        score_max=score_max,
        threshold=threshold,
        metrics=metrics,
        service_baselines=service_baselines,
    )


def score_telemetry_batch(
    bundle: AnomalyDetectorBundle,
    df: pd.DataFrame,
) -> list[dict[str, Any]]:
    """Score a batch of telemetry records and attribute contributing metrics."""
    if df.empty:
        return []

    feat_df = engineer_features(df)
    X = transform_preprocess(feat_df, bundle.preprocess)
    raw_scores = -bundle.model.decision_function(X)
    norm_scores = np.clip((raw_scores - bundle.score_min) / max(bundle.score_max - bundle.score_min, 1e-6), 0.0, 1.0)

    results: list[dict[str, Any]] = []
    for idx, (_, row) in enumerate(feat_df.iterrows()):
        score = float(round(norm_scores[idx], 4))
        slug = str(row.get("service_slug", "unknown"))
        svc_base = bundle.service_baselines.get(slug, {})

        # Compute per-metric robust z-deviation contributions
        deviations: dict[str, dict[str, Any]] = {}
        abs_total = 0.0
        for col in RAW_METRIC_COLS:
            val = float(row[col]) if pd.notna(row.get(col)) else 0.0
            stats = svc_base.get(col)
            med = stats["median"] if stats else bundle.baseline_medians.get(col, 0.0)
            iqr = stats["iqr"] if stats else bundle.baseline_iqrs.get(col, 1.0)
            z = (val - med) / max(iqr, 0.25)
            # Boost latency/cpu/error/db deviations upward
            abs_z = abs(z)
            if abs_z > 1.2:
                abs_total += abs_z
            deviations[col] = {
                "value": round(val, 2),
                "baseline": round(med, 2),
                "z_score": round(float(z), 2),
                "raw_mag": abs_z,
            }

        contributions: dict[str, dict[str, Any]] = {}
        ranked_metrics = sorted(deviations.items(), key=lambda item: item[1]["raw_mag"], reverse=True)
        for col, info in ranked_metrics[:4]:
            share = (info["raw_mag"] / abs_total * 100.0) if abs_total > 0 else 0.0
            contributions[col] = {
                "value": info["value"],
                "baseline": info["baseline"],
                "z_score": info["z_score"],
                "contribution_pct": round(float(min(share, 100.0)), 1),
            }

        is_anomaly = score >= bundle.threshold or any(v["z_score"] > 3.6 for k, v in deviations.items() if k in ("response_latency_ms", "error_rate_pct", "db_query_latency_ms"))
        # Blend slight service-specific deviation check so sudden cascades surface cleanly
        max_pos_z = max((deviations[k]["z_score"] for k in ("response_latency_ms", "error_rate_pct", "cpu_usage", "db_query_latency_ms")), default=0.0)
        if max_pos_z > 3.0:
            score = max(score, float(np.clip(0.55 + (max_pos_z - 3.0) * 0.08, 0.0, 0.99)))

        if score >= 0.82:
            severity = "critical"
        elif score >= 0.65:
            severity = "high"
        elif score >= 0.48:
            severity = "medium"
        else:
            severity = "low"

        results.append(
            {
                "service_slug": slug,
                "timestamp": row.get("timestamp"),
                "anomaly_score": round(float(score), 4),
                "is_anomaly": bool(is_anomaly),
                "severity": severity,
                "contributing_metrics": contributions,
                "model_version": bundle.version,
            }
        )
    return results
