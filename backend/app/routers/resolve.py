"""CASCADEIQ RESOLVE API (/api/resolve) — Analysis, Remediation, Verification & Reports."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import get_current_user, log_audit_event
from backend.app.models.entities import ResolveAssessment, ResolveIssue, ResolveVerificationRun
from backend.app.services.resolve_engine import (
    compare_baseline_and_verify,
    render_markdown_report,
    run_resolve_assessment,
)
from backend.app.services.telemetry_loop import runtime

router = APIRouter(prefix="/resolve", tags=["CASCADEIQ RESOLVE"])


class ResolveAnalyzeRequest(BaseModel):
    url: str = Field(..., min_length=3, max_length=1024)


class IssueStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(recommended|awaiting_implementation|implemented|verification_passed|verification_failed|partially_resolved)$")


def _serialize_assessment(a: ResolveAssessment) -> dict:
    return {
        "id": a.id,
        "url": a.url,
        "final_url": a.final_url,
        "host": a.host,
        "overall_status": a.overall_status,
        "health_score": a.health_score,
        "risk_score": a.risk_score,
        "security_score": a.security_score,
        "performance_score": a.performance_score,
        "seo_score": a.seo_score,
        "ux_score": a.ux_score,
        "created_by": a.created_by,
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


def _serialize_issue(i: ResolveIssue) -> dict:
    return {
        "id": i.id,
        "assessment_id": i.assessment_id,
        "issue_key": i.issue_key,
        "category": i.category,
        "finding_state": i.finding_state,
        "observation_scope": i.observation_scope,
        "severity": i.severity,
        "priority_bucket": i.priority_bucket,
        "priority_score": i.priority_score,
        "title": i.title,
        "location": i.location,
        "owasp_ref": i.owasp_ref,
        "status": i.status,
        "details": i.details_json or {},
        "verification_result": i.verification_result_json or {},
        "updated_at": i.updated_at.isoformat() if i.updated_at else None,
    }


def _serialize_verification(v: ResolveVerificationRun) -> dict:
    return {
        "id": v.id,
        "assessment_id": v.assessment_id,
        "baseline_metrics": v.baseline_metrics_json or {},
        "new_metrics": v.new_metrics_json or {},
        "deltas": v.deltas_json or {},
        "summary": v.summary_json or {},
        "conditions_note": v.conditions_note,
        "verified_at": v.verified_at.isoformat() if v.verified_at else None,
    }


@router.get("/assessments")
def list_assessments(limit: int = Query(25, ge=1, le=60), db: Session = Depends(get_db), _user=Depends(get_current_user)):
    rows = db.query(ResolveAssessment).order_by(ResolveAssessment.created_at.desc()).limit(limit).all()
    out = []
    for a in rows:
        cnt = db.query(ResolveIssue).filter(ResolveIssue.assessment_id == a.id).count()
        passed = db.query(ResolveIssue).filter(ResolveIssue.assessment_id == a.id, ResolveIssue.status == "verification_passed").count()
        out.append({**_serialize_assessment(a), "issues_count": cnt, "verified_fixed_count": passed})
    return {"assessments": out}


@router.post("/analyze", status_code=status.HTTP_201_CREATED)
async def analyze_website(
    payload: ResolveAnalyzeRequest,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """Run full CASCADEIQ RESOLVE analysis, save baseline, and generate prioritized remediation items."""
    try:
        result = await run_resolve_assessment(
            payload.url, anomaly_bundle=runtime.anomaly_bundle, predictor_bundle=runtime.predictor_bundle
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Analysis failed: {exc}") from exc

    rep = result["report"]
    scores = rep["scores"]
    assessment = ResolveAssessment(
        url=rep["url"],
        final_url=rep["final_url"],
        host=rep["host"],
        overall_status=rep["overall_status"],
        health_score=rep["health_score"],
        risk_score=rep["risk_score"],
        security_score=scores["security"],
        performance_score=scores["performance"],
        seo_score=scores["seo"],
        ux_score=scores["ux_accessibility"],
        baseline_json=result["baseline"],
        report_json=rep,
        created_by=user.email,
    )
    db.add(assessment)
    db.flush()

    created_issues: list[ResolveIssue] = []
    for iss in result["issues"]:
        row = ResolveIssue(
            assessment_id=assessment.id,
            issue_key=iss["issue_key"],
            category=iss["category"],
            finding_state=iss["finding_state"],
            observation_scope=iss["observation_scope"],
            severity=iss["severity"],
            priority_bucket=iss["priority_bucket"],
            priority_score=iss["priority_score"],
            title=iss["title"],
            location=iss["location"],
            owasp_ref=iss["owasp_ref"],
            status="recommended",
            details_json=iss["details"],
        )
        db.add(row)
        created_issues.append(row)

    db.commit()
    db.refresh(assessment)
    for r in created_issues:
        db.refresh(r)

    log_audit_event(db, "RESOLVE_ANALYZE", user=user, resource_type="resolve_assessment", resource_id=assessment.id, details={"url": rep["url"], "issues": len(created_issues)})
    return {
        "assessment": _serialize_assessment(assessment),
        "report": rep,
        "issues": [_serialize_issue(r) for r in created_issues],
        "verifications": [],
    }


@router.get("/assessments/{assessment_id}")
def get_assessment(assessment_id: int, db: Session = Depends(get_db), _user=Depends(get_current_user)):
    a = db.query(ResolveAssessment).filter(ResolveAssessment.id == assessment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    issues = db.query(ResolveIssue).filter(ResolveIssue.assessment_id == a.id).order_by(ResolveIssue.priority_score.desc()).all()
    verifs = db.query(ResolveVerificationRun).filter(ResolveVerificationRun.assessment_id == a.id).order_by(ResolveVerificationRun.verified_at.desc()).all()
    return {
        "assessment": _serialize_assessment(a),
        "report": a.report_json or {},
        "baseline": a.baseline_json or {},
        "issues": [_serialize_issue(i) for i in issues],
        "verifications": [_serialize_verification(v) for v in verifs],
    }


@router.patch("/issues/{issue_id}/status")
def update_issue_status(
    issue_id: int,
    payload: IssueStatusRequest,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    iss = db.query(ResolveIssue).filter(ResolveIssue.id == issue_id).first()
    if not iss:
        raise HTTPException(status_code=404, detail="Issue not found.")
    iss.status = payload.status
    iss.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(iss)
    log_audit_event(db, "RESOLVE_ISSUE_STATUS", user=user, resource_type="resolve_issue", resource_id=iss.id, details={"status": payload.status})
    return _serialize_issue(iss)


@router.post("/assessments/{assessment_id}/verify")
async def verify_assessment(
    assessment_id: int,
    db: Session = Depends(get_db),
    user=Depends(get_current_user),
):
    """Re-run equivalent passive live checks, compare against baseline, and update verified statuses."""
    a = db.query(ResolveAssessment).filter(ResolveAssessment.id == assessment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    issues = db.query(ResolveIssue).filter(ResolveIssue.assessment_id == a.id).all()

    try:
        fresh = await run_resolve_assessment(
            a.url, anomaly_bundle=runtime.anomaly_bundle, predictor_bundle=runtime.predictor_bundle
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Verification failed: {exc}") from exc

    deltas, outcomes = compare_baseline_and_verify(a.baseline_json or {}, fresh, [i.issue_key for i in issues])
    passed_n = sum(1 for v in outcomes.values() if v == "verification_passed")
    partial_n = sum(1 for v in outcomes.values() if v == "partially_resolved")
    failed_n = sum(1 for v in outcomes.values() if v == "verification_failed")

    now = datetime.now(timezone.utc)
    for i in issues:
        outcome = outcomes.get(i.issue_key, "verification_failed")
        i.status = outcome
        i.verification_result_json = {"verified_at": now.isoformat(), "outcome": outcome}
        i.updated_at = now

    verif = ResolveVerificationRun(
        assessment_id=a.id,
        baseline_metrics_json=a.baseline_json or {},
        new_metrics_json=fresh["baseline"],
        deltas_json=deltas,
        summary_json={"passed": passed_n, "partial": partial_n, "failed": failed_n, "total": len(issues)},
        conditions_note="Equivalent passive HTTP/DNS/TLS/HTML probe from CASCADEIQ server.",
        verified_at=now,
    )
    db.add(verif)
    db.commit()
    db.refresh(verif)
    log_audit_event(db, "RESOLVE_VERIFY", user=user, resource_type="resolve_assessment", resource_id=a.id, details=verif.summary_json)

    return {
        "verification": _serialize_verification(verif),
        "issues": [_serialize_issue(i) for i in issues],
        "fresh_report": fresh["report"],
    }


@router.get("/assessments/{assessment_id}/report")
def export_report(
    assessment_id: int,
    format: str = Query("md", pattern="^(md|json|html)$"),
    db: Session = Depends(get_db),
    _user=Depends(get_current_user),
):
    a = db.query(ResolveAssessment).filter(ResolveAssessment.id == assessment_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    issues = [_serialize_issue(i) for i in db.query(ResolveIssue).filter(ResolveIssue.assessment_id == a.id).order_by(ResolveIssue.priority_score.desc()).all()]
    verifs = [_serialize_verification(v) for v in db.query(ResolveVerificationRun).filter(ResolveVerificationRun.assessment_id == a.id).order_by(ResolveVerificationRun.verified_at.desc()).all()]

    if format == "json":
        return JSONResponse(
            content={"assessment": _serialize_assessment(a), "report": a.report_json, "issues": issues, "verifications": verifs},
            headers={"Content-Disposition": f'attachment; filename="cascadeiq_resolve_{a.host}.json"'},
        )
    if format == "html":
        rep = a.report_json or {}
        sc = rep.get("scores") or {}
        rows_html = "".join(
            f"<tr><td><strong>{i['severity'].upper()}</strong></td><td>{i['title']}</td><td>{i['category']}</td><td>{i['status']}</td><td>{i['priority_score']}</td></tr>"
            for i in issues
        )
        html = f"""<!doctype html><html><head><meta charset='utf-8'><title>CASCADEIQ RESOLVE Report — {a.host}</title>
<style>body{{font-family:Inter,system-ui,sans-serif;color:#15243A;background:#F6F8FB;margin:0;padding:40px}}
.doc{{max-width:920px;margin:auto;background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:40px}}
h1{{color:#102746;margin:0 0 8px}}h2{{color:#102746;border-bottom:1px solid #E2E8F0;padding-bottom:8px;margin-top:28px}}
.grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:18px 0}}
.kpi{{border:1px solid #E2E8F0;border-radius:8px;padding:14px;background:#F6F8FB}}
.kpi span{{font-size:11px;color:#66758A;display:block}}.kpi strong{{font-size:22px;color:#102746}}
table{{width:100%;border-collapse:collapse;font-size:13px}}th,td{{text-align:left;padding:10px;border-bottom:1px solid #E2E8F0}}
th{{background:#EAF2FC;color:#102746}}.note{{background:#EAF2FC;border-left:4px solid #1759B6;padding:12px 16px;font-size:13px;border-radius:4px}}
@media print{{body{{background:#fff;padding:0}}.doc{{border:none}}button{{display:none}}}}</style></head>
<body><div class='doc'><div style='display:flex;justify-content:space-between;align-items:center'>
<div><h1>CASCADEIQ AI — Website Intelligence Report</h1><div style='color:#66758A;font-size:13px'>Target: {a.final_url} · Generated via CASCADEIQ RESOLVE™</div></div>
<button onclick='window.print()' style='background:#1759B6;color:#fff;border:none;padding:10px 16px;border-radius:6px;cursor:pointer;font-weight:600'>Print / Save PDF</button></div>
<div class='grid'><div class='kpi'><span>Health Score</span><strong>{a.health_score}/100</strong></div>
<div class='kpi'><span>Security (Headers)</span><strong>{sc.get('security',0)}/100</strong></div>
<div class='kpi'><span>Performance (HTTP)</span><strong>{sc.get('performance',0)}/100</strong></div>
<div class='kpi'><span>SEO / UX</span><strong>{sc.get('seo',0)} / {sc.get('ux_accessibility',0)}</strong></div></div>
<div class='note'><strong>Scope &amp; Limitations:</strong> {rep.get('disclaimer','')}</div>
<h2>Prioritized Issues ({len(issues)})</h2>
<table><thead><tr><th>Severity</th><th>Issue</th><th>Category</th><th>Status</th><th>Priority</th></tr></thead><tbody>{rows_html}</tbody></table>
<h2>Strengths &amp; Weaknesses</h2><ul>{''.join(f'<li><strong>Strength:</strong> {s}</li>' for s in (rep.get('swot') or {}).get('strengths',[]))}{''.join(f'<li><strong>Weakness:</strong> {w}</li>' for w in (rep.get('swot') or {}).get('weaknesses',[]))}</ul>
<h2>Untested / Inaccessible Controls</h2><ul>{''.join(f'<li><strong>{u["control"]}:</strong> {u["reason"]}</li>' for u in rep.get('untested_controls',[]))}</ul>
</div></body></html>"""
        return HTMLResponse(content=html)
    md = render_markdown_report(a.report_json or {}, issues, verifs)
    return PlainTextResponse(
        content=md,
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="cascadeiq_resolve_{a.host}.md"'},
    )
