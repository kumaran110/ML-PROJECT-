"""Permanent Deep Security Sentinel Engine (Passive Defensive Audit & Change Diffing).

Performs strictly non-destructive, passive security posture inspection on
authorized web targets:
  - Set-Cookie security flags (Secure, HttpOnly, SameSite)
  - CORS header exposure (wildcard origin + credentials)
  - Mixed-content detection (http:// subresources inside https:// pages)
  - External script Subresource Integrity (SRI) checks
  - Insecure HTTP form action detection
  - Server/framework fingerprint header checks
  - Multiple concrete remediation options ("solutions") per finding
  - Automatic snapshot diffing to log every meaningful change ("every single move")
"""
from __future__ import annotations

import asyncio
import re
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
from sqlalchemy.orm import Session

from backend.app.models.entities import MonitoredSite, SiteEventLog
from backend.app.services.web_analyzer import (
    MAX_HTML_BYTES,
    USER_AGENT,
    analyze_website_url,
    normalize_and_validate_url,
    resolve_dns_and_check_ssrf,
)


class _SecurityHtmlParser(HTMLParser):
    """Passively inspects HTML for mixed-content, missing SRI, and insecure form actions."""

    def __init__(self, base_url: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.base_host = (urlparse(base_url).hostname or "").lower()
        self.is_https = base_url.startswith("https://")
        self.mixed_content: list[dict[str, str]] = []
        self.missing_sri: list[str] = []
        self.insecure_forms: list[str] = []
        self.inline_event_handlers = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()

        # Detect inline JS event handlers (onclick=, onerror=, etc.)
        for k in attr_map:
            if k.startswith("on") and len(k) > 2:
                self.inline_event_handlers += 1

        if t in ("script", "img", "iframe", "embed", "source"):
            src = attr_map.get("src", "").strip()
            if src:
                full = urljoin(self.base_url, src)
                if self.is_https and full.startswith("http://"):
                    self.mixed_content.append({"tag": t, "url": full[:200]})
                if t == "script":
                    s_host = (urlparse(full).hostname or "").lower()
                    if s_host and s_host != self.base_host and not attr_map.get("integrity"):
                        self.missing_sri.append(full[:200])
        elif t == "link":
            href = attr_map.get("href", "").strip()
            rel = attr_map.get("rel", "").lower()
            if href and "stylesheet" in rel:
                full = urljoin(self.base_url, href)
                if self.is_https and full.startswith("http://"):
                    self.mixed_content.append({"tag": "stylesheet", "url": full[:200]})
        elif t == "form":
            action = attr_map.get("action", "").strip()
            if action:
                full = urljoin(self.base_url, action)
                if full.startswith("http://"):
                    self.insecure_forms.append(full[:200])


def _audit_cookies(headers: httpx.Headers) -> list[dict[str, Any]]:
    raw_cookies = headers.get_list("set-cookie")
    out: list[dict[str, Any]] = []
    for raw in raw_cookies[:12]:
        parts = [p.strip() for p in raw.split(";")]
        name_val = parts[0]
        cookie_name = name_val.split("=", 1)[0].strip() if "=" in name_val else "cookie"
        flags_lower = {p.lower().split("=", 1)[0]: (p.split("=", 1)[1] if "=" in p else True) for p in parts[1:]}
        has_secure = "secure" in flags_lower
        has_httponly = "httponly" in flags_lower
        samesite = str(flags_lower.get("samesite", "")) if "samesite" in flags_lower else ""
        issues = []
        if not has_secure:
            issues.append("Missing Secure flag")
        if not has_httponly:
            issues.append("Missing HttpOnly flag")
        if not samesite or samesite.lower() not in ("strict", "lax", "none"):
            issues.append("Missing SameSite attribute")
        out.append(
            {
                "name": cookie_name,
                "secure": has_secure,
                "httponly": has_httponly,
                "samesite": samesite or "missing",
                "passed": len(issues) == 0,
                "issues": issues,
            }
        )
    return out


def _audit_cors(headers: httpx.Headers) -> dict[str, Any]:
    acao = headers.get("access-control-allow-origin", "")
    acac = headers.get("access-control-allow-credentials", "")
    methods = headers.get("access-control-allow-methods", "")
    wildcard_with_creds = acao.strip() == "*" and acac.strip().lower() == "true"
    wildcard_only = acao.strip() == "*" and not wildcard_with_creds
    status = "critical" if wildcard_with_creds else ("warning" if wildcard_only else "ok")
    return {
        "allow_origin": acao or None,
        "allow_credentials": acac or None,
        "allow_methods": methods or None,
        "wildcard_with_credentials": wildcard_with_creds,
        "status": status,
    }


def _build_multi_solutions_findings(
    base_report: dict[str, Any],
    cookies: list[dict[str, Any]],
    cors: dict[str, Any],
    mixed_content: list[dict[str, str]],
    missing_sri: list[str],
    insecure_forms: list[str],
    inline_handlers: int,
) -> list[dict[str, Any]]:
    """Generate enriched security findings with 2-3 actionable remediation options each."""
    sec_findings: list[dict[str, Any]] = []

    def add(
        key: str,
        severity: str,
        category: str,
        title: str,
        evidence: str,
        solutions: list[dict[str, str]],
        what_is_wrong: str = "",
        risk_explanation: str = "",
        risk_score: int = 50,
    ) -> None:
        sec_findings.append(
            {
                "key": key,
                "severity": severity,
                "category": category,
                "title": title,
                "evidence": evidence,
                "what_is_wrong": what_is_wrong or evidence,
                "risk_explanation": risk_explanation or "This weakness may reduce reliability, trust, or security if left unfixed.",
                "risk_score": risk_score,
                "solutions": solutions,
            }
        )

    sec = base_report.get("security") or {}
    missing_hdrs = [c for c in (sec.get("checks") or []) if not c["passed"]]
    missing_keys = {c["key"] for c in missing_hdrs}

    if "content-security-policy" in missing_keys:
        add(
            "hdr-csp",
            "high",
            "XSS Defense",
            "Missing Content-Security-Policy (CSP) header",
            "Without CSP, browsers allow injected inline or third-party scripts to execute freely.",
            [
                {"label": "Option 1 — Nginx Reverse Proxy", "effort": "Low", "steps": "Start in Report-Only mode, then enforce after checking console violations.", "code": "add_header Content-Security-Policy \"default-src 'self'; img-src 'self' data: https:; script-src 'self'; style-src 'self' 'unsafe-inline';\" always;"},
                {"label": "Option 2 — FastAPI / Express Middleware", "effort": "Low", "steps": "Attach CSP header directly inside application response middleware.", "code": "response.headers['Content-Security-Policy'] = \"default-src 'self'; frame-ancestors 'none'\""},
                {"label": "Option 3 — Cloudflare Transform Rule", "effort": "Zero-code", "steps": "Create a Response Header Modification Rule at your CDN edge without touching app servers.", "code": "Header: Content-Security-Policy\nValue: default-src 'self'; upgrade-insecure-requests;"},
            ],
            what_is_wrong="Your website does not tell the browser which scripts or resources are trusted to run.",
            risk_explanation="HIGH RISK — If an attacker injects malicious JavaScript anywhere on the page (XSS), the browser will blindly execute it, allowing them to steal user passwords, session cookies, or redirect visitors to scam pages.",
            risk_score=78,
        )

    if "strict-transport-security" in missing_keys:
        add(
            "hdr-hsts",
            "high",
            "Transport Security",
            "Missing Strict-Transport-Security (HSTS)",
            "Browsers can still attempt initial HTTP connections, risking downgrade attacks.",
            [
                {"label": "Option 1 — Nginx HSTS Header", "effort": "Low", "steps": "Enable HSTS with a short max-age first, then raise to 1 year.", "code": "add_header Strict-Transport-Security \"max-age=31536000; includeSubDomains\" always;"},
                {"label": "Option 2 — Cloudflare SSL/TLS Settings", "effort": "Zero-code", "steps": "Toggle SSL/TLS -> Edge Certificates -> HSTS -> Enable with 6-12 months max-age.", "code": "Enable HSTS: ON | Max-Age: 12 months | No-Sniff: ON"},
            ],
            what_is_wrong="Your server does not force browsers to remember to always connect using encrypted HTTPS.",
            risk_explanation="HIGH RISK — On public Wi-Fi or compromised networks, attackers can intercept the first unencrypted HTTP request and downgrade users to HTTP to spy on traffic or hijack logins (SSL-stripping attack).",
            risk_score=74,
        )

    if "x-frame-options" in missing_keys:
        add(
            "hdr-xfo",
            "medium",
            "Clickjacking",
            "Missing X-Frame-Options header",
            "Page may be embedded in unauthorized third-party iframes.",
            [
                {"label": "Option 1 — DENY/SAMEORIGIN Header", "effort": "Low", "steps": "Block external framing via reverse proxy.", "code": "add_header X-Frame-Options \"SAMEORIGIN\" always;"},
                {"label": "Option 2 — Modern CSP frame-ancestors", "effort": "Low", "steps": "Prefer CSP frame-ancestors for fine-grained origin control.", "code": "add_header Content-Security-Policy \"frame-ancestors 'self';\" always;"},
            ],
            what_is_wrong="Any external website can load your page invisibly inside an iframe.",
            risk_explanation="MEDIUM RISK — Attackers can overlay fake buttons on top of your real site (clickjacking) to trick users into clicking 'Delete', 'Confirm', or entering credentials without realizing it.",
            risk_score=58,
        )

    other_missing = [c for c in missing_hdrs if c["key"] not in ("content-security-policy", "strict-transport-security", "x-frame-options")]
    if other_missing:
        add(
            "hdr-other",
            "medium",
            "Browser Hardening",
            f"{len(other_missing)} hardening header(s) missing",
            "Missing: " + ", ".join(c["header"] for c in other_missing),
            [
                {"label": "Option 1 — Nginx Combined Snippet", "effort": "Low", "steps": "Add all remaining hardening headers together.", "code": "\n".join(c["fix_snippet"] for c in other_missing)},
                {"label": "Option 2 — Helmet.js (Node/Express)", "effort": "Low", "steps": "Use Helmet defaults to automatically manage recommended headers.", "code": "import helmet from 'helmet';\napp.use(helmet());"},
            ],
            what_is_wrong="Standard browser defense headers (" + ", ".join(c["header"] for c in other_missing[:3]) + ") are not turned on.",
            risk_explanation="MEDIUM RISK — Leaves minor browser gaps such as MIME-type confusion, leaking sensitive URLs to external sites, or exposing camera/mic/location APIs unnecessarily.",
            risk_score=48,
        )

    bad_cookies = [c for c in cookies if not c["passed"]]
    if bad_cookies:
        add(
            "cookie-flags",
            "high",
            "Session Security",
            f"{len(bad_cookies)} cookie(s) missing security flags",
            "; ".join(f"{c['name']} ({', '.join(c['issues'])})" for c in bad_cookies[:4]),
            [
                {"label": "Option 1 — Harden Set-Cookie in App", "effort": "Low", "steps": "Always set HttpOnly, Secure, and SameSite=Lax/Strict on session cookies.", "code": "response.set_cookie('session', token, httponly=True, secure=True, samesite='lax')"},
                {"label": "Option 2 — Nginx proxy_cookie_flags", "effort": "Low", "steps": "Force flags at the reverse proxy even for legacy backends.", "code": "proxy_cookie_flags ~ secure httponly samesite=lax;"},
            ],
            what_is_wrong=f"One or more cookies ({', '.join(c['name'] for c in bad_cookies[:3])}) are missing protective browser flags like HttpOnly, Secure, or SameSite.",
            risk_explanation="HIGH RISK — Without HttpOnly/Secure/SameSite, session cookies can be stolen by malicious JavaScript, leaked over HTTP, or abused in cross-site request forgery (CSRF) attacks.",
            risk_score=80,
        )

    if cors.get("wildcard_with_credentials"):
        add(
            "cors-critical",
            "critical",
            "CORS Posture",
            "Overly permissive CORS with credentials enabled",
            "Access-Control-Allow-Origin: * combined with Allow-Credentials: true risks cross-origin data exposure.",
            [
                {"label": "Option 1 — Explicit Origin Allowlist", "effort": "Low", "steps": "Replace wildcard * with exact trusted frontend domains.", "code": "allow_origins=['https://app.yourdomain.com']\nallow_credentials=True"},
                {"label": "Option 2 — Disable Credentials on Public API", "effort": "Low", "steps": "If API is public/stateless, disable credentials header.", "code": "Access-Control-Allow-Credentials: false"},
            ],
            what_is_wrong="Your server allows ANY website on the internet to make authenticated requests to it.",
            risk_explanation="CRITICAL RISK — A malicious site visited by a logged-in user can silently read private account data or perform actions on their behalf.",
            risk_score=92,
        )
    elif cors.get("status") == "warning":
        add(
            "cors-wildcard",
            "low",
            "CORS Posture",
            "Wildcard CORS origin (*)",
            "Endpoints expose Access-Control-Allow-Origin: *. Confirm no private user data is returned.",
            [
                {"label": "Option 1 — Restrict Origins", "effort": "Low", "steps": "Restrict CORS to specific domains for authenticated routes.", "code": "allow_origins=['https://your-frontend.com']"},
                {"label": "Option 2 — Document Public Access", "effort": "Info", "steps": "Safe only for intentionally public read-only resources (e.g., CDN/public JSON).", "code": "# Verify zero PII or tokens are returned on wildcard routes"},
            ],
            what_is_wrong="Your response allows any external website to read its response body via browser fetch/XHR.",
            risk_explanation="LOW RISK (unless private data is served) — Safe for public content, but risky if sensitive or user-specific data is ever added to this endpoint.",
            risk_score=34,
        )

    if mixed_content:
        add(
            "mixed-content",
            "high",
            "Transport Security",
            f"{len(mixed_content)} mixed-content HTTP resource(s) on HTTPS page",
            "Examples: " + ", ".join(m["url"][:60] for m in mixed_content[:3]),
            [
                {"label": "Option 1 — Switch URLs to HTTPS", "effort": "Low", "steps": "Update hardcoded http:// asset references to https:// or relative paths.", "code": "<!-- Replace http:// with https:// -->\n<script src=\"https://cdn.example.com/lib.js\"></script>"},
                {"label": "Option 2 — CSP upgrade-insecure-requests", "effort": "Low", "steps": "Instruct browsers to auto-upgrade legacy HTTP subresource URLs.", "code": "add_header Content-Security-Policy \"upgrade-insecure-requests;\" always;"},
            ],
            what_is_wrong=f"Your HTTPS page loads {len(mixed_content)} file(s) over unencrypted http://.",
            risk_explanation="HIGH RISK — Attackers can tamper with unencrypted scripts/styles in transit, and modern browsers will block them (breaking page layout or features).",
            risk_score=76,
        )

    if missing_sri:
        add(
            "missing-sri",
            "medium",
            "Supply Chain",
            f"{len(missing_sri)} external script(s) missing SRI integrity hash",
            "Third-party scripts without Subresource Integrity could execute tampered code if a CDN is compromised.",
            [
                {"label": "Option 1 — Add integrity & crossorigin", "effort": "Low", "steps": "Pin SHA-384 hash on static external scripts.", "code": "<script src=\"https://cdn.example.com/app.js\"\n        integrity=\"sha384-HASH_HERE\"\n        crossorigin=\"anonymous\"></script>"},
                {"label": "Option 2 — Self-Host Critical Scripts", "effort": "Medium", "steps": "Bundle third-party JS locally to remove external CDN execution risk.", "code": "npm install <package> # bundle via Vite/Webpack"},
            ],
            what_is_wrong=f"{len(missing_sri)} script(s) loaded from third-party CDNs have no cryptographic integrity check.",
            risk_explanation="MEDIUM RISK — If the external CDN is compromised, tampered JavaScript will silently run inside every visitor's browser.",
            risk_score=55,
        )

    if insecure_forms:
        add(
            "insecure-form",
            "high",
            "Transport Security",
            f"{len(insecure_forms)} form(s) submit over plain HTTP",
            "Form target(s): " + ", ".join(insecure_forms[:2]),
            [
                {"label": "Option 1 — Enforce HTTPS Action URL", "effort": "Low", "steps": "Change form action to HTTPS or a relative path.", "code": "<form action=\"https://yourdomain.com/submit\" method=\"POST\">"},
                {"label": "Option 2 — Block with CSP form-action", "effort": "Low", "steps": "Restrict form destinations via CSP directive.", "code": "Content-Security-Policy: form-action 'self' https:;"},
            ],
            what_is_wrong=f"{len(insecure_forms)} HTML form(s) send user data to an unencrypted http:// URL.",
            risk_explanation="HIGH RISK — Passwords, emails, or personal info submitted through this form can be read or modified by anyone intercepting network traffic.",
            risk_score=84,
        )

    if inline_handlers > 0:
        add(
            "inline-handlers",
            "low",
            "XSS Defense",
            f"{inline_handlers} inline JS event handler attribute(s) detected",
            "Inline onclick/onload/onerror attributes prevent enforcing strict script-src CSP without 'unsafe-inline'.",
            [
                {"label": "Option 1 — Move to addEventListener", "effort": "Medium", "steps": "Attach DOM listeners in bundled JS modules instead of inline HTML attributes.", "code": "btn.addEventListener('click', handleSubmit);"},
                {"label": "Option 2 — Nonce-Based CSP", "effort": "Medium", "steps": "Generate a per-request cryptographic nonce for required scripts.", "code": "Content-Security-Policy: script-src 'nonce-<random>' 'strict-dynamic';"},
            ],
            what_is_wrong=f"Found {inline_handlers} inline JS handler(s) (like onclick=...) directly inside the HTML.",
            risk_explanation="LOW RISK — Makes it harder to lock down XSS protection with a strict Content-Security-Policy.",
            risk_score=28,
        )

    tls = base_report.get("tls") or {}
    if not tls.get("enabled") or not tls.get("valid"):
        add(
            "tls-issue",
            "critical",
            "Transport Security",
            "TLS/SSL certificate missing or invalid",
            str(tls.get("error") or "HTTPS handshake failed."),
            [
                {"label": "Option 1 — Certbot / Let's Encrypt", "effort": "Low", "steps": "Issue and auto-renew a free valid TLS certificate.", "code": "certbot --nginx -d yourdomain.com --redirect"},
                {"label": "Option 2 — Edge TLS Termination", "effort": "Zero-code", "steps": "Proxy DNS through Cloudflare/ALB with Full (Strict) TLS.", "code": "SSL Mode: Full (strict) | Always Use HTTPS: ON"},
            ],
            what_is_wrong="This website either lacks HTTPS encryption or has a broken/expired SSL certificate.",
            risk_explanation="CRITICAL RISK — Browsers display scary 'Not Secure' warnings blocking visitors, and all traffic between users and your server can be intercepted.",
            risk_score=95,
        )
    elif tls.get("days_remaining") is not None and tls["days_remaining"] <= 21:
        add(
            "tls-expiry",
            "high" if tls["days_remaining"] <= 10 else "medium",
            "Certificate Hygiene",
            f"TLS certificate expires in {tls['days_remaining']} days",
            f"Issued by {tls.get('issuer')}.",
            [
                {"label": "Option 1 — Enable Certbot Auto-Renew", "effort": "Low", "steps": "Verify automated renewal timer runs daily.", "code": "systemctl enable --now certbot.timer && certbot renew --dry-run"},
                {"label": "Option 2 — Add Expiry Alert Monitor", "effort": "Low", "steps": "Keep this URL pinned in Security Sentinel for daily countdown tracking.", "code": "# Alert threshold: < 21 days remaining"},
            ],
            what_is_wrong=f"Your HTTPS certificate will expire in only {tls['days_remaining']} days.",
            risk_explanation="HIGH RISK — The moment the certificate expires, browsers will block all users from accessing your site (instant outage).",
            risk_score=82 if tls["days_remaining"] <= 10 else 60,
        )

    if sec.get("server_header") or sec.get("powered_by"):
        exposed = ", ".join(x for x in [sec.get("server_header"), sec.get("powered_by")] if x)
        add(
            "info-server",
            "low",
            "Info Disclosure",
            "Server technology fingerprint exposed",
            f"Headers expose: {exposed}",
            [
                {"label": "Option 1 — Nginx server_tokens off", "effort": "Low", "steps": "Hide version numbers from Server header.", "code": "server_tokens off;\nproxy_hide_header X-Powered-By;"},
                {"label": "Option 2 — Strip via App Middleware", "effort": "Low", "steps": "Remove X-Powered-By in Express/Framework config.", "code": "app.disable('x-powered-by');"},
            ],
            what_is_wrong=f"Your server broadcasts its software identity ({exposed}) in every HTTP response.",
            risk_explanation="LOW RISK — Helps attackers quickly match known vulnerabilities against your exact server or framework version.",
            risk_score=24,
        )

    if base_report.get("broken_count", 0) > 0:
        add(
            "broken-assets",
            "medium",
            "Availability & Integrity",
            f"{base_report['broken_count']} broken or unreachable page(s)/asset(s)",
            "Dead links or missing static bundles degrade UX and can signal broken deploys or hijacked third-party URLs.",
            [
                {"label": "Option 1 — Fix Routes / Asset Paths", "effort": "Low", "steps": "Inspect the Resources tab for exact 404/5xx URLs and update references.", "code": "# Check 404s in Pages & Assets tab"},
                {"label": "Option 2 — Add Custom 404 + Uptime Alert", "effort": "Low", "steps": "Configure graceful fallbacks and keep real-time polling active.", "code": "error_page 404 /404.html;"},
            ],
            what_is_wrong=f"{base_report['broken_count']} linked page(s), script(s), stylesheet(s), or image(s) failed to load.",
            risk_explanation="MEDIUM RISK — Broken assets can leave buttons/forms non-functional, hurt conversions and SEO, and indicate an incomplete deployment.",
            risk_score=62,
        )

    # Add clear availability / performance / reliability problems so Sentinel reports EVERYTHING wrong + risk
    main_status = int(base_report.get("http_status") or 0)
    lat_ms = float(base_report.get("latency_ms") or 0.0)
    if main_status >= 500:
        add(
            "avail-5xx",
            "critical",
            "Outage / Availability",
            f"Website is failing with server error HTTP {main_status}",
            f"Primary endpoint returned HTTP {main_status} during live check.",
            [
                {"label": "Option 1 — Inspect App & Reverse Proxy Logs", "effort": "Low", "steps": "Find the exact unhandled exception or upstream timeout.", "code": "kubectl logs -l app=web --tail=100"},
                {"label": "Option 2 — Rollback Recent Release", "effort": "Low", "steps": "Revert the latest deployment if the error started after a push.", "code": "kubectl rollout undo deployment/web"},
            ],
            what_is_wrong=f"Your server crashed or failed to process the request, returning HTTP {main_status}.",
            risk_explanation="CRITICAL RISK — Real visitors cannot load your website right now. Ongoing downtime causes lost traffic, broken customer trust, and lost revenue.",
            risk_score=96,
        )
    elif main_status >= 400:
        add(
            "avail-4xx",
            "high",
            "Availability",
            f"Website returned client error HTTP {main_status}",
            f"Primary URL returned HTTP {main_status} instead of HTTP 200 OK.",
            [
                {"label": "Option 1 — Check Route & WAF Rules", "effort": "Low", "steps": "Verify the URL exists publicly and isn't blocked by bot/auth rules.", "code": "# Test with curl -I https://yourdomain.com"},
            ],
            what_is_wrong=f"Visitors or health checks hitting this URL get rejected with HTTP {main_status}.",
            risk_explanation="HIGH RISK — Users may hit broken pages or access-denied errors, and search engines will stop indexing this URL.",
            risk_score=76,
        )

    if lat_ms >= 900:
        add(
            "perf-slow",
            "high" if lat_ms >= 1800 else "medium",
            "Performance Risk",
            f"Slow response time ({lat_ms:.0f}ms)",
            f"Observed avg latency {lat_ms:.0f}ms (target < 600ms).",
            [
                {"label": "Option 1 — Enable CDN & Edge Caching", "effort": "Low", "steps": "Cache HTML/static responses at the edge closer to visitors.", "code": "add_header Cache-Control \"public, max-age=60, stale-while-revalidate=300\";"},
                {"label": "Option 2 — Optimize Slow Backend Queries", "effort": "Medium", "steps": "Profile TTFB to locate blocking DB queries or external API calls.", "code": "# Add indexes on frequently filtered SQL columns"},
            ],
            what_is_wrong=f"Your website takes {lat_ms:.0f}ms just to send the initial response — noticeably slower than fast modern sites (<500ms).",
            risk_explanation="MEDIUM-HIGH RISK — Slow response times cause users to leave before the page finishes loading, hurt SEO rankings, and signal your server is near overload (risking timeouts under traffic spikes).",
            risk_score=72 if lat_ms >= 1800 else 56,
        )

    sev_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    sec_findings.sort(key=lambda f: (sev_rank.get(f["severity"], 4), -f["risk_score"]))
    return sec_findings


def _diff_and_log_events(db: Session, site: MonitoredSite, prev: dict[str, Any] | None, curr: dict[str, Any]) -> list[dict[str, Any]]:
    """Compare previous vs new deep snapshot and record every single move in SiteEventLog."""
    logged: list[dict[str, Any]] = []
    now = datetime.now(timezone.utc)

    def log(ev_type: str, sev: str, title: str, detail: str = "", before: str | None = None, after: str | None = None) -> None:
        ev = SiteEventLog(
            site_id=site.id,
            timestamp=now,
            event_type=ev_type,
            severity=sev,
            title=title,
            detail=detail,
            before_value=str(before)[:240] if before is not None else None,
            after_value=str(after)[:240] if after is not None else None,
        )
        db.add(ev)
        logged.append({"event_type": ev_type, "severity": sev, "title": title, "before": before, "after": after})

    if not prev:
        log("scan", "info", "Initial permanent deep security baseline captured", f"HTTP {curr.get('http_status')} · Security Grade {(curr.get('security') or {}).get('grade')} · {curr.get('latency_ms')}ms")
        db.commit()
        return logged

    # 1. HTTP status change
    p_st, c_st = prev.get("http_status"), curr.get("http_status")
    if p_st != c_st:
        sev = "critical" if (c_st or 0) >= 500 else ("high" if (c_st or 0) >= 400 else "info")
        log("status_change", sev, "HTTP status code changed", f"Primary response shifted from {p_st} to {c_st}.", p_st, c_st)

    # 2. Security grade change
    p_grade = (prev.get("security") or {}).get("grade")
    c_grade = (curr.get("security") or {}).get("grade")
    if p_grade and c_grade and p_grade != c_grade:
        order = {"A+": 6, "A": 5, "B": 4, "C": 3, "D": 2, "F": 1}
        sev = "high" if order.get(c_grade, 0) < order.get(p_grade, 0) else "info"
        log("security_change", sev, "Security header grade shifted", f"Overall header posture changed from {p_grade} to {c_grade}.", p_grade, c_grade)

    # 3. Latency shift (>35% change and >100ms delta)
    p_lat = float(prev.get("latency_ms") or 0.0)
    c_lat = float(curr.get("latency_ms") or 0.0)
    if p_lat > 0 and abs(c_lat - p_lat) >= 100 and abs(c_lat - p_lat) / p_lat >= 0.35:
        sev = "high" if c_lat > p_lat and c_lat >= 900 else ("medium" if c_lat > p_lat else "info")
        direction = "spike" if c_lat > p_lat else "improvement"
        log("latency_shift", sev, f"Response latency {direction}", f"Average origin latency moved from {p_lat:.0f}ms to {c_lat:.0f}ms.", f"{p_lat:.0f}ms", f"{c_lat:.0f}ms")

    # 4. Payload shift (>25% and >5KB)
    p_kb = float(prev.get("payload_kb") or 0.0)
    c_kb = float(curr.get("payload_kb") or 0.0)
    if p_kb > 0 and abs(c_kb - p_kb) >= 5 and abs(c_kb - p_kb) / p_kb >= 0.25:
        log("resource_change", "low", "HTML payload size changed", f"Document size shifted from {p_kb:.1f} KB to {c_kb:.1f} KB.", f"{p_kb:.1f} KB", f"{c_kb:.1f} KB")

    # 5. Broken resource count change
    p_br = int(prev.get("broken_count") or 0)
    c_br = int(curr.get("broken_count") or 0)
    if p_br != c_br:
        sev = "high" if c_br > p_br else "info"
        log("resource_change", sev, "Broken resource count changed", f"Unreachable assets/pages moved from {p_br} to {c_br}.", p_br, c_br)

    # 6. New / removed external domains
    p_ext = set(prev.get("external_domains") or [])
    c_ext = set(curr.get("external_domains") or [])
    added_doms = sorted(c_ext - p_ext)
    removed_doms = sorted(p_ext - c_ext)
    if added_doms:
        log("domain_change", "medium", f"{len(added_doms)} new external domain(s) detected", "Added: " + ", ".join(added_doms[:5]), str(len(p_ext)), str(len(c_ext)))
    if removed_doms:
        log("domain_change", "info", f"{len(removed_doms)} external domain(s) removed", "Removed: " + ", ".join(removed_doms[:5]), str(len(p_ext)), str(len(c_ext)))

    # 7. TLS issuer/expiry change
    p_tls_iss = (prev.get("tls") or {}).get("issuer")
    c_tls_iss = (curr.get("tls") or {}).get("issuer")
    if p_tls_iss and c_tls_iss and p_tls_iss != c_tls_iss:
        log("security_change", "medium", "TLS certificate issuer changed", "Verify certificate rotation was expected.", p_tls_iss, c_tls_iss)

    # Always record a concise heartbeat scan event
    log("scan", "info", "Deep passive security scan completed", f"HTTP {c_st} · {c_lat:.0f}ms · Security {c_grade} · {len((curr.get('sentinel') or {}).get('security_findings', []))} findings")
    db.commit()
    return logged


async def run_deep_sentinel_scan(
    db: Session,
    site: MonitoredSite,
    anomaly_bundle=None,
    predictor_bundle=None,
) -> dict[str, Any]:
    """Run full deep passive security & behavior scan and diff every single move."""
    prev_report = site.latest_report_json if site.latest_report_json else None
    norm_url, host, port = normalize_and_validate_url(site.url)
    await asyncio.to_thread(resolve_dns_and_check_ssrf, host, port)

    base_report = await analyze_website_url(
        norm_url,
        mode="full",
        anomaly_bundle=anomaly_bundle,
        predictor_bundle=predictor_bundle,
    )

    # Passive header/cookie/CORS/HTML security inspection
    async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, verify=True, timeout=10.0) as client:
        resp = await client.get(base_report["final_url"])
        cookies = _audit_cookies(resp.headers)
        cors = _audit_cors(resp.headers)
        raw_html = resp.content[:MAX_HTML_BYTES].decode(resp.encoding or "utf-8", errors="replace")

    sec_parser = _SecurityHtmlParser(base_report["final_url"])
    try:
        sec_parser.feed(raw_html)
    except Exception:
        pass

    sec_findings = _build_multi_solutions_findings(
        base_report=base_report,
        cookies=cookies,
        cors=cors,
        mixed_content=sec_parser.mixed_content,
        missing_sri=sec_parser.missing_sri,
        insecure_forms=sec_parser.insecure_forms,
        inline_handlers=sec_parser.inline_event_handlers,
    )

    crit_n = sum(1 for f in sec_findings if f["severity"] == "critical")
    high_n = sum(1 for f in sec_findings if f["severity"] == "high")
    med_n = sum(1 for f in sec_findings if f["severity"] == "medium")
    low_n = sum(1 for f in sec_findings if f["severity"] == "low")
    sec_posture_score = max(5, min(100, 100 - crit_n * 28 - high_n * 14 - med_n * 6 - low_n * 2))

    # Build a crystal-clear plain-English executive diagnosis
    if not sec_findings:
        overall_risk_level = "low"
        headline = "No major problems detected — your website looks healthy and properly hardened."
        biggest_problem = None
    else:
        top = sec_findings[0]
        overall_risk_level = "critical" if crit_n > 0 else ("high" if high_n > 0 else ("medium" if med_n > 0 else "low"))
        headline = (
            f"Found {len(sec_findings)} problem(s) ({crit_n} critical, {high_n} high, {med_n} medium, {low_n} low). "
            f"Biggest issue right now: {top['title']}."
        )
        biggest_problem = {
            "title": top["title"],
            "severity": top["severity"],
            "risk_score": top["risk_score"],
            "what_is_wrong": top["what_is_wrong"],
            "risk_explanation": top["risk_explanation"],
            "top_fix": top["solutions"][0]["label"] if top.get("solutions") else "",
        }

    sentinel_block = {
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "security_score": sec_posture_score,
        "overall_risk_level": overall_risk_level,
        "diagnosis_summary": headline,
        "biggest_problem": biggest_problem,
        "counts": {"critical": crit_n, "high": high_n, "medium": med_n, "low": low_n, "total": len(sec_findings)},
        "cookies": cookies,
        "cors": cors,
        "mixed_content": sec_parser.mixed_content[:20],
        "missing_sri": sec_parser.missing_sri[:20],
        "insecure_forms": sec_parser.insecure_forms[:10],
        "inline_event_handlers": sec_parser.inline_event_handlers,
        "security_findings": sec_findings,
    }
    base_report["sentinel"] = sentinel_block

    events_logged = _diff_and_log_events(db, site, prev_report, base_report)

    site.latest_report_json = base_report
    site.latest_http_status = base_report["http_status"]
    site.latest_latency_ms = base_report["latency_ms"]
    site.security_grade = (base_report.get("security") or {}).get("grade", site.security_grade)
    site.health_score = base_report["health_score"]
    site.failure_risk_pct = base_report["failure_risk_pct"]
    site.broken_count = base_report.get("broken_count", 0)
    site.last_checked_at = datetime.now(timezone.utc)
    site.status = base_report["status"]
    db.commit()

    return {"report": base_report, "sentinel": sentinel_block, "events_logged": events_logged}
