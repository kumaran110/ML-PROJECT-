"""Multi-Website Management, Domain Verification, Notifications, Integrations & Contact (/api/websites)."""
from __future__ import annotations

import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event
from backend.app.models.entities import (
    ContactInquiry,
    DomainVerification,
    IntegrationConfig,
    MonitoredSite,
    NotificationItem,
    ResolveAssessment,
    ResolveIssue,
)

router = APIRouter(tags=["Websites & Platform"])

DEFAULT_INTEGRATIONS = [
    {"provider": "github", "name": "GitHub Repositories", "category": "Source Code & Assisted PRs", "config_json": {"scope": "repo:read, pull_request:write", "note": "Required for Mode B Assisted Fix & dependency CVE audits."}},
    {"provider": "opentelemetry", "name": "OpenTelemetry Collector", "category": "Observability", "config_json": {"endpoint": "OTLP/gRPC :4317", "note": "Streams owner-authorized traces, CPU, memory, and API latency."}},
    {"provider": "lighthouse", "name": "Google PageSpeed / Lighthouse", "category": "Performance", "config_json": {"note": "Enables real LCP, INP, CLS, and TBT Core Web Vitals measurement."}},
    {"provider": "prometheus", "name": "Prometheus Metrics", "category": "Observability", "config_json": {"note": "Scrapes application latency, saturation, and error-rate time series."}},
    {"provider": "slack", "name": "Slack Alerting", "category": "Notifications", "config_json": {"note": "Delivers critical outage, TLS expiry, and verification alerts."}},
]


class IntegrationToggleRequest(BaseModel):
    is_enabled: bool
    endpoint: str | None = None


class ContactRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    email: str = Field(..., min_length=5, max_length=255)
    company: str = Field("", max_length=150)
    subject: str = Field("Platform Inquiry", max_length=200)
    message: str = Field(..., min_length=8, max_length=2000)


def _ensure_integrations(db: Session) -> list[IntegrationConfig]:
    existing = {i.provider for i in db.query(IntegrationConfig).all()}
    for item in DEFAULT_INTEGRATIONS:
        if item["provider"] not in existing:
            db.add(
                IntegrationConfig(
                    provider=item["provider"],
                    name=item["name"],
                    category=item["category"],
                    is_enabled=False,
                    config_json=item["config_json"],
                    status="not_configured",
                )
            )
    db.commit()
    return db.query(IntegrationConfig).order_by(IntegrationConfig.id.asc()).all()


@router.get("/websites/dashboard")
def websites_dashboard(db: Session = Depends(get_db), user=Depends(get_current_user)):
    sites = db.query(MonitoredSite).order_by(MonitoredSite.last_checked_at.desc().nullslast()).all()
    assessments = db.query(ResolveAssessment).order_by(ResolveAssessment.created_at.desc()).limit(10).all()
    issues = db.query(ResolveIssue).all()

    total_sites = len(sites)
    healthy = sum(1 for s in sites if s.status == "healthy")
    attention = sum(1 for s in sites if s.status in ("degraded", "critical"))
    critical_issues = sum(1 for i in issues if i.severity == "critical" and i.status not in ("verification_passed", "implemented"))
    implemented = sum(1 for i in issues if i.status in ("implemented", "verification_passed"))
    avg_health = round(sum(float(s.health_score or 0) for s in sites) / max(total_sites, 1), 1) if total_sites else 0.0

    verifs = {v.site_id: v for v in db.query(DomainVerification).all()}
    return {
        "kpis": {
            "total_websites": total_sites,
            "healthy_websites": healthy,
            "needing_attention": attention,
            "critical_issues": critical_issues,
            "implemented_fixes": implemented,
            "avg_health_score": avg_health,
            "total_assessments": db.query(ResolveAssessment).count(),
        },
        "websites": [
            {
                "id": s.id,
                "url": s.url,
                "host": s.host,
                "label": s.label or s.host,
                "status": s.status,
                "is_active": bool(s.is_active),
                "health_score": round(float(s.health_score or 0), 1),
                "failure_risk_pct": round(float(s.failure_risk_pct or 0), 1),
                "security_grade": s.security_grade,
                "latest_http_status": s.latest_http_status,
                "latest_latency_ms": s.latest_latency_ms,
                "forecast_latency_30m": s.forecast_latency_30m,
                "broken_count": s.broken_count,
                "domain_verified": bool(verifs.get(s.id) and verifs[s.id].status == "verified"),
                "verification_status": verifs[s.id].status if s.id in verifs else "unverified",
                "last_checked_at": s.last_checked_at.isoformat() if s.last_checked_at else None,
            }
            for s in sites
        ],
        "recent_assessments": [
            {
                "id": a.id,
                "host": a.host,
                "url": a.url,
                "overall_status": a.overall_status,
                "health_score": a.health_score,
                "security_score": a.security_score,
                "performance_score": a.performance_score,
                "seo_score": a.seo_score,
                "created_at": a.created_at.isoformat() if a.created_at else None,
            }
            for a in assessments[:6]
        ],
        "top_issues": [
            {
                "id": i.id,
                "assessment_id": i.assessment_id,
                "title": i.title,
                "severity": i.severity,
                "category": i.category,
                "status": i.status,
                "priority_score": i.priority_score,
                "location": i.location,
            }
            for i in sorted(issues, key=lambda x: x.priority_score, reverse=True)[:8]
        ],
    }


@router.post("/websites/{site_id}/verification-token")
def generate_verification_token(site_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    site = db.query(MonitoredSite).filter(MonitoredSite.id == site_id).first()
    if not site:
        raise HTTPException(status_code=404, detail="Website not found.")
    rec = db.query(DomainVerification).filter(DomainVerification.site_id == site.id).first()
    if not rec:
        rec = DomainVerification(
            site_id=site.id,
            domain=site.host,
            txt_record_name=f"_cascadeiq-verify.{site.host}",
            txt_record_value=f"cascadeiq-site-verification={secrets.token_hex(16)}",
            status="pending",
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
    log_audit_event(db, "DOMAIN_TOKEN_GENERATED", user=user, resource_type="domain_verification", resource_id=rec.id)
    return {
        "site_id": rec.site_id,
        "domain": rec.domain,
        "txt_record_name": rec.txt_record_name,
        "txt_record_value": rec.txt_record_value,
        "status": rec.status,
        "note": "Add this DNS TXT record to verify domain ownership before enabling authorized active testing or automated fixes.",
    }


@router.get("/notifications")
def list_notifications(db: Session = Depends(get_db), user=Depends(get_current_user)):
    rows = (
        db.query(NotificationItem)
        .filter((NotificationItem.user_id == user.id) | (NotificationItem.user_id.is_(None)))
        .order_by(NotificationItem.created_at.desc())
        .limit(30)
        .all()
    )
    return {
        "unread_count": sum(1 for r in rows if not r.is_read),
        "notifications": [
            {
                "id": r.id,
                "title": r.title,
                "message": r.message,
                "severity": r.severity,
                "category": r.category,
                "link_path": r.link_path,
                "is_read": bool(r.is_read),
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ],
    }


@router.post("/notifications/{notif_id}/read")
def mark_notification_read(notif_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    r = db.query(NotificationItem).filter(NotificationItem.id == notif_id).first()
    if r:
        r.is_read = True
        db.commit()
    return {"status": "ok"}


@router.post("/notifications/read-all")
def mark_all_read(db: Session = Depends(get_db), user=Depends(get_current_user)):
    db.query(NotificationItem).filter((NotificationItem.user_id == user.id) | (NotificationItem.user_id.is_(None))).update({"is_read": True})
    db.commit()
    return {"status": "ok"}


@router.get("/integrations")
def list_integrations(db: Session = Depends(get_db), _user=Depends(get_current_user)):
    rows = _ensure_integrations(db)
    return {
        "integrations": [
            {
                "id": r.id,
                "provider": r.provider,
                "name": r.name,
                "category": r.category,
                "is_enabled": bool(r.is_enabled),
                "status": r.status,
                "config": r.config_json or {},
            }
            for r in rows
        ]
    }


@router.patch("/integrations/{provider}")
def update_integration(provider: str, payload: IntegrationToggleRequest, db: Session = Depends(get_db), user=Depends(get_current_user)):
    _ensure_integrations(db)
    row = db.query(IntegrationConfig).filter(IntegrationConfig.provider == provider).first()
    if not row:
        raise HTTPException(status_code=404, detail="Integration not found.")
    row.is_enabled = payload.is_enabled
    cfg = dict(row.config_json or {})
    if payload.endpoint:
        cfg["endpoint"] = payload.endpoint.strip()
    row.config_json = cfg
    row.status = "pending" if payload.is_enabled else "not_configured"
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    log_audit_event(db, "INTEGRATION_UPDATE", user=user, resource_type="integration", resource_id=provider, details={"enabled": payload.is_enabled})
    return {"provider": row.provider, "is_enabled": row.is_enabled, "status": row.status, "config": row.config_json}


@router.post("/public/contact", status_code=status.HTTP_201_CREATED)
def submit_contact_inquiry(payload: ContactRequest, db: Session = Depends(get_db)):
    row = ContactInquiry(
        full_name=payload.full_name.strip(),
        email=payload.email.strip().lower(),
        company=payload.company.strip(),
        subject=payload.subject.strip(),
        message=payload.message.strip(),
    )
    db.add(row)
    db.commit()
    return {"status": "received", "message": "Thank you! Your inquiry has been logged in CASCADEIQ AI."}
