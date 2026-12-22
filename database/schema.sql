-- CASCADEIQ AI — PostgreSQL Relational Schema
-- Production-grade DDL covering all platform entities, indexes, constraints,
-- and recommended data retention policies.

CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    permissions_json JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    full_name VARCHAR(150) NOT NULL,
    hashed_password VARCHAR(255) NOT NULL,
    role_id INTEGER NOT NULL REFERENCES roles(id),
    title VARCHAR(100) DEFAULT 'Site Reliability Engineer',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

CREATE TABLE IF NOT EXISTS services (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(50) NOT NULL,
    tier INTEGER DEFAULT 2,
    owner VARCHAR(100) DEFAULT 'Platform',
    region VARCHAR(50) DEFAULT 'us-east-1',
    version VARCHAR(40) DEFAULT 'v1.0.0',
    description TEXT,
    baseline_json JSONB DEFAULT '{}'::jsonb,
    status VARCHAR(30) DEFAULT 'healthy',
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_services_slug ON services(slug);

CREATE TABLE IF NOT EXISTS service_dependencies (
    id SERIAL PRIMARY KEY,
    source_service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    target_service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    protocol VARCHAR(40) DEFAULT 'HTTPS',
    weight DOUBLE PRECISION DEFAULT 0.7,
    criticality VARCHAR(20) DEFAULT 'medium',
    UNIQUE (source_service_id, target_service_id)
);

-- Retention recommendation: partition by month; retain hot rows 30d, downsample >30d
CREATE TABLE IF NOT EXISTS telemetry (
    id BIGSERIAL PRIMARY KEY,
    service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    timestamp TIMESTAMPTZ NOT NULL,
    cpu_usage DOUBLE PRECISION,
    memory_usage DOUBLE PRECISION,
    response_latency_ms DOUBLE PRECISION,
    request_rate_rps DOUBLE PRECISION,
    error_rate_pct DOUBLE PRECISION,
    network_throughput_mbps DOUBLE PRECISION,
    db_query_latency_ms DOUBLE PRECISION,
    uptime_pct DOUBLE PRECISION,
    is_simulated BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_telemetry_svc_env_ts ON telemetry(service_id, environment, timestamp DESC);

-- Retention recommendation: 14-30 days hot logs, archive older logs to object storage
CREATE TABLE IF NOT EXISTS logs (
    id BIGSERIAL PRIMARY KEY,
    service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    timestamp TIMESTAMPTZ NOT NULL,
    level VARCHAR(16) NOT NULL,
    message TEXT NOT NULL,
    trace_id VARCHAR(64),
    metadata_json JSONB DEFAULT '{}'::jsonb,
    is_simulated BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_logs_svc_ts ON logs(service_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_logs_trace_id ON logs(trace_id);

CREATE TABLE IF NOT EXISTS traces (
    id BIGSERIAL PRIMARY KEY,
    trace_id VARCHAR(64) UNIQUE NOT NULL,
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    root_service VARCHAR(100) NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL,
    total_duration_ms DOUBLE PRECISION NOT NULL,
    status VARCHAR(20) NOT NULL,
    spans_json JSONB NOT NULL,
    is_simulated BOOLEAN DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS anomalies (
    id BIGSERIAL PRIMARY KEY,
    service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    detected_at TIMESTAMPTZ NOT NULL,
    anomaly_score DOUBLE PRECISION NOT NULL,
    severity VARCHAR(20) NOT NULL,
    model_version VARCHAR(60),
    contributing_metrics_json JSONB DEFAULT '{}'::jsonb,
    summary TEXT,
    status VARCHAR(25) DEFAULT 'open',
    is_simulated BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_anomalies_env_ts ON anomalies(environment, detected_at DESC);

CREATE TABLE IF NOT EXISTS predictions (
    id BIGSERIAL PRIMARY KEY,
    service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    predicted_at TIMESTAMPTZ NOT NULL,
    horizon_minutes INTEGER DEFAULT 30,
    failure_probability DOUBLE PRECISION NOT NULL,
    risk_level VARCHAR(20) NOT NULL,
    model_version VARCHAR(60),
    explanation_json JSONB DEFAULT '{}'::jsonb,
    forecast_series_json JSONB DEFAULT '[]'::jsonb,
    is_simulated BOOLEAN DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_predictions_env_ts ON predictions(environment, predicted_at DESC);

CREATE TABLE IF NOT EXISTS incidents (
    id BIGSERIAL PRIMARY KEY,
    incident_code VARCHAR(32) UNIQUE NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    severity VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'investigating',
    environment VARCHAR(30) NOT NULL DEFAULT 'production',
    affected_service_id INTEGER NOT NULL REFERENCES services(id),
    probable_root_cause VARCHAR(150),
    confidence_score DOUBLE PRECISION DEFAULT 0.0,
    detected_at TIMESTAMPTZ NOT NULL,
    resolved_at TIMESTAMPTZ,
    resolution_notes TEXT,
    related_anomalies_json JSONB DEFAULT '[]'::jsonb,
    history_json JSONB DEFAULT '[]'::jsonb,
    root_cause_report_json JSONB DEFAULT '{}'::jsonb,
    assigned_to VARCHAR(120)
);
CREATE INDEX IF NOT EXISTS idx_incidents_status_sev ON incidents(status, severity);

CREATE TABLE IF NOT EXISTS model_versions (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    version VARCHAR(60) UNIQUE NOT NULL,
    model_type VARCHAR(60) NOT NULL,
    dataset_name VARCHAR(120),
    status VARCHAR(30) DEFAULT 'trained',
    is_active BOOLEAN DEFAULT FALSE,
    hyperparameters_json JSONB DEFAULT '{}'::jsonb,
    metrics_json JSONB DEFAULT '{}'::jsonb,
    feature_importance_json JSONB DEFAULT '[]'::jsonb,
    confusion_matrix_json JSONB DEFAULT '{}'::jsonb,
    artifact_path VARCHAR(255),
    trained_at TIMESTAMPTZ DEFAULT NOW(),
    notes TEXT
);

CREATE TABLE IF NOT EXISTS datasets (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    filename VARCHAR(255) NOT NULL,
    version VARCHAR(40) DEFAULT 'v1.0',
    source_type VARCHAR(40) DEFAULT 'simulated',
    row_count INTEGER DEFAULT 0,
    column_count INTEGER DEFAULT 0,
    file_path VARCHAR(255) NOT NULL,
    schema_json JSONB DEFAULT '[]'::jsonb,
    stats_json JSONB DEFAULT '{}'::jsonb,
    missing_values_json JSONB DEFAULT '{}'::jsonb,
    preprocessing_history_json JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
    id BIGSERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_email VARCHAR(255),
    action VARCHAR(120) NOT NULL,
    resource_type VARCHAR(80),
    resource_id VARCHAR(80),
    details_json JSONB DEFAULT '{}'::jsonb,
    ip_address VARCHAR(64),
    created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_events(created_at DESC);
