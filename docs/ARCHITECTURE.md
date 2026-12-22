# CASCADEIQ AI — System Architecture

> **Tagline:** Predict. Diagnose. Prevent.

## Overview

CASCADEIQ AI is a predictive AIOps intelligence and root-cause analysis platform built with a modular Python/FastAPI backend, real Scikit-learn & XGBoost machine learning engine, directed graph propagation engine (NetworkX), PostgreSQL-compatible relational database (SQLAlchemy), and a dark enterprise React + TypeScript + Tailwind + Recharts + React Flow frontend.

```mermaid
flowchart LR
    SIM["Telemetry, Log & Trace Simulator"] --> API["FastAPI Backend + WebSocket Hub"]
    CSV["CSV Dataset Upload"] --> API
    API --> DB[("PostgreSQL / SQLite (SQLAlchemy)")]
    API --> ML["ML Engine (Isolation Forest, XGBoost, RF, Ridge Forecast)"]
    ML --> REG["Model Registry (joblib)"]
    API --> FPI["Failure Propagation & Root-Cause Engine (NetworkX)"]
    FPI --> UI["React + TypeScript + React Flow + Recharts"]
    API --> UI
```

## Core Intelligence Layers

### 1. Preprocessing & Temporal Splitting (`ml_engine/preprocessing.py`)
- Temporal forward-fill & median imputation inside each service group.
- Engineered rolling means (3-step), rolling std (5-step), lag-2, first-difference deltas, and domain interaction ratios (`latency_per_rps`, `db_latency_share`, `error_pressure`, `resource_saturation`).
- Strict **chronological 60 / 20 / 20 train / validation / test split** to guarantee zero future data leakage.

### 2. Model A — Anomaly Detection (`ml_engine/anomaly_detector.py`)
- **Algorithm:** Isolation Forest (`n_estimators=200`).
- **Outputs:** Normalized anomaly score `[0, 1]`, severity tier, per-service robust z-score deviations, and percentage contribution per metric.

### 3. Model B — Failure Risk Prediction (`ml_engine/failure_predictor.py`)
- **Algorithms:** XGBoost Classifier & Random Forest Classifier (with `scale_pos_weight` / `balanced_subsample` class imbalance handling).
- **Evaluation:** Precision, Recall, F1, PR-AUC, ROC-AUC, False-Positive Rate, Confusion Matrix, and average Early-Warning Lead Time (minutes).
- **Explainability:** Local feature impact estimates combining scaled deviations with global feature importance.

### 4. Model C — Sequential Forecasting (`ml_engine/timeseries_forecaster.py`)
- Regularized autoregressive Ridge lag forecaster providing 30-minute horizons with empirical 90% uncertainty bands.
- Includes specification metadata for optional stacked LSTM GPU training.

### 5. Model D — Failure Propagation Intelligence & Root-Cause Ranking (`backend/app/services/dependency_engine.py`)
- Represents services as a directed graph where edge `A -> B` means `A` depends on `B`.
- Reverse-graph traversal computes blast radius, hop distance, and compound coupling weights.
- Explicitly distinguishes **observed anomalies** from **predicted downstream risks**.
- Root-cause ranking score blends anomaly severity (`0.38`), temporal onset precedence (`0.24`), latency correlation (`0.20`), and topological prior (`0.18`), with an explicit disclaimer that correlation alone does not prove causality.
