# CASCADEIQ AI — API Reference

Interactive OpenAPI documentation is served automatically at **`/api/docs`** when the FastAPI backend is running.

| Group | Endpoint | Method | Auth | Description |
|---|---|---|---|---|
| Health | `/api/health` | GET | Public | Service status & loaded ML model versions |
| Auth | `/api/auth/login` | POST | Public | Authenticate and obtain JWT bearer token |
| Auth | `/api/auth/register` | POST | Public | Register a new SRE account |
| Auth | `/api/auth/me` | GET | Bearer | Current user profile & RBAC role |
| Overview | `/api/overview` | GET | Bearer | Aggregated KPIs, timelines, health distribution, alerts |
| Services | `/api/services` | GET | Bearer | Service inventory with latest telemetry & risk |
| Services | `/api/services/{slug}` | GET | Bearer | Service detail, dependencies, history, anomalies |
| Telemetry | `/api/telemetry` | GET | Bearer | Historical & comparison time-series telemetry |
| Telemetry | `/api/telemetry/tick` | POST | Bearer | Trigger immediate simulated tick + ML inference |
| Telemetry | `/api/telemetry/ws` | WS | — | Live WebSocket stream of scored telemetry |
| Logs | `/api/logs` | GET | Bearer | Filtered structured application logs |
| Traces | `/api/logs/traces` | GET | Bearer | Distributed request traces & span timings |
| Anomalies | `/api/anomalies` | GET | Bearer | Isolation Forest detections & metric attribution |
| Anomalies | `/api/anomalies/scan` | POST | RBAC | On-demand Isolation Forest fleet scan |
| Anomalies | `/api/anomalies/{id}` | PATCH | RBAC | Update anomaly triage status |
| Predictions | `/api/predictions` | GET | Bearer | 30m failure probabilities, explanations, forecasts |
| Predictions | `/api/predictions/{slug}/forecast` | GET | Bearer | Per-metric autoregressive forecast & bounds |
| Dependencies | `/api/dependencies` | GET | Bearer | Directed React Flow graph JSON |
| Dependencies | `/api/dependencies/propagation/{slug}` | GET | Bearer | Failure Propagation Intelligence blast radius |
| Root Cause | `/api/root-cause` | GET | Bearer | Ranked probable root causes, logs, traces, timeline |
| Incidents | `/api/incidents` | GET/POST | Bearer/RBAC | Filter, search, create incidents (auto-ranks RCA) |
| Incidents | `/api/incidents/{id}` | PATCH | RBAC | Update status, severity, notes & history |
| ML Models | `/api/models` | GET | Bearer | List trained model versions & metrics |
| ML Models | `/api/models/train` | POST | RBAC | Train Isolation Forest / XGBoost / Random Forest |
| ML Models | `/api/models/{id}/activate` | POST | RBAC | Promote model version to live inference |
| Datasets | `/api/datasets` | GET | Bearer | List registered datasets with audit metadata |
| Datasets | `/api/datasets/{id}/preview` | GET | Bearer | Preview rows, stats & missing-value audit |
| Datasets | `/api/datasets/upload` | POST | RBAC | Upload & validate CSV dataset |
| Datasets | `/api/datasets/generate-synthetic` | POST | RBAC | Generate labeled simulated AIOps dataset |
| Settings | `/api/settings` | GET | Bearer | Thresholds, scenarios, audit events |
| Settings | `/api/settings/scenario` | POST | RBAC | Inject live cascading failure scenario |
| Settings | `/api/settings/search` | GET | Bearer | Global quick-jump search |
| URL Analyzer | `/api/url-analyzer/scan` | POST | Bearer | Live real-time website scan, ML inference & solutions |
| URL Analyzer | `/api/url-analyzer/sites` | GET | Bearer | List live monitored websites |
| URL Analyzer | `/api/url-analyzer/sites/{id}/probe` | POST | Bearer | Immediate live HTTP/DNS/ML probe |
| URL Analyzer | `/api/url-analyzer/export-csv/{id}` | GET | Bearer | Download collected real telemetry CSV |
| Sentinel | `/api/sentinel/pin` | POST | Bearer | Permanently pin URL & run deep passive security audit |
| Sentinel | `/api/sentinel/sites/{id}` | GET | Bearer | Full dossier: plain-English problems, risks, solutions, events & feedback |
| Sentinel | `/api/sentinel/sites/{id}/deep-scan` | POST | Bearer | Re-scan and log before → after change events |
| Sentinel | `/api/sentinel/sites/{id}/feedback` | POST | Bearer | Persist triage feedback & chosen solution |
| RESOLVE | `/api/resolve/analyze` | POST | Bearer | Run full CASCADEIQ RESOLVE assessment & baseline |
| RESOLVE | `/api/resolve/assessments/{id}` | GET | Bearer | Load assessment, issues, solutions, SWOT & verifications |
| RESOLVE | `/api/resolve/issues/{id}/status` | PATCH | Bearer | Update issue remediation lifecycle status |
| RESOLVE | `/api/resolve/assessments/{id}/verify` | POST | Bearer | Re-run passive verification & compute before/after deltas |
| RESOLVE | `/api/resolve/assessments/{id}/report` | GET | Bearer | Export Final Intelligence Report (`?format=md|json`) |
