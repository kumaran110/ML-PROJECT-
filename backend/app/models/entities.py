"""Relational SQLAlchemy ORM entities for CASCADEIQ AI."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from backend.app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Role(Base):
    __tablename__ = "roles"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(50), unique=True, nullable=False, index=True)
    description = Column(Text, default="")
    permissions_json = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    users = relationship("User", back_populates="role")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    full_name = Column(String(150), nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role_id = Column(Integer, ForeignKey("roles.id"), nullable=False)
    title = Column(String(100), default="Site Reliability Engineer")
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    last_login_at = Column(DateTime(timezone=True), nullable=True)

    role = relationship("Role", back_populates="users")


class Service(Base):
    __tablename__ = "services"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(100), unique=True, nullable=False, index=True)
    name = Column(String(150), nullable=False)
    category = Column(String(50), nullable=False)
    tier = Column(Integer, default=2)
    owner = Column(String(100), default="Platform")
    region = Column(String(50), default="us-east-1")
    version = Column(String(40), default="v1.0.0")
    description = Column(Text, default="")
    baseline_json = Column(JSON, default=dict)
    status = Column(String(30), default="healthy")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class ServiceDependency(Base):
    __tablename__ = "service_dependencies"
    __table_args__ = (UniqueConstraint("source_service_id", "target_service_id", name="uq_svc_dep"),)

    id = Column(Integer, primary_key=True, index=True)
    source_service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    target_service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    protocol = Column(String(40), default="HTTPS")
    weight = Column(Float, default=0.7)
    criticality = Column(String(20), default="medium")

    source_service = relationship("Service", foreign_keys=[source_service_id])
    target_service = relationship("Service", foreign_keys=[target_service_id])


class Telemetry(Base):
    __tablename__ = "telemetry"
    __table_args__ = (Index("idx_telemetry_svc_env_ts", "service_id", "environment", "timestamp"),)

    id = Column(Integer, primary_key=True, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    environment = Column(String(30), default="production", index=True)
    timestamp = Column(DateTime(timezone=True), default=utcnow, index=True)
    cpu_usage = Column(Float, nullable=True)
    memory_usage = Column(Float, nullable=True)
    response_latency_ms = Column(Float, nullable=True)
    request_rate_rps = Column(Float, nullable=True)
    error_rate_pct = Column(Float, nullable=True)
    network_throughput_mbps = Column(Float, nullable=True)
    db_query_latency_ms = Column(Float, nullable=True)
    uptime_pct = Column(Float, nullable=True)
    is_simulated = Column(Boolean, default=True)

    service = relationship("Service")


class LogEntry(Base):
    __tablename__ = "logs"
    __table_args__ = (Index("idx_logs_svc_ts", "service_id", "timestamp"),)

    id = Column(Integer, primary_key=True, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    environment = Column(String(30), default="production", index=True)
    timestamp = Column(DateTime(timezone=True), default=utcnow, index=True)
    level = Column(String(16), nullable=False, index=True)
    message = Column(Text, nullable=False)
    trace_id = Column(String(64), nullable=True, index=True)
    metadata_json = Column(JSON, default=dict)
    is_simulated = Column(Boolean, default=True)

    service = relationship("Service")


class TraceRecord(Base):
    __tablename__ = "traces"

    id = Column(Integer, primary_key=True, index=True)
    trace_id = Column(String(64), unique=True, nullable=False, index=True)
    environment = Column(String(30), default="production", index=True)
    root_service = Column(String(100), nullable=False)
    timestamp = Column(DateTime(timezone=True), default=utcnow, index=True)
    total_duration_ms = Column(Float, nullable=False)
    status = Column(String(20), nullable=False)
    spans_json = Column(JSON, nullable=False)
    is_simulated = Column(Boolean, default=True)


class Anomaly(Base):
    __tablename__ = "anomalies"
    __table_args__ = (Index("idx_anomalies_env_ts", "environment", "detected_at"),)

    id = Column(Integer, primary_key=True, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    environment = Column(String(30), default="production", index=True)
    detected_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    anomaly_score = Column(Float, nullable=False)
    severity = Column(String(20), nullable=False, index=True)
    model_version = Column(String(60), default="iso-forest-v1.0")
    contributing_metrics_json = Column(JSON, default=dict)
    summary = Column(Text, default="")
    status = Column(String(25), default="open")
    is_simulated = Column(Boolean, default=True)

    service = relationship("Service")


class Prediction(Base):
    __tablename__ = "predictions"
    __table_args__ = (Index("idx_predictions_env_ts", "environment", "predicted_at"),)

    id = Column(Integer, primary_key=True, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False)
    environment = Column(String(30), default="production", index=True)
    predicted_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    horizon_minutes = Column(Integer, default=30)
    failure_probability = Column(Float, nullable=False)
    risk_level = Column(String(20), nullable=False, index=True)
    model_version = Column(String(60), default="xgboost-v1.0")
    explanation_json = Column(JSON, default=dict)
    forecast_series_json = Column(JSON, default=list)
    is_simulated = Column(Boolean, default=True)

    service = relationship("Service")


class Incident(Base):
    __tablename__ = "incidents"

    id = Column(Integer, primary_key=True, index=True)
    incident_code = Column(String(32), unique=True, nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    severity = Column(String(20), nullable=False, index=True)
    status = Column(String(30), default="investigating", index=True)
    environment = Column(String(30), default="production", index=True)
    affected_service_id = Column(Integer, ForeignKey("services.id"), nullable=False)
    probable_root_cause = Column(String(150), nullable=True)
    confidence_score = Column(Float, default=0.0)
    detected_at = Column(DateTime(timezone=True), default=utcnow, index=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    resolution_notes = Column(Text, default="")
    related_anomalies_json = Column(JSON, default=list)
    history_json = Column(JSON, default=list)
    root_cause_report_json = Column(JSON, default=dict)
    assigned_to = Column(String(120), default="On-Call SRE")

    affected_service = relationship("Service")


class ModelVersion(Base):
    __tablename__ = "model_versions"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    version = Column(String(60), unique=True, nullable=False, index=True)
    model_type = Column(String(60), nullable=False)
    dataset_name = Column(String(120), default="sample_telemetry.csv")
    status = Column(String(30), default="trained")
    is_active = Column(Boolean, default=False)
    hyperparameters_json = Column(JSON, default=dict)
    metrics_json = Column(JSON, default=dict)
    feature_importance_json = Column(JSON, default=list)
    confusion_matrix_json = Column(JSON, default=dict)
    artifact_path = Column(String(255), default="")
    trained_at = Column(DateTime(timezone=True), default=utcnow)
    notes = Column(Text, default="")


class Dataset(Base):
    __tablename__ = "datasets"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    filename = Column(String(255), nullable=False)
    version = Column(String(40), default="v1.0")
    source_type = Column(String(40), default="simulated")
    row_count = Column(Integer, default=0)
    column_count = Column(Integer, default=0)
    file_path = Column(String(255), nullable=False)
    schema_json = Column(JSON, default=list)
    stats_json = Column(JSON, default=dict)
    missing_values_json = Column(JSON, default=dict)
    preprocessing_history_json = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class AuditEvent(Base):
    __tablename__ = "audit_events"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_email = Column(String(255), default="system@cascadeiq.ai")
    action = Column(String(120), nullable=False)
    resource_type = Column(String(80), nullable=True)
    resource_id = Column(String(80), nullable=True)
    details_json = Column(JSON, default=dict)
    ip_address = Column(String(64), default="internal")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class UrlScan(Base):
    __tablename__ = "url_scans"

    id = Column(Integer, primary_key=True, index=True)
    url = Column(String(1024), nullable=False, index=True)
    final_url = Column(String(1024), nullable=True)
    host = Column(String(255), nullable=False, index=True)
    scan_mode = Column(String(20), default="full")
    status = Column(String(30), default="healthy")
    health_score = Column(Float, default=0.0)
    failure_risk_pct = Column(Float, default=0.0)
    security_grade = Column(String(4), default="C")
    http_status = Column(Integer, nullable=True)
    latency_ms = Column(Float, nullable=True)
    pages_checked = Column(Integer, default=0)
    assets_checked = Column(Integer, default=0)
    broken_count = Column(Integer, default=0)
    title = Column(String(300), default="")
    report_json = Column(JSON, default=dict)
    created_by = Column(String(255), default="admin@cascadeiq.ai")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class MonitoredSite(Base):
    __tablename__ = "monitored_sites"

    id = Column(Integer, primary_key=True, index=True)
    url = Column(String(1024), unique=True, nullable=False, index=True)
    host = Column(String(255), nullable=False, index=True)
    label = Column(String(200), default="")
    poll_interval_sec = Column(Integer, default=20)
    is_active = Column(Boolean, default=True)
    status = Column(String(30), default="healthy")
    health_score = Column(Float, default=100.0)
    failure_risk_pct = Column(Float, default=0.0)
    anomaly_score = Column(Float, default=0.0)
    security_grade = Column(String(4), default="B")
    latest_http_status = Column(Integer, nullable=True)
    latest_latency_ms = Column(Float, nullable=True)
    latest_p95_ms = Column(Float, nullable=True)
    latest_error_rate_pct = Column(Float, default=0.0)
    latest_payload_kb = Column(Float, default=0.0)
    broken_count = Column(Integer, default=0)
    forecast_latency_30m = Column(Float, nullable=True)
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    latest_report_json = Column(JSON, default=dict)
    created_by = Column(String(255), default="admin@cascadeiq.ai")
    created_at = Column(DateTime(timezone=True), default=utcnow)


class SiteMetricSample(Base):
    __tablename__ = "site_metric_samples"
    __table_args__ = (Index("idx_site_sample_ts", "site_id", "timestamp"),)

    id = Column(Integer, primary_key=True, index=True)
    site_id = Column(Integer, ForeignKey("monitored_sites.id", ondelete="CASCADE"), nullable=False)
    timestamp = Column(DateTime(timezone=True), default=utcnow, index=True)
    http_status = Column(Integer, nullable=True)
    dns_ms = Column(Float, default=0.0)
    tls_ms = Column(Float, default=0.0)
    latency_ms = Column(Float, default=0.0)
    payload_kb = Column(Float, default=0.0)
    error_rate_pct = Column(Float, default=0.0)
    broken_resources = Column(Integer, default=0)
    anomaly_score = Column(Float, default=0.0)
    failure_probability = Column(Float, default=0.0)
    is_ok = Column(Boolean, default=True)
    error = Column(String(255), nullable=True)

    site = relationship("MonitoredSite")


class SiteEventLog(Base):
    __tablename__ = "site_event_logs"
    __table_args__ = (Index("idx_site_event_ts", "site_id", "timestamp"),)

    id = Column(Integer, primary_key=True, index=True)
    site_id = Column(Integer, ForeignKey("monitored_sites.id", ondelete="CASCADE"), nullable=False)
    timestamp = Column(DateTime(timezone=True), default=utcnow, index=True)
    event_type = Column(String(60), nullable=False, index=True)  # scan | status_change | latency_shift | security_change | resource_change | domain_change | feedback
    severity = Column(String(20), default="info", index=True)  # critical | high | medium | low | info
    title = Column(String(260), nullable=False)
    detail = Column(Text, default="")
    before_value = Column(String(255), nullable=True)
    after_value = Column(String(255), nullable=True)

    site = relationship("MonitoredSite")


class FindingFeedback(Base):
    __tablename__ = "finding_feedback"
    __table_args__ = (Index("idx_finding_fb_site", "site_id", "created_at"),)

    id = Column(Integer, primary_key=True, index=True)
    site_id = Column(Integer, ForeignKey("monitored_sites.id", ondelete="CASCADE"), nullable=False)
    finding_key = Column(String(160), nullable=False, index=True)
    finding_title = Column(String(260), nullable=False)
    triage_status = Column(String(30), default="acknowledged")  # open | acknowledged | resolved | accepted_risk | false_positive
    rating = Column(String(20), default="helpful")  # helpful | needs_review
    chosen_solution = Column(String(120), default="")
    comment = Column(Text, default="")
    author_email = Column(String(255), default="admin@cascadeiq.ai")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    site = relationship("MonitoredSite")


class ResolveAssessment(Base):
    __tablename__ = "resolve_assessments"

    id = Column(Integer, primary_key=True, index=True)
    site_id = Column(Integer, ForeignKey("monitored_sites.id", ondelete="SET NULL"), nullable=True)
    url = Column(String(1024), nullable=False, index=True)
    final_url = Column(String(1024), nullable=True)
    host = Column(String(255), nullable=False, index=True)
    overall_status = Column(String(30), default="degraded")
    health_score = Column(Float, default=0.0)
    risk_score = Column(Float, default=0.0)
    security_score = Column(Float, default=0.0)
    performance_score = Column(Float, default=0.0)
    seo_score = Column(Float, default=0.0)
    ux_score = Column(Float, default=0.0)
    baseline_json = Column(JSON, default=dict)
    report_json = Column(JSON, default=dict)
    created_by = Column(String(255), default="admin@cascadeiq.ai")
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class ResolveIssue(Base):
    __tablename__ = "resolve_issues"
    __table_args__ = (Index("idx_resolve_issue_assessment", "assessment_id", "priority_score"),)

    id = Column(Integer, primary_key=True, index=True)
    assessment_id = Column(Integer, ForeignKey("resolve_assessments.id", ondelete="CASCADE"), nullable=False)
    issue_key = Column(String(120), nullable=False, index=True)
    category = Column(String(40), nullable=False, index=True)  # performance|security|ui_ux|seo|availability|technology
    finding_state = Column(String(30), default="confirmed")  # confirmed|suspected|untested
    observation_scope = Column(String(40), default="external_observable")
    severity = Column(String(20), nullable=False, index=True)  # critical|high|medium|low
    priority_bucket = Column(String(25), default="medium")  # critical|high|medium|long_term
    priority_score = Column(Float, default=50.0)
    title = Column(String(260), nullable=False)
    location = Column(String(300), default="")
    owasp_ref = Column(String(120), default="")
    status = Column(String(40), default="recommended", index=True)  # recommended|awaiting_implementation|implemented|verification_passed|verification_failed|partially_resolved
    details_json = Column(JSON, default=dict)
    verification_result_json = Column(JSON, default=dict)
    updated_at = Column(DateTime(timezone=True), default=utcnow)

    assessment = relationship("ResolveAssessment")


class ResolveVerificationRun(Base):
    __tablename__ = "resolve_verification_runs"

    id = Column(Integer, primary_key=True, index=True)
    assessment_id = Column(Integer, ForeignKey("resolve_assessments.id", ondelete="CASCADE"), nullable=False, index=True)
    baseline_metrics_json = Column(JSON, default=dict)
    new_metrics_json = Column(JSON, default=dict)
    deltas_json = Column(JSON, default=dict)
    summary_json = Column(JSON, default=dict)
    conditions_note = Column(Text, default="")
    verified_at = Column(DateTime(timezone=True), default=utcnow, index=True)

    assessment = relationship("ResolveAssessment")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, nullable=False, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class DomainVerification(Base):
    __tablename__ = "domain_verifications"

    id = Column(Integer, primary_key=True, index=True)
    site_id = Column(Integer, ForeignKey("monitored_sites.id", ondelete="CASCADE"), nullable=False, unique=True)
    domain = Column(String(255), nullable=False, index=True)
    txt_record_name = Column(String(255), nullable=False)
    txt_record_value = Column(String(255), nullable=False)
    status = Column(String(30), default="pending")
    verified_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    site = relationship("MonitoredSite")


class IntegrationConfig(Base):
    __tablename__ = "integration_configs"

    id = Column(Integer, primary_key=True, index=True)
    provider = Column(String(60), unique=True, nullable=False, index=True)
    name = Column(String(120), nullable=False)
    category = Column(String(60), default="observability")
    is_enabled = Column(Boolean, default=False)
    config_json = Column(JSON, default=dict)
    status = Column(String(30), default="not_configured")
    updated_at = Column(DateTime(timezone=True), default=utcnow)


class NotificationItem(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(200), nullable=False)
    message = Column(Text, default="")
    severity = Column(String(20), default="info")
    category = Column(String(40), default="system")
    link_path = Column(String(160), default="/app")
    is_read = Column(Boolean, default=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, index=True)


class ContactInquiry(Base):
    __tablename__ = "contact_inquiries"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(150), nullable=False)
    email = Column(String(255), nullable=False)
    company = Column(String(150), default="")
    subject = Column(String(200), default="Platform Inquiry")
    message = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
