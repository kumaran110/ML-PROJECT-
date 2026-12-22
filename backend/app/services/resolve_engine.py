"""CASCADEIQ RESOLVE — Intelligent Website Analysis, Optimization, Security & Remediation Engine.

Tagline: Analyze. Understand. Improve. Verify.

Strict honesty guarantees:
  - Uses passive, non-destructive HTTP/DNS/TLS/HTML inspection by default.
  - Never claims a website is 100% secure or guarantees SEO/traffic/improvement percentages.
  - Explicitly separates externally observable findings, suspected weaknesses,
    untested controls (requiring source-code repo, RUM, or owner authorization),
    and core web vitals not measurable from pure HTTP inspection.
  - Never modifies an external website merely because a URL was entered.
"""
from __future__ import annotations

import asyncio
import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from backend.app.services.sentinel_engine import (
    _SecurityHtmlParser,
    _audit_cookies,
    _audit_cors,
)
from backend.app.services.web_analyzer import (
    MAX_HTML_BYTES,
    USER_AGENT,
    analyze_website_url,
    normalize_and_validate_url,
)

# Validated issue lifecycle states
ISSUE_STATUSES = (
    "recommended",
    "awaiting_implementation",
    "implemented",
    "verification_passed",
    "verification_failed",
    "partially_resolved",
)


def _detect_technologies(headers: httpx.Headers, html: str) -> list[dict[str, str]]:
    """Identify publicly observable technology indicators from headers & HTML only."""
    found: list[dict[str, str]] = []
    seen: set[str] = set()
    lower_hdr = {k.lower(): v for k, v in headers.items()}

    def add(name: str, category: str, evidence: str) -> None:
        if name not in seen:
            seen.add(name)
            found.append({"name": name, "category": category, "evidence": evidence, "confidence": "observable_indicator"})

    srv = lower_hdr.get("server", "")
    if srv:
        add(srv.split("/")[0].strip() or srv, "Web Server / Edge", f"Header Server: {srv[:60]}")
    pb = lower_hdr.get("x-powered-by", "")
    if pb:
        add(pb, "Backend Runtime", f"Header X-Powered-By: {pb[:60]}")
    if "cf-ray" in lower_hdr or "cloudflare" in srv.lower():
        add("Cloudflare", "CDN / WAF", "Header cf-ray / Server")
    if "x-vercel-id" in lower_hdr:
        add("Vercel", "Hosting / Edge", "Header x-vercel-id")
    if "x-amz-cf-id" in lower_hdr:
        add("AWS CloudFront", "CDN", "Header x-amz-cf-id")
    if "x-github-request-id" in lower_hdr:
        add("GitHub Pages", "Hosting", "Header x-github-request-id")

    h_low = html[:80_000].lower()
    if "__next_data__" in h_low or "/_next/static" in h_low:
        add("Next.js", "Frontend Framework", "HTML /_next/static or __NEXT_DATA__")
    if "data-reactroot" in h_low or "react-dom" in h_low:
        add("React", "Frontend Library", "DOM marker / script bundle")
    if "wp-content/" in h_low or "wp-includes/" in h_low:
        add("WordPress", "CMS", "Asset path /wp-content/")
    if "fonts.googleapis.com" in h_low:
        add("Google Fonts", "Typography CDN", "Stylesheet origin")
    if "googletagmanager.com" in h_low or "google-analytics.com" in h_low:
        add("Google Analytics / GTM", "Analytics", "Script origin")
    gen = re.search(r'<meta[^>]+name=["\']generator["\'][^>]+content=["\']([^"\']{1,60})["\']', html[:40_000], re.I)
    if gen:
        add(gen.group(1), "Generator / CMS", "HTML meta generator")
    return found


def _compute_priority_score(severity: str, perf_or_sec_impact: float, effort: str, confidence: str) -> tuple[float, str]:
    sev_w = {"critical": 92, "high": 74, "medium": 50, "low": 28}.get(severity, 40)
    eff_bonus = {"Low": 10, "Zero-code": 12, "Medium": 0, "High": -10}.get(effort, 0)
    conf_w = {"high": 6, "medium": 2, "low": -4}.get(confidence, 0)
    score = round(max(10.0, min(99.0, sev_w * 0.72 + perf_or_sec_impact * 0.22 + eff_bonus + conf_w)), 1)
    if severity == "critical" or score >= 82:
        bucket = "critical"
    elif severity == "high" or score >= 62:
        bucket = "high"
    elif severity == "medium" or score >= 40:
        bucket = "medium"
    else:
        bucket = "long_term"
    return score, bucket


def _make_issue(
    issue_key: str,
    category: str,
    severity: str,
    title: str,
    location: str,
    evidence: str,
    why_it_happens: str,
    impact: str,
    recommended_fix: str,
    solution_a: dict[str, Any],
    solution_b: dict[str, Any],
    recommended_option: str,
    difficulty: str,
    effort: str,
    expected_improvement: str,
    confidence: str,
    assumptions: str,
    verification_steps: str,
    rollback_instructions: str,
    code_example: str = "",
    owasp_ref: str = "",
    finding_state: str = "confirmed",
    observation_scope: str = "external_observable",
    impact_weight: float = 65.0,
) -> dict[str, Any]:
    p_score, bucket = _compute_priority_score(severity, impact_weight, effort, confidence)
    return {
        "issue_key": issue_key,
        "category": category,
        "finding_state": finding_state,
        "observation_scope": observation_scope,
        "severity": severity,
        "priority_bucket": bucket,
        "priority_score": p_score,
        "title": title,
        "location": location,
        "owasp_ref": owasp_ref,
        "status": "recommended",
        "details": {
            "A_problem": title,
            "B_evidence": evidence,
            "C_location": location,
            "D_why_it_happens": why_it_happens,
            "E_impact": impact,
            "F_recommended_fix": recommended_fix,
            "G_solution_comparison": {
                "solution_a": solution_a,
                "solution_b": solution_b,
                "recommended": recommended_option,
            },
            "H_difficulty": difficulty,
            "I_effort": effort,
            "J_expected_improvement": expected_improvement,
            "K_confidence": confidence,
            "L_assumptions": assumptions,
            "M_verification_steps": verification_steps,
            "N_rollback_instructions": rollback_instructions,
            "code_example": code_example,
            "implementation_modes": {
                "guided": "Follow the step-by-step instructions and apply the configuration/code snippet manually.",
                "assisted": "Connect an authorized source repository to generate a reviewable patch/PR (explicit approval required).",
                "automated": "Gated behind verified ownership, backups, automated tests, staging rollout, and rollback approval.",
            },
        },
    }


def _build_issues(
    base: dict[str, Any],
    cookies: list[dict[str, Any]],
    cors: dict[str, Any],
    mixed_content: list[dict[str, str]],
    missing_sri: list[str],
    insecure_forms: list[str],
    inline_handlers: int,
    h1_count: int,
    lang: str,
) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    final_url = base["final_url"]
    status_code = int(base["http_status"] or 0)
    lat = float(base["latency_ms"] or 0.0)
    p95 = float(base.get("p95_latency_ms") or lat)
    payload_kb = float(base.get("payload_kb") or 0.0)
    sec = base.get("security") or {}
    tls = base.get("tls") or {}
    seo = base.get("seo") or {}
    missing_keys = {c["key"] for c in (sec.get("checks") or []) if not c["passed"]}

    # --- Availability ---
    if status_code >= 500:
        issues.append(_make_issue(
            issue_key="avail-5xx",
            category="availability",
            severity="critical",
            title=f"Origin returning server error HTTP {status_code}",
            location=final_url,
            evidence=f"Live GET request received HTTP {status_code} ({lat:.0f}ms).",
            why_it_happens="Unhandled application exception, overloaded database/worker pool, or upstream dependency failure.",
            impact="Users cannot access the website; direct outage and lost trust.",
            recommended_fix="Inspect server error logs, verify backend dependencies, and roll back the latest deploy if correlated.",
            solution_a={"name": "Rollback & Patch", "description": "Roll back the failing release and fix the exception locally.", "benefit": "Restores availability quickly.", "complexity": "Low", "cost": "Free", "limitations": "Delays new feature release."},
            solution_b={"name": "Redundancy & Health Checks", "description": "Add multi-replica pods with readiness probes and circuit breakers.", "benefit": "Prevents single-instance crashes from taking down traffic.", "complexity": "Medium", "cost": "Infra compute", "limitations": "Requires orchestration setup."},
            recommended_option="Solution A immediately, then Solution B for resilience.",
            difficulty="Medium",
            effort="Low",
            expected_improvement="Restoring HTTP 200 eliminates active outage responses (cannot predict exact duration).",
            confidence="high",
            assumptions="Issue originates on the public origin rather than transient upstream routing.",
            verification_steps="Re-run verification scan and confirm HTTP status returns 200-399.",
            rollback_instructions="If rollback introduces schema mismatch, re-apply previous compatible migration snapshot.",
            code_example="kubectl logs -l app=web --tail=120\nkubectl rollout undo deployment/web",
            owasp_ref="ASVS 5.0 / Availability",
            impact_weight=98,
        ))
    elif status_code >= 400:
        issues.append(_make_issue(
            issue_key="avail-4xx",
            category="availability",
            severity="high",
            title=f"Origin returned client error HTTP {status_code}",
            location=final_url,
            evidence=f"Live GET request received HTTP {status_code}.",
            why_it_happens="Missing route, authentication gate, or bot/WAF rule rejecting automated requests.",
            impact="Visitors or crawlers may be blocked from landing cleanly on the site.",
            recommended_fix="Review routing table, WAF/rate-limit rules, and verify public accessibility.",
            solution_a={"name": "Fix Route / Redirect", "description": "Ensure root URL maps to a valid 200 OK handler.", "benefit": "Direct resolution for users & SEO.", "complexity": "Low", "cost": "Free", "limitations": "None if route was misconfigured."},
            solution_b={"name": "Allowlist Health Probes", "description": "Keep auth wall for private apps but allow lightweight health endpoints.", "benefit": "Preserves security while enabling uptime monitoring.", "complexity": "Low", "cost": "Free", "limitations": "Root HTML remains private."},
            recommended_option="Solution A for public sites; Solution B for authenticated apps.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Target HTTP 200/301 response on entry endpoint.",
            confidence="high",
            assumptions="URL is intended to be publicly reachable.",
            verification_steps="Re-run Verify and confirm HTTP status is 2xx/3xx.",
            rollback_instructions="Revert WAF/route change in reverse proxy or app config.",
            impact_weight=80,
        ))

    # --- Performance ---
    if lat >= 800:
        issues.append(_make_issue(
            issue_key="perf-ttfb",
            category="performance",
            severity="high" if lat >= 1600 else "medium",
            title=f"Elevated server response latency ({lat:.0f}ms avg / {p95:.0f}ms p95)",
            location=final_url,
            evidence=f"Observed over live HTTP burst: avg {lat:.0f}ms, p95 {p95:.0f}ms, jitter ±{base.get('jitter_ms', 0):.0f}ms.",
            why_it_happens="Origin cold starts, uncached dynamic rendering, slow database queries, or geographic distance to server.",
            impact="Higher wait time before rendering starts; increased abandonment under peak load.",
            recommended_fix="Enable edge/CDN caching for cacheable HTML/assets and profile slow backend queries.",
            solution_a={"name": "CDN Edge Caching + Cache-Control", "description": "Cache public responses with stale-while-revalidate headers.", "benefit": "Reduces repeated origin TTFB substantially.", "complexity": "Low", "cost": "Free–Low (CDN free tiers exist)", "limitations": "Not suitable for personalized responses without keying."},
            solution_b={"name": "Origin Query & Compute Tuning", "description": "Add DB indexes, connection pooling, and response memoization.", "benefit": "Improves latency even on cache misses and dynamic APIs.", "complexity": "Medium", "cost": "Engineering time", "limitations": "Requires backend source/DB access."},
            recommended_option="Solution A first for fast public wins, paired with Solution B for dynamic paths.",
            difficulty="Medium",
            effort="Medium",
            expected_improvement="Potential TTFB reduction depends on cache-hit ratio and origin location (not guaranteed; measure after applying).",
            confidence="medium",
            assumptions="Measurements reflect public internet RTT from this host, not global RUM users.",
            verification_steps="Re-run Verify from the same host and compare avg/p95 latency delta.",
            rollback_instructions="Remove Cache-Control override or purge CDN cache if stale content appears.",
            code_example="add_header Cache-Control \"public, s-maxage=300, stale-while-revalidate=60\";",
            impact_weight=76,
        ))

    if not sec.get("content_encoding") and payload_kb >= 20:
        issues.append(_make_issue(
            issue_key="perf-compression",
            category="performance",
            severity="medium",
            title="HTML response lacks gzip or brotli compression",
            location=final_url,
            evidence=f"Response transferred {payload_kb:.1f} KB with no Content-Encoding header.",
            why_it_happens="Compression middleware is disabled on the reverse proxy or CDN.",
            impact="Unnecessary transfer bytes slow loading on mobile and high-latency connections.",
            recommended_fix="Enable Brotli (`br`) with Gzip fallback for text/HTML/CSS/JS/JSON responses.",
            solution_a={"name": "Enable at Nginx / CDN Edge", "description": "Turn on gzip/brotli at the proxy layer with zero app code changes.", "benefit": "Covers all static and dynamic text responses.", "complexity": "Low", "cost": "Free", "limitations": "Slight CPU overhead (negligible for typical payloads)."},
            solution_b={"name": "App-level Compression Middleware", "description": "Enable GZipMiddleware (FastAPI) or compression (Express).", "benefit": "Works even without a reverse proxy.", "complexity": "Low", "cost": "Free", "limitations": "Uses application worker CPU instead of edge."},
            recommended_option="Solution A (edge/proxy) when available.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Text payloads typically shrink when compressed; actual ratio depends on content entropy.",
            confidence="high",
            assumptions="Response body is compressible text/HTML/JSON.",
            verification_steps="Re-run Verify and check for Content-Encoding: gzip or br and lower payload KB.",
            rollback_instructions="Set `gzip off;` and reload proxy.",
            code_example="gzip on;\ngzip_types text/plain text/css application/json application/javascript text/xml;\ngzip_min_length 1024;",
            impact_weight=55,
        ))

    if len(base.get("redirect_chain") or []) >= 2:
        hops = len(base["redirect_chain"])
        issues.append(_make_issue(
            issue_key="perf-redirects",
            category="performance",
            severity="low",
            title=f"Multi-hop redirect chain ({hops} redirects)",
            location=final_url,
            evidence="Hops: " + " -> ".join(f"{h['status_code']} {h['url']}" for h in base["redirect_chain"]),
            why_it_happens="Separate HTTP→HTTPS and apex→www redirects chained sequentially.",
            impact="Adds extra network round-trips before initial HTML arrives.",
            recommended_fix="Collapse redirects into a single direct 301 to the final canonical URL.",
            solution_a={"name": "Direct Single-Hop 301 Rule", "description": "Redirect directly from HTTP/alias to canonical HTTPS host.", "benefit": "Removes intermediate round-trips.", "complexity": "Low", "cost": "Free", "limitations": "Verify DNS records cover all host aliases."},
            solution_b={"name": "Update Internal Links & Bookmarks", "description": "Point callers directly to final canonical HTTPS URL.", "benefit": "Zero redirects for direct links.", "complexity": "Low", "cost": "Free", "limitations": "External links may still hit old URL."},
            recommended_option="Solution A plus updating internal canonical links.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Eliminates redundant redirect round-trips (measure before/after latency).",
            confidence="high",
            assumptions="Redirect hops are permanent canonicalization steps.",
            verification_steps="Re-run Verify and confirm redirect chain length drops to 0 or 1.",
            rollback_instructions="Restore previous redirect server block.",
            code_example="return 301 https://www.yourdomain.com$request_uri;",
            impact_weight=38,
        ))

    # --- Security (OWASP Top 10 / WSTG / ASVS 5.0 passive aligned) ---
    if not final_url.startswith("https://") or not tls.get("valid"):
        issues.append(_make_issue(
            issue_key="sec-tls",
            category="security",
            severity="critical",
            title="HTTPS / TLS certificate missing or invalid",
            location=final_url,
            evidence=str(tls.get("error") or "Response was not served over valid HTTPS."),
            why_it_happens="Missing TLS certificate, expired cert, or incomplete intermediate chain.",
            impact="Exposes user traffic to interception and triggers browser blocking warnings.",
            recommended_fix="Provision a valid TLS certificate and enforce HTTPS redirection.",
            solution_a={"name": "Let's Encrypt / Certbot Auto-TLS", "description": "Issue and automatically renew free TLS certificates.", "benefit": "Industry-standard encryption with zero license cost.", "complexity": "Low", "cost": "Free", "limitations": "Requires port 80/DNS validation."},
            solution_b={"name": "Managed Edge TLS (Cloudflare/ALB)", "description": "Terminate valid HTTPS at the CDN/load balancer edge.", "benefit": "Zero server-side renewal maintenance.", "complexity": "Low", "cost": "Free–Low", "limitations": "Still configure origin TLS (Full Strict) to encrypt backend hop."},
            recommended_option="Solution B if already using a CDN/cloud LB; otherwise Solution A.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Eliminates browser security warnings and enables encrypted transport.",
            confidence="high",
            assumptions="Domain DNS points to a host you control.",
            verification_steps="Re-run Verify and confirm TLS valid=true and HTTPS enforced.",
            rollback_instructions="Restore previous TLS cert bundle from backup.",
            code_example="certbot --nginx -d yourdomain.com --redirect",
            owasp_ref="OWASP A02: Cryptographic Failures / ASVS V9",
            impact_weight=96,
        ))

    if "content-security-policy" in missing_keys:
        issues.append(_make_issue(
            issue_key="sec-csp",
            category="security",
            severity="high",
            title="Missing Content-Security-Policy (CSP) header",
            location=final_url,
            evidence="HTTP response headers do not contain Content-Security-Policy.",
            why_it_happens="No explicit script/resource allowlist policy configured on server or CDN.",
            impact="Increases blast radius of Cross-Site Scripting (XSS) by allowing untrusted scripts to run.",
            recommended_fix="Deploy a strict CSP starting in Report-Only mode, then switch to enforce.",
            solution_a={"name": "Reverse Proxy / CDN Header", "description": "Set CSP in Nginx or Cloudflare Transform Rules.", "benefit": "Consistent enforcement across all routes without app redeploys.", "complexity": "Low", "cost": "Free", "limitations": "Inline scripts need nonces or refactoring."},
            solution_b={"name": "App Middleware with Nonces", "description": "Generate per-request CSP nonces inside backend middleware.", "benefit": "Strongest XSS defense without 'unsafe-inline'.", "complexity": "Medium", "cost": "Engineering time", "limitations": "Requires template/bundler integration."},
            recommended_option="Solution A (Report-Only first) to avoid breaking existing UI.",
            difficulty="Medium",
            effort="Low",
            expected_improvement="Raises security header grade and substantially hardens browser XSS resistance.",
            confidence="high",
            assumptions="External script origins are audited before moving from Report-Only to enforce.",
            verification_steps="Re-run Verify and confirm Content-Security-Policy is present in response headers.",
            rollback_instructions="Switch header back to Content-Security-Policy-Report-Only if legitimate assets are blocked.",
            code_example="add_header Content-Security-Policy \"default-src 'self'; img-src 'self' data: https:; script-src 'self';\" always;",
            owasp_ref="OWASP A05: Security Misconfiguration / ASVS V14.4",
            impact_weight=78,
        ))

    if "strict-transport-security" in missing_keys:
        issues.append(_make_issue(
            issue_key="sec-hsts",
            category="security",
            severity="high",
            title="Missing Strict-Transport-Security (HSTS) header",
            location=final_url,
            evidence="Response lacks Strict-Transport-Security header.",
            why_it_happens="HSTS directive is not enabled at the edge proxy or application layer.",
            impact="First-visit HTTP requests may be vulnerable to downgrade/SSL-strip attacks on untrusted networks.",
            recommended_fix="Enable HSTS with an incremental max-age (start short, then 31536000s).",
            solution_a={"name": "Nginx HSTS Header", "description": "Add HSTS response header in HTTPS server block.", "benefit": "Simple one-line hardening.", "complexity": "Low", "cost": "Free", "limitations": "Ensure all subdomains support HTTPS before includeSubDomains."},
            solution_b={"name": "CDN Edge Toggle", "description": "Enable HSTS directly in Cloudflare/cloud dashboard.", "benefit": "Zero server config edits.", "complexity": "Zero-code", "cost": "Free", "limitations": "Applies only to traffic routed through the CDN."},
            recommended_option="Solution B if using Cloudflare/CDN, otherwise Solution A.",
            difficulty="Low",
            effort="Zero-code",
            expected_improvement="Enforces HTTPS-only navigation in supporting browsers.",
            confidence="high",
            assumptions="HTTPS works reliably across your domain.",
            verification_steps="Re-run Verify and confirm Strict-Transport-Security header appears.",
            rollback_instructions="Set max-age=0 to clear browser policy if reverting.",
            code_example="add_header Strict-Transport-Security \"max-age=31536000; includeSubDomains\" always;",
            owasp_ref="OWASP A05 / ASVS V9.2",
            impact_weight=72,
        ))

    other_missing = [c for c in (sec.get("checks") or []) if not c["passed"] and c["key"] not in ("content-security-policy", "strict-transport-security")]
    if other_missing:
        issues.append(_make_issue(
            issue_key="sec-headers-other",
            category="security",
            severity="medium",
            title=f"{len(other_missing)} recommended security hardening header(s) missing",
            location=final_url,
            evidence="Missing: " + ", ".join(c["header"] for c in other_missing),
            why_it_happens="Default web server configuration omits modern clickjacking, MIME-sniffing, and isolation headers.",
            impact="Leaves secondary browser-side risks such as clickjacking or referrer leakage.",
            recommended_fix="Add the missing response headers in one combined reverse proxy or middleware block.",
            solution_a={"name": "Combined Reverse Proxy Block", "description": "Add all missing headers in Nginx/Caddy.", "benefit": "Single source of truth for all routes.", "complexity": "Low", "cost": "Free", "limitations": "Requires proxy reload."},
            solution_b={"name": "Helmet / Framework Middleware", "description": "Use Helmet.js or FastAPI security headers middleware.", "benefit": "Version-controlled alongside app code.", "complexity": "Low", "cost": "Free", "limitations": "Covers only responses served by that app."},
            recommended_option="Solution A for unified edge enforcement.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Improves security header audit score cleanly.",
            confidence="high",
            assumptions="None of your partner integrations require framing this site.",
            verification_steps="Re-run Verify and confirm all target headers show PRESENT.",
            rollback_instructions="Remove or comment out the added headers block and reload.",
            code_example="\n".join(c["fix_snippet"] for c in other_missing),
            owasp_ref="OWASP A05 / ASVS V14.4",
            impact_weight=54,
        ))

    bad_cookies = [c for c in cookies if not c["passed"]]
    if bad_cookies:
        issues.append(_make_issue(
            issue_key="sec-cookies",
            category="security",
            severity="high",
            title=f"{len(bad_cookies)} cookie(s) missing Secure / HttpOnly / SameSite flags",
            location=final_url,
            evidence="; ".join(f"{c['name']} ({', '.join(c['issues'])})" for c in bad_cookies[:4]),
            why_it_happens="Application sets cookies using framework defaults without explicit security flags.",
            impact="Higher risk of cookie theft via XSS/HTTP interception or CSRF abuse.",
            recommended_fix="Apply Secure, HttpOnly (for non-JS cookies), and SameSite=Lax/Strict.",
            solution_a={"name": "Fix in App Cookie Builder", "description": "Set explicit flags wherever Set-Cookie is emitted.", "benefit": "Clear per-cookie control.", "complexity": "Low", "cost": "Free", "limitations": "Requires code access."},
            solution_b={"name": "Nginx proxy_cookie_flags", "description": "Enforce missing flags uniformly at the proxy.", "benefit": "Fast protection even for legacy apps.", "complexity": "Low", "cost": "Free", "limitations": "Test JS-readable cookies if HttpOnly is forced."},
            recommended_option="Solution A for long-term hygiene.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Eliminates insecure Set-Cookie attribute findings.",
            confidence="high",
            assumptions="Cross-site SSO flows are verified before setting SameSite=Strict.",
            verification_steps="Re-run Verify and inspect cookie flags in Security tab.",
            rollback_instructions="Revert cookie attribute change if a legitimate flow breaks.",
            code_example="response.set_cookie('session', token, httponly=True, secure=True, samesite='lax')",
            owasp_ref="OWASP A01 / ASVS V3.4",
            impact_weight=78,
        ))

    if cors.get("wildcard_with_credentials"):
        issues.append(_make_issue(
            issue_key="sec-cors-critical",
            category="security",
            severity="critical",
            title="Wildcard CORS origin combined with credentials",
            location=final_url,
            evidence="Access-Control-Allow-Origin: * with Allow-Credentials: true.",
            why_it_happens="Misconfigured CORS middleware granting unrestricted cross-origin access.",
            impact="Could expose sensitive authenticated API responses to untrusted websites.",
            recommended_fix="Replace wildcard '*' with an explicit trusted origin allowlist.",
            solution_a={"name": "Explicit Origin Allowlist", "description": "Enumerate only trusted frontend origins.", "benefit": "Eliminates wildcard exposure completely.", "complexity": "Low", "cost": "Free", "limitations": "Update list when adding new domains."},
            solution_b={"name": "Disable Credentials", "description": "If route is strictly public, set Allow-Credentials to false.", "benefit": "Safe for public read-only APIs.", "complexity": "Low", "cost": "Free", "limitations": "Cannot send cookies across origins."},
            recommended_option="Solution A for authenticated applications.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Closes critical cross-origin exposure indicator.",
            confidence="high",
            assumptions="CORS policy should only trust your own frontend origins.",
            verification_steps="Re-run Verify and confirm wildcard+credentials is no longer present.",
            rollback_instructions="Restore previous origin list if a valid partner origin is blocked.",
            code_example="allow_origins=['https://app.yourdomain.com']\nallow_credentials=True",
            owasp_ref="OWASP A01: Broken Access Control",
            impact_weight=92,
        ))

    if mixed_content or insecure_forms:
        issues.append(_make_issue(
            issue_key="sec-mixed-content",
            category="security",
            severity="high",
            title="Insecure http:// subresources or form actions on HTTPS page",
            location=final_url,
            evidence=f"Mixed-content items: {len(mixed_content)}; insecure HTTP forms: {len(insecure_forms)}.",
            why_it_happens="Hardcoded http:// links in HTML templates or CMS content.",
            impact="Exposes submitted data or scripts to interception and causes browser blocking.",
            recommended_fix="Upgrade all subresource URLs and form actions to https://.",
            solution_a={"name": "Update URLs in Source / CMS", "description": "Replace hardcoded http:// references with https://.", "benefit": "Permanent clean fix.", "complexity": "Low", "cost": "Free", "limitations": "Verify target hosts support HTTPS."},
            solution_b={"name": "CSP upgrade-insecure-requests", "description": "Instruct browsers to auto-upgrade HTTP asset fetches.", "benefit": "Immediate browser-level mitigation.", "complexity": "Low", "cost": "Free", "limitations": "Does not fix non-HTTPS backends."},
            recommended_option="Solution A paired with Solution B as a safety net.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Zero mixed-content warnings on HTTPS loads.",
            confidence="high",
            assumptions="External endpoints serve valid HTTPS.",
            verification_steps="Re-run Verify and confirm mixed_content and insecure_forms counts are 0.",
            rollback_instructions="Revert specific broken asset URL if remote lacks HTTPS.",
            owasp_ref="OWASP A02 / ASVS V9",
            impact_weight=75,
        ))

    if missing_sri:
        issues.append(_make_issue(
            issue_key="sec-sri",
            category="security",
            severity="medium",
            title=f"{len(missing_sri)} external script(s) missing Subresource Integrity (SRI)",
            location=missing_sri[0],
            evidence=f"External scripts lacking integrity='sha384-...' attribute: {len(missing_sri)}.",
            why_it_happens="Third-party CDN scripts embedded without cryptographic hashes.",
            impact="If the external CDN is compromised, tampered JavaScript runs directly in user browsers.",
            recommended_fix="Add SRI integrity hashes or self-host critical static scripts.",
            solution_a={"name": "Pin SHA-384 Integrity Hash", "description": "Add integrity and crossorigin='anonymous' attributes.", "benefit": "Browser blocks tampered files.", "complexity": "Low", "cost": "Free", "limitations": "Must update hash if CDN mutates unversioned URLs."},
            solution_b={"name": "Self-Host via Bundler", "description": "Bundle third-party packages locally during build.", "benefit": "Removes runtime external CDN dependency.", "complexity": "Medium", "cost": "Free", "limitations": "Slightly increases own CDN bandwidth."},
            recommended_option="Solution B for critical scripts; Solution A for pinned versioned CDN libs.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Reduces third-party supply-chain script risk.",
            confidence="high",
            assumptions="CDN file URL is immutable/versioned for SRI.",
            verification_steps="Re-run Verify and confirm missing SRI count drops.",
            rollback_instructions="Remove integrity attribute if dynamic CDN URL fails hash check.",
            code_example="<script src=\"https://cdn.example.com/lib-1.2.3.min.js\" integrity=\"sha384-...\" crossorigin=\"anonymous\"></script>",
            owasp_ref="OWASP A08: Integrity Failures",
            impact_weight=52,
        ))

    # --- UI/UX & Accessibility ---
    if not seo.get("viewport") or not lang or seo.get("imgs_missing_alt", 0) > 0 or h1_count == 0:
        missing_ux = []
        if not seo.get("viewport"):
            missing_ux.append("missing mobile viewport meta tag")
        if not lang:
            missing_ux.append("missing <html lang='...'> attribute")
        if seo.get("imgs_missing_alt", 0) > 0:
            missing_ux.append(f"{seo['imgs_missing_alt']} image(s) missing alt text")
        if h1_count == 0:
            missing_ux.append("no <h1> main heading")
        issues.append(_make_issue(
            issue_key="ux-a11y",
            category="ui_ux",
            severity="medium" if not seo.get("viewport") else "low",
            title="Accessibility & responsive HTML baseline gaps",
            location=final_url,
            evidence="Detected: " + "; ".join(missing_ux),
            why_it_happens="Semantic HTML and accessibility attributes omitted during page authoring.",
            impact="Degrades mobile scaling, screen-reader usability, and heading hierarchy.",
            recommended_fix="Add viewport meta, html lang, one clear <h1>, and descriptive image alt text.",
            solution_a={"name": "Update Page Template HTML", "description": "Fix semantic tags and alt attributes directly in templates/components.", "benefit": "Clean, permanent WCAG baseline improvement.", "complexity": "Low", "cost": "Free", "limitations": "Review decorative images to use empty alt='' intentionally."},
            solution_b={"name": "Automated CI Lint Checks", "description": "Add eslint-plugin-jsx-a11y / axe checks in CI.", "benefit": "Prevents future regressions automatically.", "complexity": "Low", "cost": "Free", "limitations": "Doesn't fix existing pages automatically."},
            recommended_option="Solution A now, plus Solution B in CI to keep quality high.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Improves measurable HTML accessibility checks (does not replace full manual screen-reader audit).",
            confidence="high",
            assumptions="Color contrast and keyboard focus order still require browser rendering verification.",
            verification_steps="Re-run Verify and confirm viewport, lang, h1, and alt checks pass.",
            rollback_instructions="Revert HTML template commit.",
            code_example="<html lang=\"en\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />\n<img src=\"...\" alt=\"Clear description\" />",
            impact_weight=42,
        ))

    # --- SEO & Content ---
    seo_gaps = []
    if not seo.get("title"):
        seo_gaps.append("missing <title>")
    if not seo.get("meta_description"):
        seo_gaps.append("missing meta description")
    if not seo.get("robots_txt"):
        seo_gaps.append("no robots.txt (HTTP 200)")
    if not seo.get("sitemap_xml"):
        seo_gaps.append("no sitemap.xml (HTTP 200)")
    if seo_gaps:
        issues.append(_make_issue(
            issue_key="seo-baseline",
            category="seo",
            severity="low",
            title="SEO & crawlability metadata gaps",
            location=final_url,
            evidence="Detected: " + "; ".join(seo_gaps),
            why_it_happens="Search indexing files or metadata tags are not yet configured.",
            impact="Search engines receive incomplete indexing signals and snippet previews.",
            recommended_fix="Add concise title/description tags and publish /robots.txt + /sitemap.xml.",
            solution_a={"name": "Static Metadata & Files", "description": "Add tags in index.html and commit robots.txt + sitemap.xml to public/.", "benefit": "Zero runtime complexity.", "complexity": "Low", "cost": "Free", "limitations": "Manual updates if many new routes are added."},
            solution_b={"name": "Framework-Generated Sitemap", "description": "Auto-generate sitemap & meta tags dynamically on build/request.", "benefit": "Always stays synchronized with routes.", "complexity": "Low", "cost": "Free", "limitations": "Small build config needed."},
            recommended_option="Solution A for small sites; Solution B for large/dynamic sites.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Improves technical crawlability signals (cannot guarantee rankings or traffic increases).",
            confidence="high",
            assumptions="Public search indexing is desired for this site.",
            verification_steps="Re-run Verify and confirm title, description, robots.txt, and sitemap.xml are present.",
            rollback_instructions="Remove or update robots.txt / metadata files.",
            code_example="<meta name=\"description\" content=\"Clear 120-160 character page summary.\" />\n# /robots.txt:\nUser-agent: *\nAllow: /\nSitemap: https://yourdomain.com/sitemap.xml",
            impact_weight=32,
        ))

    if base.get("broken_count", 0) > 0:
        broken_list = [r for r in (base.get("resources") or []) if not r["ok"]]
        issues.append(_make_issue(
            issue_key="rel-broken-resources",
            category="availability",
            severity="high" if len(broken_list) >= 3 else "medium",
            title=f"{len(broken_list)} broken or unreachable page(s)/asset(s)",
            location=broken_list[0]["url"] if broken_list else final_url,
            evidence="; ".join(f"{r['status_code'] or 'ERR'} {r['url'][:60]}" for r in broken_list[:4]),
            why_it_happens="Renamed routes, deleted static files, or external third-party timeouts/blocks.",
            impact="Broken links, missing styles/scripts, and degraded user trust.",
            recommended_fix="Repair or remove dead links and verify static assets are deployed.",
            solution_a={"name": "Fix Dead URLs / Missing Assets", "description": "Update broken paths or restore missing build artifacts.", "benefit": "Directly eliminates 404/error responses.", "complexity": "Low", "cost": "Free", "limitations": "External host outages require fallback or self-hosting."},
            solution_b={"name": "Self-Host External Assets + Redirect Map", "description": "Mirror critical assets and add 301 rules for moved URLs.", "benefit": "Eliminates external breakage risk and preserves SEO links.", "complexity": "Medium", "cost": "Free", "limitations": "Small maintenance overhead."},
            recommended_option="Solution A first for internal broken links.",
            difficulty="Low",
            effort="Low",
            expected_improvement="Reduces observed resource error rate toward 0%.",
            confidence="high",
            assumptions="Failures are not temporary rate limits on our user-agent.",
            verification_steps="Re-run Verify and confirm broken resource count drops to 0.",
            rollback_instructions="Revert link/asset path changes.",
            impact_weight=68,
        ))

    issues.sort(key=lambda x: x["priority_score"], reverse=True)
    return issues


def _build_swot(base: dict[str, Any], issues: list[dict[str, Any]], tech: list[dict[str, str]]) -> dict[str, Any]:
    strengths: list[str] = []
    weaknesses: list[str] = []
    opportunities: list[str] = []
    risks: list[str] = []

    if base["final_url"].startswith("https://") and (base.get("tls") or {}).get("valid"):
        strengths.append(f"Valid HTTPS/TLS ({base['tls'].get('tls_version') or 'TLS'}) protecting user transport.")
    if int(base.get("http_status") or 0) == 200:
        strengths.append("Entry URL responded HTTP 200 OK during live probe.")
    if float(base.get("latency_ms") or 9999) < 500:
        strengths.append(f"Fast observed origin response time ({base['latency_ms']:.0f}ms).")
    if (base.get("seo") or {}).get("viewport"):
        strengths.append("Responsive viewport meta tag present for mobile scaling.")
    if (base.get("security") or {}).get("content_encoding"):
        strengths.append(f"HTTP compression enabled ({base['security']['content_encoding']}).")
    if base.get("broken_count", 0) == 0:
        strengths.append("Zero broken links/assets among probed resources.")
    if tech:
        strengths.append(f"Recognizable modern stack indicators: {', '.join(t['name'] for t in tech[:3])}.")

    for iss in issues:
        if iss["category"] in ("performance", "ui_ux", "seo", "availability"):
            weaknesses.append(f"{iss['title']} ({iss['severity']}).")
        if iss["category"] == "security" and iss["severity"] in ("critical", "high"):
            risks.append(f"{iss['title']} — {iss['owasp_ref'] or 'security exposure'}.")

    if float(base.get("latency_ms") or 0) >= 500:
        opportunities.append("Add edge CDN caching & stale-while-revalidate headers to improve load speed.")
    if not (base.get("seo") or {}).get("sitemap_xml") or not (base.get("seo") or {}).get("robots_txt"):
        opportunities.append("Add complete robots.txt & sitemap.xml to strengthen crawlability.")
    if base.get("api_endpoints_discovered"):
        opportunities.append("Monitor discovered API endpoints directly with authenticated OpenTelemetry/Prometheus metrics.")
    opportunities.append("Connect an authorized source repository for dependency CVE, unused code & automated PR fixes.")
    opportunities.append("Attach Real User Monitoring (RUM) or Lighthouse CI to measure LCP, INP, CLS, and actual feature usage.")

    if not risks:
        risks.append("External HTTP checks cannot verify auth, authorization, or server-side input validation.")
    if (base.get("external_domains") or []):
        risks.append(f"Reliance on {len(base['external_domains'])} third-party external domain(s) introduces availability/supply-chain dependency risk.")

    return {
        "strengths": strengths or ["Baseline reachability verified."],
        "weaknesses": weaknesses or ["No major observable structural weaknesses found."],
        "opportunities": opportunities,
        "risks": risks,
        "data_boundary_note": "Usage analytics, underused features, and unused source dependencies cannot be inferred from public URL inspection alone — connect analytics or source repository access for those insights.",
    }


def _untested_controls() -> list[dict[str, str]]:
    """Explicit transparency list of items NOT testable from passive public URL inspection."""
    return [
        {"control": "Core Web Vitals (LCP, INP, CLS, TBT)", "status": "untested", "reason": "Requires headless Chromium / Lighthouse / PageSpeed API or Real User Monitoring (RUM)."},
        {"control": "Authentication & Session Management", "status": "untested", "reason": "Requires authorized test account & written scope."},
        {"control": "Authorization / Broken Access Control (IDOR/RBAC)", "status": "untested", "reason": "Requires multi-role authorized security testing or source code review."},
        {"control": "Dependency Vulnerabilities (CVEs / SBOM)", "status": "untested", "reason": "Requires connected source-code repository (package.json / requirements.txt / lockfiles)."},
        {"control": "Server-Side Input Validation (SQLi/SSRF/Command Injection)", "status": "untested", "reason": "Intrusive active testing is disabled by default; requires written authorization & staging scope."},
        {"control": "Color Contrast, Keyboard Focus & Visual Layout", "status": "untested", "reason": "Requires rendered DOM/screenshot audit (Playwright/axe-core)."},
        {"control": "Actual Feature Usage & Underused Pages", "status": "untested", "reason": "Requires owner-provided analytics/telemetry; never inferred from HTML alone."},
    ]


async def run_resolve_assessment(raw_url: str, anomaly_bundle=None, predictor_bundle=None) -> dict[str, Any]:
    """Run complete CASCADEIQ RESOLVE analysis (passive, honest, reproducible)."""
    norm_url, _, _ = normalize_and_validate_url(raw_url)
    base = await analyze_website_url(norm_url, mode="full", anomaly_bundle=anomaly_bundle, predictor_bundle=predictor_bundle)

    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, verify=True, timeout=10.0) as client:
        resp = await client.get(base["final_url"])
        cookies = _audit_cookies(resp.headers)
        cors = _audit_cors(resp.headers)
        html_raw = resp.content[:MAX_HTML_BYTES].decode(resp.encoding or "utf-8", errors="replace")

    sec_parser = _SecurityHtmlParser(base["final_url"])
    try:
        sec_parser.feed(html_raw)
    except Exception:
        pass

    tech = _detect_technologies(resp.headers, html_raw)
    h1_count = int((base.get("seo") or {}).get("h1_count") or 0)
    lang = str((base.get("seo") or {}).get("lang") or "")

    issues = _build_issues(
        base=base,
        cookies=cookies,
        cors=cors,
        mixed_content=sec_parser.mixed_content,
        missing_sri=sec_parser.missing_sri,
        insecure_forms=sec_parser.insecure_forms,
        inline_handlers=sec_parser.inline_event_handlers,
        h1_count=h1_count,
        lang=lang,
    )

    swot = _build_swot(base, issues, tech)

    # Transparent, non-fabricated sub-scores derived strictly from observable checks
    sec_score = float((base.get("security") or {}).get("score_pct") or 0.0)
    if not base["final_url"].startswith("https://") or not (base.get("tls") or {}).get("valid"):
        sec_score = min(sec_score, 25.0)
    lat = float(base["latency_ms"] or 0.0)
    perf_score = round(max(10.0, min(100.0, 100.0 - (max(0.0, lat - 220.0) / 28.0) - (12.0 if not (base.get("security") or {}).get("content_encoding") and base["payload_kb"] > 20 else 0.0) - len(base.get("redirect_chain") or []) * 4.0)), 1)
    seo_obj = base.get("seo") or {}
    seo_score = round((25.0 if seo_obj.get("title") else 0.0) + (25.0 if seo_obj.get("meta_description") else 0.0) + (25.0 if seo_obj.get("robots_txt") else 0.0) + (25.0 if seo_obj.get("sitemap_xml") else 0.0), 1)
    ux_score = round((35.0 if seo_obj.get("viewport") else 0.0) + (25.0 if lang else 0.0) + (20.0 if h1_count > 0 else 0.0) + (20.0 if seo_obj.get("imgs_missing_alt", 0) == 0 else 5.0), 1)

    baseline = {
        "measured_at": datetime.now(timezone.utc).isoformat(),
        "http_status": base["http_status"],
        "latency_ms": base["latency_ms"],
        "p95_latency_ms": base.get("p95_latency_ms", base["latency_ms"]),
        "dns_ms": (base.get("dns") or {}).get("dns_time_ms", 0.0),
        "tls_ms": (base.get("tls") or {}).get("handshake_ms", 0.0),
        "payload_kb": base["payload_kb"],
        "redirect_hops": len(base.get("redirect_chain") or []),
        "security_header_score_pct": sec_score,
        "security_grade": (base.get("security") or {}).get("grade", "F"),
        "broken_count": base.get("broken_count", 0),
        "mixed_content_count": len(sec_parser.mixed_content),
        "missing_sri_count": len(sec_parser.missing_sri),
        "insecure_cookies_count": sum(1 for c in cookies if not c["passed"]),
        "content_encoding": (base.get("security") or {}).get("content_encoding") or "none",
        "performance_score": perf_score,
        "seo_score": seo_score,
        "ux_score": ux_score,
        "environment": "External passive HTTP probe from CASCADEIQ server",
    }

    roadmap = {
        "critical": [i["issue_key"] for i in issues if i["priority_bucket"] == "critical"],
        "high": [i["issue_key"] for i in issues if i["priority_bucket"] == "high"],
        "medium": [i["issue_key"] for i in issues if i["priority_bucket"] == "medium"],
        "long_term": [i["issue_key"] for i in issues if i["priority_bucket"] == "long_term"],
    }

    report = {
        "engine": "CASCADEIQ RESOLVE",
        "tagline": "Analyze. Understand. Improve. Verify.",
        "url": base["url"],
        "final_url": base["final_url"],
        "host": base["host"],
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
        "overall_status": base["status"],
        "health_score": base["health_score"],
        "risk_score": base["failure_risk_pct"],
        "scores": {
            "security": round(sec_score, 1),
            "performance": perf_score,
            "seo": seo_score,
            "ux_accessibility": ux_score,
        },
        "disclaimer": "Passive URL inspection only. Scores reflect directly observable HTTP/DNS/TLS/HTML indicators — never claim complete security, guaranteed rankings, or exact improvement percentages without post-fix verification.",
        "baseline": baseline,
        "performance_intelligence": {
            "measured": {
                "ttfb_avg_ms": base["latency_ms"],
                "ttfb_p95_ms": base.get("p95_latency_ms"),
                "jitter_ms": base.get("jitter_ms"),
                "dns_ms": (base.get("dns") or {}).get("dns_time_ms"),
                "tls_handshake_ms": (base.get("tls") or {}).get("handshake_ms"),
                "payload_kb": base["payload_kb"],
                "content_encoding": (base.get("security") or {}).get("content_encoding") or "none",
                "cache_control": (base.get("security") or {}).get("cache_control") or "not set",
                "redirect_hops": len(base.get("redirect_chain") or []),
            },
            "core_web_vitals": {
                "LCP": "Not measured (requires Lighthouse / RUM)",
                "INP": "Not measured (requires Lighthouse / RUM)",
                "CLS": "Not measured (requires Lighthouse / RUM)",
                "TBT": "Not measured (requires Lighthouse / RUM)",
            },
            "resources_summary": {
                "pages_checked": base["pages_checked"],
                "assets_checked": base["assets_checked"],
                "broken_count": base["broken_count"],
                "avg_resource_latency_ms": base["avg_resource_latency_ms"],
            },
        },
        "security_intelligence": {
            "grade": (base.get("security") or {}).get("grade"),
            "score_pct": sec_score,
            "tls": base.get("tls"),
            "headers": base.get("security"),
            "cookies": cookies,
            "cors": cors,
            "mixed_content": sec_parser.mixed_content[:20],
            "missing_sri": sec_parser.missing_sri[:20],
            "insecure_forms": sec_parser.insecure_forms[:10],
            "inline_event_handlers": sec_parser.inline_event_handlers,
        },
        "ui_ux_intelligence": {
            "viewport": seo_obj.get("viewport") or None,
            "lang": lang or None,
            "h1_count": h1_count,
            "imgs_missing_alt": seo_obj.get("imgs_missing_alt", 0),
            "forms_count": seo_obj.get("forms_count", 0),
            "note": "Rendered visual layout, typography contrast, and keyboard navigation require a headless browser/axe-core integration.",
        },
        "seo_intelligence": seo_obj,
        "technology_indicators": tech,
        "swot": swot,
        "roadmap": roadmap,
        "untested_controls": _untested_controls(),
        "ml_intelligence": base.get("ml_intelligence"),
        "resources": base.get("resources", []),
        "dependency_graph": base.get("dependency_graph"),
    }

    return {"report": report, "issues": issues, "baseline": baseline}


def compare_baseline_and_verify(baseline: dict[str, Any], fresh: dict[str, Any], issue_keys: list[str]) -> tuple[dict[str, Any], dict[str, str]]:
    """Compute honest before-vs-after deltas and determine verified status per issue."""
    new_b = fresh["baseline"]
    fresh_keys = {i["issue_key"] for i in fresh["issues"]}

    def delta_entry(old_v: Any, new_v: Any, lower_is_better: bool = True) -> dict[str, Any]:
        if isinstance(old_v, (int, float)) and isinstance(new_v, (int, float)):
            diff = round(new_v - old_v, 2)
            pct = round((diff / old_v) * 100.0, 1) if old_v != 0 else None
            improved = diff < 0 if lower_is_better else diff > 0
            regressed = diff > 0 if lower_is_better else diff < 0
            return {"before": old_v, "after": new_v, "diff": diff, "pct_change": pct, "outcome": "improved" if improved else ("regressed" if regressed else "unchanged")}
        return {"before": old_v, "after": new_v, "diff": None, "pct_change": None, "outcome": "changed" if old_v != new_v else "unchanged"}

    deltas = {
        "latency_ms": delta_entry(baseline.get("latency_ms", 0), new_b.get("latency_ms", 0), lower_is_better=True),
        "payload_kb": delta_entry(baseline.get("payload_kb", 0), new_b.get("payload_kb", 0), lower_is_better=True),
        "security_header_score_pct": delta_entry(baseline.get("security_header_score_pct", 0), new_b.get("security_header_score_pct", 0), lower_is_better=False),
        "performance_score": delta_entry(baseline.get("performance_score", 0), new_b.get("performance_score", 0), lower_is_better=False),
        "seo_score": delta_entry(baseline.get("seo_score", 0), new_b.get("seo_score", 0), lower_is_better=False),
        "ux_score": delta_entry(baseline.get("ux_score", 0), new_b.get("ux_score", 0), lower_is_better=False),
        "broken_count": delta_entry(baseline.get("broken_count", 0), new_b.get("broken_count", 0), lower_is_better=True),
        "http_status": delta_entry(baseline.get("http_status"), new_b.get("http_status")),
    }

    outcomes: dict[str, str] = {}
    for k in issue_keys:
        if k not in fresh_keys:
            outcomes[k] = "verification_passed"
        else:
            # Special partial check if score moved meaningfully in the right direction
            if k == "sec-headers-other" and (new_b.get("security_header_score_pct", 0) > baseline.get("security_header_score_pct", 0)):
                outcomes[k] = "partially_resolved"
            else:
                outcomes[k] = "verification_failed"

    return deltas, outcomes


def render_markdown_report(report: dict[str, Any], issues: list[dict[str, Any]], verifications: list[dict[str, Any]]) -> str:
    """Export a clean, comprehensive Final Website Intelligence Report in Markdown."""
    lines: list[str] = [
        f"# CASCADEIQ RESOLVE — Website Intelligence Report",
        f"",
        f"**Target:** {report.get('final_url')}  ",
        f"**Analyzed At:** {report.get('analyzed_at')}  ",
        f"**Overall Status:** {report.get('overall_status')} | **Health:** {report.get('health_score')}/100 | **Risk:** {report.get('risk_score')}%  ",
        f"",
        f"> **Scope & Limitations:** {report.get('disclaimer')}",
        f"",
        f"## 1. Sub-Scores (Observable Indicators)",
        f"- Security Headers: **{report['scores']['security']}/100** (Grade {(report.get('security_intelligence') or {}).get('grade')})",
        f"- Performance (HTTP): **{report['scores']['performance']}/100** (TTFB {(report.get('baseline') or {}).get('latency_ms')}ms)",
        f"- SEO Crawlability: **{report['scores']['seo']}/100**",
        f"- UI/UX HTML Baseline: **{report['scores']['ux_accessibility']}/100**",
        f"",
        f"## 2. Technology Indicators (Publicly Observable)",
    ]
    for t in report.get("technology_indicators") or []:
        lines.append(f"- **{t['name']}** ({t['category']}) — {t['evidence']}")
    if not (report.get("technology_indicators") or []):
        lines.append("- None reliably identified from public response headers/HTML.")

    lines += ["", "## 3. SWOT Intelligence"]
    swot = report.get("swot") or {}
    for sec_name in ("strengths", "weaknesses", "opportunities", "risks"):
        lines.append(f"### {sec_name.title()}")
        for item in swot.get(sec_name) or []:
            lines.append(f"- {item}")

    lines += ["", "## 4. Prioritized Issues & Solution Comparisons"]
    for iss in issues:
        d = iss.get("details") or {}
        comp = d.get("G_solution_comparison") or {}
        lines += [
            f"### [{iss['severity'].upper()}] {iss['title']} (Priority {iss['priority_score']})",
            f"- **Status:** `{iss['status']}` | **Category:** `{iss['category']}` | **Scope:** `{iss['observation_scope']}`",
            f"- **Location:** `{iss['location']}`",
            f"- **Evidence:** {d.get('B_evidence')}",
            f"- **Why It Happens:** {d.get('D_why_it_happens')}",
            f"- **Impact:** {d.get('E_impact')}",
            f"- **Solution A:** {(comp.get('solution_a') or {}).get('name')} — {(comp.get('solution_a') or {}).get('description')}",
            f"- **Solution B:** {(comp.get('solution_b') or {}).get('name')} — {(comp.get('solution_b') or {}).get('description')}",
            f"- **Recommended:** {comp.get('recommended')}",
            f"- **Expected Improvement:** {d.get('J_expected_improvement')} (Confidence: {d.get('K_confidence')})",
            f"- **Verification:** {d.get('M_verification_steps')}",
            f"- **Rollback:** {d.get('N_rollback_instructions')}",
            f"",
        ]

    lines += ["## 5. Untested / Inaccessible Controls"]
    for u in report.get("untested_controls") or []:
        lines.append(f"- **{u['control']}** (`{u['status']}`): {u['reason']}")

    if verifications:
        lines += ["", "## 6. Verification Runs (Before vs After)"]
        latest = verifications[0]
        lines.append(f"Verified at: {latest.get('verified_at')}  ")
        for metric, val in (latest.get("deltas") or {}).items():
            lines.append(f"- **{metric}:** `{val.get('before')}` → `{val.get('after')}` ({val.get('outcome')})")

    return "\n".join(lines)
