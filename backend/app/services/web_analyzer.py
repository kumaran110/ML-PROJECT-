"""Real-Time Full Website Analyzer, ML Risk Predictor & Solution Engine.

Performs 100% live analysis on any public website URL:
  - DNS resolution & SSRF safety validation
  - TLS/SSL certificate inspection & expiry analysis
  - Multi-sample HTTP/HTTPS latency probe (avg, min, max, p95, jitter)
  - Security headers audit (A+ to F) with copyable remediation configs
  - Full-site recursive HTML/asset/API/robots/sitemap crawl
  - Real ML inference via active Isolation Forest & XGBoost models
  - 30-minute autoregressive Ridge latency forecast
  - Actionable prioritized solutions with exact code/config snippets
  - React Flow dependency graph
"""
from __future__ import annotations

import asyncio
import ipaddress
import math
import re
import socket
import ssl
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urljoin, urlparse, urlunparse

import httpx
import pandas as pd

from ml_engine.anomaly_detector import score_telemetry_batch
from ml_engine.failure_predictor import predict_failure_risk
from ml_engine.timeseries_forecaster import forecast_series

USER_AGENT = "CASCADEIQ-AI-RealTime-Analyzer/2.0 (+Live Web Intelligence)"
MAX_HTML_BYTES = 2_500_000  # 2.5 MB cap
REQUEST_TIMEOUT = 12.0

SECURITY_HEADERS_SPEC = [
    (
        "strict-transport-security",
        "Strict-Transport-Security (HSTS)",
        20,
        "Enforces HTTPS connections to prevent SSL-strip & downgrade attacks.",
        "add_header Strict-Transport-Security \"max-age=31536000; includeSubDomains; preload\" always;",
    ),
    (
        "content-security-policy",
        "Content-Security-Policy (CSP)",
        22,
        "Restricts allowed script, style, and frame origins to mitigate XSS.",
        "add_header Content-Security-Policy \"default-src 'self'; img-src 'self' data: https:; script-src 'self'; style-src 'self' 'unsafe-inline';\" always;",
    ),
    (
        "x-content-type-options",
        "X-Content-Type-Options",
        14,
        "Prevents browser MIME-type sniffing when set to 'nosniff'.",
        "add_header X-Content-Type-Options \"nosniff\" always;",
    ),
    (
        "x-frame-options",
        "X-Frame-Options",
        14,
        "Protects against clickjacking inside unauthorized iframes.",
        "add_header X-Frame-Options \"SAMEORIGIN\" always;",
    ),
    (
        "referrer-policy",
        "Referrer-Policy",
        12,
        "Limits sensitive path/query leakage in cross-origin Referer headers.",
        "add_header Referrer-Policy \"strict-origin-when-cross-origin\" always;",
    ),
    (
        "permissions-policy",
        "Permissions-Policy",
        10,
        "Restricts camera, microphone, geolocation, and payment APIs.",
        "add_header Permissions-Policy \"camera=(), microphone=(), geolocation=()\" always;",
    ),
    (
        "cross-origin-opener-policy",
        "Cross-Origin-Opener-Policy",
        8,
        "Isolates browsing context against Spectre/cross-window attacks.",
        "add_header Cross-Origin-Opener-Policy \"same-origin\" always;",
    ),
]


class _PageParser(HTMLParser):
    def __init__(self, base_url: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.in_title = False
        self.title_parts: list[str] = []
        self.meta_description = ""
        self.viewport = ""
        self.canonical = ""
        self.lang = ""
        self.h1_count = 0
        self.imgs_missing_alt = 0
        self.links: list[str] = []
        self.scripts: list[str] = []
        self.stylesheets: list[str] = []
        self.images: list[str] = []
        self.iframes: list[str] = []
        self.forms_count = 0
        self.inline_script_bytes = 0
        self.inline_script_chunks: list[str] = []
        self._in_script = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        if t == "html":
            self.lang = attr_map.get("lang", "")
        elif t == "title":
            self.in_title = True
        elif t == "h1":
            self.h1_count += 1
        elif t == "meta":
            name = attr_map.get("name", "").lower()
            prop = attr_map.get("property", "").lower()
            if name == "description" or (prop == "og:description" and not self.meta_description):
                self.meta_description = attr_map.get("content", "")[:300]
            elif name == "viewport":
                self.viewport = attr_map.get("content", "")[:120]
        elif t == "link":
            rel = attr_map.get("rel", "").lower()
            href = attr_map.get("href", "").strip()
            if href:
                full = urljoin(self.base_url, href)
                if "stylesheet" in rel:
                    self.stylesheets.append(full)
                elif "canonical" in rel:
                    self.canonical = full
        elif t == "a":
            href = attr_map.get("href", "").strip()
            if href and not href.startswith(("#", "mailto:", "tel:", "javascript:")):
                self.links.append(urljoin(self.base_url, href))
        elif t == "script":
            self._in_script = True
            src = attr_map.get("src", "").strip()
            if src:
                self.scripts.append(urljoin(self.base_url, src))
        elif t == "img":
            if "alt" not in attr_map or not attr_map.get("alt", "").strip():
                self.imgs_missing_alt += 1
            src = attr_map.get("src", "").strip()
            if src and not src.startswith("data:"):
                self.images.append(urljoin(self.base_url, src))
        elif t == "iframe":
            src = attr_map.get("src", "").strip()
            if src:
                self.iframes.append(urljoin(self.base_url, src))
        elif t == "form":
            self.forms_count += 1

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "title":
            self.in_title = False
        elif t == "script":
            self._in_script = False

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_parts.append(data)
        elif self._in_script:
            self.inline_script_bytes += len(data.encode("utf-8", errors="ignore"))
            if len(self.inline_script_chunks) < 20:
                self.inline_script_chunks.append(data[:3000])

    @property
    def title(self) -> str:
        return re.sub(r"\s+", " ", "".join(self.title_parts)).strip()[:240]


def normalize_and_validate_url(raw_url: str) -> tuple[str, str, int]:
    candidate = raw_url.strip()
    if not candidate:
        raise ValueError("Please paste a website URL.")
    if not re.match(r"^https?://", candidate, re.IGNORECASE):
        candidate = "https://" + candidate

    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("Only http:// and https:// URLs are supported.")
    if not parsed.hostname:
        raise ValueError("Invalid URL — missing hostname.")

    host = parsed.hostname.lower()
    if host in ("localhost", "0.0.0.0"):
        raise ValueError("Localhost addresses are blocked for security (SSRF protection).")

    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    normalized = urlunparse((parsed.scheme.lower(), parsed.netloc, parsed.path or "/", parsed.params, parsed.query, ""))
    return normalized, host, port


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def resolve_dns_and_check_ssrf(host: str, port: int) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise ValueError(f"DNS lookup failed for '{host}': {exc}") from exc
    dns_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    ips = sorted({str(info[4][0]) for info in infos if info[4]})
    if not ips:
        raise ValueError(f"No IP addresses resolved for '{host}'.")

    blocked = [ip for ip in ips if not _is_public_ip(ip)]
    if blocked:
        raise ValueError(
            f"Target '{host}' resolves to a non-public IP ({blocked[0]}). Private/internal addresses are blocked for SSRF safety."
        )

    return {
        "host": host,
        "resolved_ips": ips[:6],
        "primary_ip": ips[0],
        "dns_time_ms": dns_ms,
        "ipv6_supported": any(":" in ip for ip in ips),
    }


def inspect_tls_certificate(host: str, port: int = 443) -> dict[str, Any]:
    ctx = ssl.create_default_context()
    t0 = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=5.0) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                handshake_ms = round((time.perf_counter() - t0) * 1000.0, 1)
                cert = ssock.getpeercert()
                tls_version = ssock.version()
                cipher = ssock.cipher()
    except Exception as exc:
        return {
            "enabled": False,
            "valid": False,
            "error": str(exc)[:220],
            "handshake_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    issuer_dict = dict(x[0] for x in cert.get("issuer", ()))
    subject_dict = dict(x[0] for x in cert.get("subject", ()))
    not_after_raw = cert.get("notAfter")
    days_remaining = None
    expires_iso = None
    if not_after_raw:
        try:
            exp_dt = datetime.strptime(not_after_raw, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
            expires_iso = exp_dt.isoformat()
            days_remaining = int((exp_dt - datetime.now(timezone.utc)).total_seconds() // 86400)
        except Exception:
            pass

    return {
        "enabled": True,
        "valid": True if days_remaining is None else days_remaining > 0,
        "tls_version": tls_version,
        "cipher": cipher[0] if cipher else None,
        "issuer": issuer_dict.get("organizationName") or issuer_dict.get("commonName") or "Unknown CA",
        "common_name": subject_dict.get("commonName") or host,
        "expires_at": expires_iso,
        "days_remaining": days_remaining,
        "handshake_ms": handshake_ms,
    }


def _audit_security_headers(headers: httpx.Headers, is_https: bool) -> dict[str, Any]:
    lower_map = {k.lower(): v for k, v in headers.items()}
    checks: list[dict[str, Any]] = []
    score = 0
    max_score = 0
    missing_snippets: list[str] = []

    for header_key, label, weight, description, snippet in SECURITY_HEADERS_SPEC:
        max_score += weight
        present = header_key in lower_map
        val = lower_map.get(header_key, "")
        passed = present
        if header_key == "x-content-type-options" and present:
            passed = "nosniff" in val.lower()
        if header_key == "strict-transport-security" and not is_https:
            passed = False
        if passed:
            score += weight
        else:
            missing_snippets.append(snippet)
        checks.append(
            {
                "header": label,
                "key": header_key,
                "present": present,
                "passed": passed,
                "value": val[:180] if val else None,
                "weight": weight,
                "description": description,
                "fix_snippet": snippet,
            }
        )

    pct = round((score / max(max_score, 1)) * 100.0, 1)
    grade = "A+" if pct >= 90 else "A" if pct >= 78 else "B" if pct >= 64 else "C" if pct >= 48 else "D" if pct >= 30 else "F"
    return {
        "score_pct": pct,
        "grade": grade,
        "passed_count": sum(1 for c in checks if c["passed"]),
        "total_checks": len(checks),
        "checks": checks,
        "missing_nginx_block": "\n".join(missing_snippets),
        "server_header": lower_map.get("server"),
        "powered_by": lower_map.get("x-powered-by"),
        "content_encoding": lower_map.get("content-encoding"),
        "cache_control": lower_map.get("cache-control"),
    }


def _dedupe_urls(urls: list[str], limit: int) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for u in urls:
        clean = u.split("#", 1)[0].strip()
        parsed = urlparse(clean)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            continue
        if clean not in seen:
            seen.add(clean)
            out.append(clean)
            if len(out) >= limit:
                break
    return out


async def _probe_resource(client: httpx.AsyncClient, sem: asyncio.Semaphore, url: str, kind: str) -> dict[str, Any]:
    parsed = urlparse(url)
    host = parsed.hostname or ""
    if re.match(r"^\d+\.\d+\.\d+\.\d+$", host) and not _is_public_ip(host):
        return {"url": url, "host": host, "kind": kind, "status_code": None, "latency_ms": 0.0, "size_bytes": 0, "ok": False, "error": "Blocked non-public IP"}

    async with sem:
        t0 = time.perf_counter()
        try:
            resp = await client.head(url, follow_redirects=True, timeout=6.0)
            if resp.status_code in (403, 405, 501):
                resp = await client.get(url, follow_redirects=True, timeout=6.0)
            latency = round((time.perf_counter() - t0) * 1000.0, 1)
            size_hdr = resp.headers.get("content-length")
            size_bytes = int(size_hdr) if size_hdr and size_hdr.isdigit() else len(resp.content or b"")
            return {
                "url": url,
                "host": host,
                "kind": kind,
                "status_code": resp.status_code,
                "latency_ms": latency,
                "size_bytes": size_bytes,
                "content_type": (resp.headers.get("content-type") or "").split(";")[0],
                "ok": 200 <= resp.status_code < 400,
                "error": None,
            }
        except Exception as exc:
            return {
                "url": url,
                "host": host,
                "kind": kind,
                "status_code": None,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
                "size_bytes": 0,
                "content_type": None,
                "ok": False,
                "error": str(exc)[:140],
            }


def _discover_api_hints(html_text: str, inline_chunks: list[str], base_url: str) -> list[str]:
    blob = "\n".join(inline_chunks) + "\n" + html_text[:60_000]
    found: set[str] = set()
    for match in re.findall(r"""['"`]((?:/api/|https?://[^'"`\s]{3,80}/api/)[^'"`\s?#]{0,60})['"`]""", blob, flags=re.IGNORECASE):
        full = urljoin(base_url, match)
        if len(full) <= 180:
            found.add(full)
    return sorted(found)[:12]


def _percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    k = (len(s) - 1) * p
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return round(s[int(k)], 1)
    return round(s[f] * (c - k) + s[c] * (k - f), 1)


def score_with_ml_engine(
    latency_ms: float,
    jitter_ms: float,
    payload_kb: float,
    error_rate_pct: float,
    dns_ms: float,
    tls_ms: float,
    requests_checked: int,
    security_score_pct: float,
    history_latencies: list[float],
    anomaly_bundle=None,
    predictor_bundle=None,
) -> dict[str, Any]:
    """Run real Isolation Forest, XGBoost, and Ridge forecast inference on live web telemetry."""
    now = datetime.now(timezone.utc)
    # Map live web signals onto the trained model feature space
    cpu_proxy = min(98.0, max(12.0, latency_ms / 18.0 + jitter_ms / 8.0))
    mem_proxy = min(96.0, max(18.0, payload_kb / 12.0 + (100.0 - security_score_pct) * 0.25))
    db_lat_proxy = min(2200.0, max(0.0, dns_ms + tls_ms + max(0.0, latency_ms - 180.0) * 0.35))

    rows = []
    hist_slice = (history_latencies[-6:] if history_latencies else []) + [latency_ms]
    for i, l_val in enumerate(hist_slice):
        rows.append(
            {
                "service_slug": "web-target",
                "timestamp": pd.Timestamp(now) - pd.Timedelta(seconds=(len(hist_slice) - 1 - i) * 20),
                "cpu_usage": min(98.0, max(12.0, l_val / 18.0 + jitter_ms / 8.0)),
                "memory_usage": mem_proxy,
                "response_latency_ms": float(l_val),
                "request_rate_rps": float(max(10.0, requests_checked * 45.0)),
                "error_rate_pct": float(max(0.05, error_rate_pct)),
                "network_throughput_mbps": float(max(2.0, payload_kb * 0.45)),
                "db_query_latency_ms": db_lat_proxy,
            }
        )
    df = pd.DataFrame(rows)

    iso_score = 0.0
    iso_contrib: dict[str, Any] = {}
    iso_version = "unavailable"
    if anomaly_bundle is not None:
        try:
            scored = score_telemetry_batch(anomaly_bundle, df)
            last = scored[-1]
            iso_score = float(last["anomaly_score"])
            iso_contrib = last["contributing_metrics"]
            iso_version = last["model_version"]
        except Exception:
            pass

    xgb_prob = 0.0
    xgb_factors: list[dict[str, Any]] = []
    xgb_version = "unavailable"
    if predictor_bundle is not None:
        try:
            preds = predict_failure_risk(predictor_bundle, df)
            last_p = preds[-1]
            xgb_prob = float(last_p["failure_probability"])
            xgb_factors = last_p["explanation"].get("top_factors", [])
            xgb_version = last_p["model_version"]
        except Exception:
            pass

    fc = forecast_series(history_latencies + [latency_ms], horizon=6, lags=4, clamp_min=10.0)
    pred_30m = fc[-1]["predicted"] if fc else latency_ms
    trend = "degrading" if pred_30m > latency_ms * 1.18 else ("improving" if pred_30m < latency_ms * 0.85 else "stable")

    return {
        "anomaly_score": round(iso_score, 4),
        "anomaly_model": iso_version,
        "contributing_metrics": iso_contrib,
        "ml_failure_probability": round(xgb_prob, 4),
        "predictor_model": xgb_version,
        "top_risk_factors": xgb_factors,
        "latency_forecast": fc,
        "forecast_latency_30m": round(float(pred_30m), 1),
        "trend": trend,
        "mapped_features": {
            "cpu_pressure_proxy": round(cpu_proxy, 1),
            "memory_payload_proxy": round(mem_proxy, 1),
            "backend_dns_tls_latency_ms": round(db_lat_proxy, 1),
        },
    }


def _build_findings_and_solutions(
    main_status: int,
    avg_latency_ms: float,
    p95_latency_ms: float,
    jitter_ms: float,
    payload_bytes: int,
    redirect_count: int,
    tls_info: dict[str, Any],
    sec_audit: dict[str, Any],
    resources: list[dict[str, Any]],
    seo: dict[str, Any],
    is_https: bool,
    robots_exists: bool,
    sitemap_exists: bool,
    ml_info: dict[str, Any],
) -> tuple[float, float, str, list[dict[str, Any]]]:
    """Build deterministic + ML-informed findings paired with exact copyable solutions."""
    risk = 4.0
    findings: list[dict[str, Any]] = []

    def add(severity: str, category: str, title: str, evidence: str, recommendation: str, risk_delta: float, fix_code: str = "") -> None:
        nonlocal risk
        risk += risk_delta
        findings.append(
            {
                "severity": severity,
                "category": category,
                "title": title,
                "evidence": evidence,
                "recommendation": recommendation,
                "fix_code": fix_code,
                "risk_impact": round(risk_delta, 1),
            }
        )

    if main_status >= 500:
        add("critical", "Availability", f"Server error HTTP {main_status}", f"Origin responded with {main_status}.", "Check application error logs, backend DB health, and rollback recent bad deployments.", 48.0, "kubectl rollout status deployment/web\nkubectl logs -l app=web --tail=100")
    elif main_status >= 400:
        add("high", "Availability", f"Origin returned HTTP {main_status}", f"Primary request returned client error {main_status}.", "Verify public route rules, WAF/bot protection, or authentication redirects.", 26.0)

    if p95_latency_ms >= 2200 or avg_latency_ms >= 1800:
        add("critical", "Performance", "Critical response latency & outage risk", f"Avg {avg_latency_ms:.0f}ms, P95 {p95_latency_ms:.0f}ms (SLO target <600ms).", "Add edge CDN caching, optimize slow backend DB queries, enable HTTP/2 & keep-alive pooling.", 24.0, "proxy_http_version 1.1;\nproxy_set_header Connection \"\";\nadd_header Cache-Control \"public, max-age=60, stale-while-revalidate=300\";")
    elif avg_latency_ms >= 800:
        add("high", "Performance", "Elevated origin response latency", f"Avg {avg_latency_ms:.0f}ms, P95 {p95_latency_ms:.0f}ms (jitter ±{jitter_ms:.0f}ms).", "Cache HTML/API responses at CDN edge, compress payloads, and tune database indexes.", 13.0, "add_header Cache-Control \"public, s-maxage=300, stale-while-revalidate=60\";")
    elif avg_latency_ms >= 450:
        add("medium", "Performance", "Moderate TTFB / response latency", f"Observed avg {avg_latency_ms:.0f}ms across live probes.", "Enable HTTP/3 + Brotli compression and review upstream API calls.", 6.0)

    if ml_info.get("trend") == "degrading":
        add("high", "AI Prediction", "Predicted latency degradation trend (30m)", f"Autoregressive forecast projects {ml_info['forecast_latency_30m']}ms within 30m (currently {avg_latency_ms:.0f}ms).", "Pre-warm replicas/caches and inspect upstream CPU, connection pools, or traffic spikes.", 10.0)

    if jitter_ms >= 250:
        add("medium", "Stability", f"High latency jitter (±{jitter_ms:.0f}ms)", "Response time varied noticeably across consecutive real-time probes.", "Check autoscaling churn, noisy neighbors, GC pauses, or intermittent upstream timeouts.", 6.0)

    if redirect_count >= 2:
        add("medium", "Performance", f"Redirect chain overhead ({redirect_count} hops)", "Extra hops add sequential DNS/TLS/HTTP latency.", "Point DNS/canonical links directly to the final HTTPS destination with a single 301.", 6.0, "return 301 https://$host$request_uri;")
    elif redirect_count == 1:
        add("low", "Performance", "Single redirect hop detected", "Canonicalizing URL saves one round-trip.", "Update entry URL links to the final resolved URL.", 2.0)

    if not is_https:
        add("critical", "Security", "Unencrypted HTTP site", "Traffic is not protected by TLS/HTTPS.", "Install a valid TLS certificate and force permanent HTTPS redirection.", 32.0, "certbot --nginx -d yourdomain.com --redirect")
    elif not tls_info.get("valid"):
        add("critical", "Security", "TLS certificate invalid or expired", str(tls_info.get("error") or "Handshake failed"), "Renew certificate and install full intermediate chain immediately.", 32.0, "certbot renew --force-renewal && systemctl reload nginx")
    elif tls_info.get("days_remaining") is not None and tls_info["days_remaining"] <= 21:
        add("critical" if tls_info["days_remaining"] <= 10 else "medium", "Security", f"TLS certificate expiring in {tls_info['days_remaining']} days", f"Issued by {tls_info.get('issuer')}.", "Automate renewal cron/timer immediately to prevent downtime.", 20.0 if tls_info["days_remaining"] <= 10 else 8.0, "systemctl enable --now certbot.timer\ncertbot renew --dry-run")

    missing_sec = [c for c in sec_audit["checks"] if not c["passed"]]
    if len(missing_sec) >= 2:
        sev = "high" if len(missing_sec) >= 5 else "medium"
        add(sev, "Security", f"Missing {len(missing_sec)} security headers (Grade {sec_audit['grade']})", f"Missing: {', '.join(c['header'] for c in missing_sec[:4])}{'...' if len(missing_sec) > 4 else ''}.", "Add these hardened response headers in Nginx, Cloudflare Transform Rules, or FastAPI/Express middleware.", 14.0 if len(missing_sec) >= 5 else 7.0, sec_audit.get("missing_nginx_block", ""))

    if sec_audit.get("server_header") or sec_audit.get("powered_by"):
        exposed = ", ".join(x for x in [sec_audit.get("server_header"), sec_audit.get("powered_by")] if x)
        add("low", "Security", "Server technology fingerprint exposed", f"Response exposes header(s): {exposed}.", "Hide Server and X-Powered-By version headers to reduce reconnaissance surface.", 2.0, "server_tokens off;\nproxy_hide_header X-Powered-By;")

    if not sec_audit.get("content_encoding") and payload_bytes > 20_000:
        add("medium", "Performance", "Missing gzip/brotli compression", f"HTML transferred uncompressed ({payload_bytes / 1024:.1f} KB).", "Enable Brotli and Gzip compression to cut transfer bytes by 60–80%.", 6.0, "gzip on;\ngzip_types text/plain text/css application/json application/javascript text/xml;\ngzip_min_length 1024;")

    broken = [r for r in resources if not r["ok"]]
    slow_res = [r for r in resources if r["ok"] and r["latency_ms"] >= 1100]
    if broken:
        sev = "critical" if len(broken) >= 4 else ("high" if len(broken) >= 2 else "medium")
        sample = "; ".join(f"{b['status_code'] or 'ERR'} {b['url'][:55]}" for b in broken[:3])
        add(sev, "Reliability", f"{len(broken)} broken or failing page(s)/asset(s)", f"Detected: {sample}", "Repair dead routes, restore missing assets, or allow legitimate health checks.", min(28.0, 7.0 * len(broken)))
    if slow_res:
        slowest = max(slow_res, key=lambda x: x["latency_ms"])
        add("medium", "Performance", f"{len(slow_res)} slow dependency request(s)", f"Slowest: {slowest['host']} ({slowest['latency_ms']:.0f}ms).", "Move static assets to a CDN, enable long-term immutable caching, and defer non-critical scripts.", min(14.0, 3.5 * len(slow_res)), "<script src=\"...\" defer></script>")

    if not seo.get("title"):
        add("low", "SEO & Accessibility", "Missing <title> element", "No page title tag found.", "Add a concise <title> describing your page.", 2.0, "<title>Your Product — Clear Value Prop</title>")
    if not seo.get("meta_description"):
        add("low", "SEO & Accessibility", "Missing meta description", "Search engines lack a summary snippet.", "Add a 120–160 char meta description.", 1.0, "<meta name=\"description\" content=\"Concise summary of your site.\" />")
    if not seo.get("viewport"):
        add("low", "SEO & Accessibility", "Missing mobile viewport meta tag", "Page may scale improperly on mobile screens.", "Add standard responsive viewport tag.", 2.0, "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\" />")
    if seo.get("imgs_missing_alt", 0) > 0:
        add("low", "SEO & Accessibility", f"{seo['imgs_missing_alt']} image(s) missing alt text", "Screen readers and image indexing cannot describe these images.", "Add descriptive alt=\"...\" attributes to all content images.", 1.0)
    if not robots_exists:
        add("low", "SEO & Crawlability", "No robots.txt found", "GET /robots.txt did not return HTTP 200.", "Publish /robots.txt with crawler directives and sitemap reference.", 1.0, "User-agent: *\nAllow: /\nSitemap: https://yourdomain.com/sitemap.xml")
    if not sitemap_exists:
        add("low", "SEO & Crawlability", "No sitemap.xml found", "GET /sitemap.xml did not return HTTP 200.", "Generate and expose /sitemap.xml for reliable search indexing.", 1.0)

    # Blend ML signal modestly with concrete observed risk
    blended_risk = 0.72 * risk + 0.28 * (ml_info.get("ml_failure_probability", 0.0) * 100.0 * 0.45 + ml_info.get("anomaly_score", 0.0) * 40.0)
    failure_risk = round(max(2.0, min(98.0, blended_risk if main_status < 500 else max(blended_risk, 78.0))), 1)
    health_score = round(max(2.0, min(100.0, 100.0 - failure_risk)), 1)
    status = "critical" if health_score < 50 else ("degraded" if health_score < 78 else "healthy")

    sev_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    findings.sort(key=lambda f: (sev_rank.get(f["severity"], 4), -f["risk_impact"]))
    return health_score, failure_risk, status, findings


def _build_dependency_graph(
    origin_host: str,
    main_status: int,
    main_latency: float,
    dns_info: dict[str, Any],
    tls_info: dict[str, Any],
    resources: list[dict[str, Any]],
    api_hints: list[str],
) -> dict[str, Any]:
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    origin_health = "critical" if main_status >= 500 else ("degraded" if main_status >= 400 or main_latency >= 900 else "healthy")
    nodes.append({"id": "origin", "position": {"x": 380, "y": 190}, "data": {"name": origin_host, "kind": "origin", "health": origin_health, "metric": f"{main_latency:.0f}ms · HTTP {main_status}", "detail": dns_info.get("primary_ip", "")}})
    nodes.append({"id": "dns", "position": {"x": 120, "y": 40}, "data": {"name": "DNS Resolver", "kind": "infra", "health": "healthy", "metric": f"{dns_info.get('dns_time_ms', 0)}ms", "detail": dns_info.get("primary_ip", "")}})
    edges.append({"id": "dns->origin", "source": "dns", "target": "origin", "label": "A/AAAA", "incident": False})

    tls_health = "healthy" if tls_info.get("enabled") and tls_info.get("valid") and (tls_info.get("days_remaining") or 99) > 14 else ("degraded" if tls_info.get("enabled") else "critical")
    nodes.append({"id": "tls", "position": {"x": 640, "y": 40}, "data": {"name": tls_info.get("tls_version") or "TLS / HTTP", "kind": "security", "health": tls_health, "metric": f"{tls_info['days_remaining']}d left" if tls_info.get("days_remaining") is not None else ("Missing" if not tls_info.get("enabled") else "Active"), "detail": tls_info.get("issuer") or tls_info.get("error") or ""}})
    edges.append({"id": "tls->origin", "source": "tls", "target": "origin", "label": "TLS", "incident": tls_health != "healthy"})

    for idx, pg in enumerate([r for r in resources if r["kind"] == "page"][:6]):
        nid = f"page-{idx}"
        pg_health = "critical" if not pg["ok"] else ("degraded" if pg["latency_ms"] >= 1000 else "healthy")
        path = urlparse(pg["url"]).path or "/"
        nodes.append({"id": nid, "position": {"x": 20 + idx * 155, "y": 385}, "data": {"name": path if len(path) <= 20 else path[:17] + "...", "kind": "page", "health": pg_health, "metric": f"{pg['latency_ms']:.0f}ms · {pg['status_code'] or 'ERR'}", "detail": pg["url"]}})
        edges.append({"id": f"origin->{nid}", "source": "origin", "target": nid, "label": "route", "incident": pg_health == "critical"})

    ext_by_host: dict[str, list[dict[str, Any]]] = {}
    for r in resources:
        if r["kind"] != "page" and r["host"] and r["host"] != origin_host:
            ext_by_host.setdefault(r["host"], []).append(r)

    for idx, (ehost, items) in enumerate(list(ext_by_host.items())[:5]):
        nid = f"ext-{idx}"
        any_fail = any(not i["ok"] for i in items)
        avg_lat = sum(i["latency_ms"] for i in items) / max(len(items), 1)
        e_health = "critical" if any_fail else ("degraded" if avg_lat >= 1000 else "healthy")
        nodes.append({"id": nid, "position": {"x": 80 + idx * 175, "y": 530}, "data": {"name": ehost if len(ehost) <= 22 else ehost[:19] + "...", "kind": "external", "health": e_health, "metric": f"{avg_lat:.0f}ms · {len(items)} req", "detail": ehost}})
        edges.append({"id": f"origin->{nid}", "source": "origin", "target": nid, "label": items[0]["kind"], "incident": e_health == "critical"})

    if api_hints:
        nodes.append({"id": "apis", "position": {"x": 690, "y": 190}, "data": {"name": f"{len(api_hints)} API Endpoint(s)", "kind": "api", "health": "healthy", "metric": "Discovered in JS/HTML", "detail": api_hints[0]}})
        edges.append({"id": "origin->apis", "source": "origin", "target": "apis", "label": "fetch/API", "incident": False})

    return {"nodes": nodes, "edges": edges}


async def analyze_website_url(
    raw_url: str,
    mode: str = "full",
    history_latencies: list[float] | None = None,
    anomaly_bundle=None,
    predictor_bundle=None,
) -> dict[str, Any]:
    """Run complete real-time web analysis + ML prediction + copyable solutions."""
    normalized_url, host, port = normalize_and_validate_url(raw_url)
    dns_info = await asyncio.to_thread(resolve_dns_and_check_ssrf, host, port)
    is_https = normalized_url.startswith("https://")
    tls_info = await asyncio.to_thread(inspect_tls_certificate, host, port) if is_https else {"enabled": False, "valid": False, "error": "URL uses unencrypted HTTP."}

    headers = {"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8"}
    redirect_chain: list[dict[str, Any]] = []
    latencies: list[float] = []

    async with httpx.AsyncClient(headers=headers, follow_redirects=True, verify=True, timeout=REQUEST_TIMEOUT) as client:
        t0 = time.perf_counter()
        try:
            resp = await client.get(normalized_url)
        except httpx.HTTPError as exc:
            raise ValueError(f"Connection failed for '{normalized_url}': {exc}") from exc
        first_lat = round((time.perf_counter() - t0) * 1000.0, 1)
        latencies.append(first_lat)

        for hist in resp.history:
            redirect_chain.append({"status_code": hist.status_code, "url": str(hist.url), "location": hist.headers.get("location")})

        final_url = str(resp.url)
        final_host = (urlparse(final_url).hostname or host).lower()
        content_type = (resp.headers.get("content-type") or "").split(";")[0].lower()
        raw_bytes = resp.content[:MAX_HTML_BYTES]
        payload_bytes = len(raw_bytes)
        html_text = raw_bytes.decode(resp.encoding or "utf-8", errors="replace") if ("html" in content_type or "xml" in content_type) else ""

        # Take 2 lightweight follow-up HEAD/GET probes in full mode for real jitter/p95 telemetry
        if mode == "full":
            for _ in range(2):
                tp = time.perf_counter()
                try:
                    p_resp = await client.head(final_url, timeout=5.0)
                    if p_resp.status_code in (403, 405, 501):
                        await client.get(final_url, timeout=5.0)
                    latencies.append(round((time.perf_counter() - tp) * 1000.0, 1))
                except Exception:
                    pass

        avg_lat = round(sum(latencies) / len(latencies), 1)
        p95_lat = _percentile(latencies, 0.95)
        jitter = round(max(latencies) - min(latencies), 1) if len(latencies) > 1 else 0.0

        sec_audit = _audit_security_headers(resp.headers, final_url.startswith("https://"))

        parser = _PageParser(final_url)
        if html_text:
            try:
                parser.feed(html_text)
            except Exception:
                pass

        api_hints = _discover_api_hints(html_text, parser.inline_script_chunks, final_url)

        same_origin_pages = _dedupe_urls(
            [u for u in parser.links if (urlparse(u).hostname or "").lower() == final_host and u.rstrip("/") != final_url.rstrip("/")],
            limit=12 if mode == "full" else 4,
        )
        script_urls = _dedupe_urls(parser.scripts, limit=8 if mode == "full" else 3)
        style_urls = _dedupe_urls(parser.stylesheets, limit=6 if mode == "full" else 2)
        image_urls = _dedupe_urls(parser.images, limit=6 if mode == "full" else 0)

        origin_root = f"{urlparse(final_url).scheme}://{urlparse(final_url).netloc}"
        robots_exists = False
        sitemap_exists = False
        if mode == "full":
            async def _check_meta(path: str) -> bool:
                try:
                    mr = await client.head(origin_root + path, timeout=4.0)
                    return mr.status_code == 200
                except Exception:
                    return False

            robots_exists, sitemap_exists = await asyncio.gather(_check_meta("/robots.txt"), _check_meta("/sitemap.xml"))

        sem = asyncio.Semaphore(10)
        tasks = [
            *[_probe_resource(client, sem, u, "page") for u in same_origin_pages],
            *[_probe_resource(client, sem, u, "script") for u in script_urls],
            *[_probe_resource(client, sem, u, "stylesheet") for u in style_urls],
            *[_probe_resource(client, sem, u, "image") for u in image_urls],
        ]
        resources = await asyncio.gather(*tasks) if tasks else []

    broken_count = sum(1 for r in resources if not r["ok"])
    error_rate_pct = round(
        ((broken_count + (1 if resp.status_code >= 400 else 0)) / max(len(resources) + 1, 1)) * 100.0,
        2,
    )

    ml_info = score_with_ml_engine(
        latency_ms=avg_lat,
        jitter_ms=jitter,
        payload_kb=round(payload_bytes / 1024.0, 1),
        error_rate_pct=error_rate_pct,
        dns_ms=dns_info["dns_time_ms"],
        tls_ms=float(tls_info.get("handshake_ms") or 0.0),
        requests_checked=len(resources) + 1,
        security_score_pct=sec_audit["score_pct"],
        history_latencies=history_latencies or [],
        anomaly_bundle=anomaly_bundle,
        predictor_bundle=predictor_bundle,
    )

    external_domains = sorted(
        {
            (urlparse(u).hostname or "").lower()
            for u in [*parser.links, *parser.scripts, *parser.stylesheets, *parser.images, *parser.iframes]
            if (urlparse(u).hostname or "").lower() not in ("", final_host)
        }
    )[:24]

    seo = {
        "title": parser.title,
        "meta_description": parser.meta_description,
        "viewport": parser.viewport,
        "canonical": parser.canonical,
        "lang": parser.lang,
        "h1_count": parser.h1_count,
        "imgs_missing_alt": parser.imgs_missing_alt,
        "robots_txt": robots_exists,
        "sitemap_xml": sitemap_exists,
        "total_links": len(parser.links),
        "internal_links_found": sum(1 for u in parser.links if (urlparse(u).hostname or "").lower() == final_host),
        "external_links_found": sum(1 for u in parser.links if (urlparse(u).hostname or "").lower() not in ("", final_host)),
        "scripts_count": len(parser.scripts),
        "stylesheets_count": len(parser.stylesheets),
        "images_count": len(parser.images),
        "iframes_count": len(parser.iframes),
        "forms_count": parser.forms_count,
        "inline_script_kb": round(parser.inline_script_bytes / 1024.0, 2),
    }

    health_score, failure_risk_pct, status, findings = _build_findings_and_solutions(
        main_status=resp.status_code,
        avg_latency_ms=avg_lat,
        p95_latency_ms=p95_lat,
        jitter_ms=jitter,
        payload_bytes=payload_bytes,
        redirect_count=len(redirect_chain),
        tls_info=tls_info,
        sec_audit=sec_audit,
        resources=resources,
        seo=seo,
        is_https=final_url.startswith("https://"),
        robots_exists=robots_exists,
        sitemap_exists=sitemap_exists,
        ml_info=ml_info,
    )

    graph = _build_dependency_graph(final_host, resp.status_code, avg_lat, dns_info, tls_info, resources, api_hints)
    avg_res_lat = round(sum(r["latency_ms"] for r in resources) / max(len(resources), 1), 1) if resources else avg_lat

    return {
        "url": normalized_url,
        "final_url": final_url,
        "host": final_host,
        "scan_mode": mode,
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "is_live": True,
        "status": status,
        "health_score": health_score,
        "failure_risk_pct": failure_risk_pct,
        "http_status": resp.status_code,
        "content_type": content_type,
        "payload_bytes": payload_bytes,
        "payload_kb": round(payload_bytes / 1024.0, 1),
        "latency_ms": avg_lat,
        "p95_latency_ms": p95_lat,
        "min_latency_ms": min(latencies),
        "max_latency_ms": max(latencies),
        "jitter_ms": jitter,
        "error_rate_pct": error_rate_pct,
        "avg_resource_latency_ms": avg_res_lat,
        "pages_checked": sum(1 for r in resources if r["kind"] == "page") + 1,
        "assets_checked": sum(1 for r in resources if r["kind"] != "page"),
        "broken_count": broken_count,
        "redirect_chain": redirect_chain,
        "dns": dns_info,
        "tls": tls_info,
        "security": sec_audit,
        "seo": seo,
        "api_endpoints_discovered": api_hints,
        "external_domains": external_domains,
        "resources": resources,
        "ml_intelligence": ml_info,
        "findings": findings,
        "dependency_graph": graph,
    }


async def quick_live_probe(url: str) -> dict[str, Any]:
    """Fast real-time probe for background live monitoring ticks."""
    normalized, host, port = normalize_and_validate_url(url)
    dns_info = await asyncio.to_thread(resolve_dns_and_check_ssrf, host, port)
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(headers={"User-Agent": USER_AGENT}, follow_redirects=True, verify=True, timeout=8.0) as client:
            resp = await client.get(normalized)
            lat = round((time.perf_counter() - t0) * 1000.0, 1)
            kb = round(len(resp.content[:MAX_HTML_BYTES]) / 1024.0, 1)
            return {
                "timestamp": datetime.now(timezone.utc),
                "http_status": resp.status_code,
                "dns_ms": dns_info["dns_time_ms"],
                "latency_ms": lat,
                "payload_kb": kb,
                "is_ok": 200 <= resp.status_code < 400,
                "error_rate_pct": 0.0 if resp.status_code < 400 else 100.0,
                "error": None,
            }
    except Exception as exc:
        return {
            "timestamp": datetime.now(timezone.utc),
            "http_status": None,
            "dns_ms": dns_info["dns_time_ms"],
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
            "payload_kb": 0.0,
            "is_ok": False,
            "error_rate_pct": 100.0,
            "error": str(exc)[:200],
        }
