"""CASCADEIQ AI — Telemetry, Log, Trace & Cascading Failure Simulator.

Generates realistic multi-service software telemetry for Development, Staging,
and Production environments, including labeled historical AIOps datasets and
live cascading failure scenarios. All generated records are explicitly tagged
as simulated data (`is_simulated=True`).
"""
from __future__ import annotations

import math
import random
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
import pandas as pd

# Service topology definition (directed edges: upstream -> downstream caller impact)
# Edge (a, b) means service `a` depends on service `b` (i.e. `a` calls `b`).
# So failure in `b` propagates upstream to callers `a`.
DEFAULT_SERVICES: list[dict[str, Any]] = [
    {
        "slug": "api-gateway",
        "name": "API Gateway",
        "category": "edge",
        "tier": 1,
        "owner": "Platform Edge",
        "region": "us-east-1",
        "version": "v4.12.2",
        "description": "Public ingress proxy handling TLS termination, routing, rate limits, and edge auth forwarding.",
        "baseline": {"cpu": 34.0, "memory": 48.0, "latency": 42.0, "rps": 1820.0, "error_rate": 0.18, "network": 148.0, "db_latency": 0.0, "uptime": 99.98},
    },
    {
        "slug": "web-bff",
        "name": "Web BFF",
        "category": "gateway",
        "tier": 1,
        "owner": "Experience Eng",
        "region": "us-east-1",
        "version": "v3.8.0",
        "description": "Backend-for-Frontend aggregation service composing storefront, cart, and order responses.",
        "baseline": {"cpu": 41.0, "memory": 55.0, "latency": 68.0, "rps": 1240.0, "error_rate": 0.24, "network": 112.0, "db_latency": 4.2, "uptime": 99.95},
    },
    {
        "slug": "auth-service",
        "name": "Auth Service",
        "category": "security",
        "tier": 1,
        "owner": "Identity",
        "region": "us-east-1",
        "version": "v2.19.4",
        "description": "OAuth2/OIDC token issuance, RBAC evaluation, and session introspection service.",
        "baseline": {"cpu": 29.0, "memory": 44.0, "latency": 28.0, "rps": 1650.0, "error_rate": 0.09, "network": 64.0, "db_latency": 6.5, "uptime": 99.99},
    },
    {
        "slug": "order-service",
        "name": "Order Service",
        "category": "core",
        "tier": 1,
        "owner": "Commerce Core",
        "region": "us-east-1",
        "version": "v5.3.1",
        "description": "Orchestrates order creation, idempotency, state transitions, and payment coordination.",
        "baseline": {"cpu": 46.0, "memory": 58.0, "latency": 96.0, "rps": 680.0, "error_rate": 0.31, "network": 84.0, "db_latency": 18.4, "uptime": 99.94},
    },
    {
        "slug": "payment-service",
        "name": "Payment Service",
        "category": "core",
        "tier": 1,
        "owner": "Payments",
        "region": "us-east-1",
        "version": "v4.7.0",
        "description": "Handles card authorization, ledger postings, webhook reconciliation, and retry orchestration.",
        "baseline": {"cpu": 39.0, "memory": 52.0, "latency": 118.0, "rps": 420.0, "error_rate": 0.22, "network": 56.0, "db_latency": 24.0, "uptime": 99.96},
    },
    {
        "slug": "inventory-service",
        "name": "Inventory Service",
        "category": "core",
        "tier": 2,
        "owner": "Fulfillment",
        "region": "us-east-1",
        "version": "v2.11.8",
        "description": "Tracks SKU reservations, warehouse allocations, and optimistic stock locking.",
        "baseline": {"cpu": 32.0, "memory": 49.0, "latency": 54.0, "rps": 540.0, "error_rate": 0.14, "network": 48.0, "db_latency": 14.5, "uptime": 99.97},
    },
    {
        "slug": "notification-service",
        "name": "Notification Service",
        "category": "async",
        "tier": 3,
        "owner": "Messaging",
        "region": "us-east-1",
        "version": "v1.15.2",
        "description": "Dispatches email, SMS, and webhook alerts from order and payment events.",
        "baseline": {"cpu": 22.0, "memory": 38.0, "latency": 44.0, "rps": 310.0, "error_rate": 0.28, "network": 38.0, "db_latency": 8.0, "uptime": 99.93},
    },
    {
        "slug": "analytics-pipeline",
        "name": "Analytics Pipeline",
        "category": "data",
        "tier": 3,
        "owner": "Data Platform",
        "region": "us-east-1",
        "version": "v3.1.0",
        "description": "Stream consumer aggregating checkout funnels, SLO telemetry, and fraud features.",
        "baseline": {"cpu": 51.0, "memory": 64.0, "latency": 76.0, "rps": 890.0, "error_rate": 0.19, "network": 132.0, "db_latency": 21.0, "uptime": 99.91},
    },
    {
        "slug": "redis-cache",
        "name": "Redis Session Cache",
        "category": "cache",
        "tier": 1,
        "owner": "Infrastructure",
        "region": "us-east-1",
        "version": "7.2.4",
        "description": "In-memory cluster backing auth sessions, hot catalog keys, and distributed rate limits.",
        "baseline": {"cpu": 27.0, "memory": 61.0, "latency": 3.4, "rps": 4850.0, "error_rate": 0.04, "network": 210.0, "db_latency": 0.8, "uptime": 99.99},
    },
    {
        "slug": "postgres-primary",
        "name": "PostgreSQL Primary",
        "category": "database",
        "tier": 1,
        "owner": "Data Reliability",
        "region": "us-east-1",
        "version": "16.3",
        "description": "Primary transactional OLTP database storing orders, payment ledgers, and inventory locks.",
        "baseline": {"cpu": 44.0, "memory": 71.0, "latency": 16.0, "rps": 2640.0, "error_rate": 0.07, "network": 184.0, "db_latency": 16.0, "uptime": 99.98},
    },
]

# Directed dependencies: caller -> callee (caller depends on callee)
DEFAULT_DEPENDENCIES: list[dict[str, Any]] = [
    {"source": "api-gateway", "target": "web-bff", "protocol": "HTTPS", "weight": 0.92, "criticality": "high"},
    {"source": "api-gateway", "target": "auth-service", "protocol": "gRPC", "weight": 0.98, "criticality": "critical"},
    {"source": "web-bff", "target": "order-service", "protocol": "gRPC", "weight": 0.88, "criticality": "critical"},
    {"source": "web-bff", "target": "inventory-service", "protocol": "HTTPS", "weight": 0.65, "criticality": "medium"},
    {"source": "web-bff", "target": "redis-cache", "protocol": "RESP", "weight": 0.72, "criticality": "high"},
    {"source": "auth-service", "target": "redis-cache", "protocol": "RESP", "weight": 0.95, "criticality": "critical"},
    {"source": "auth-service", "target": "postgres-primary", "protocol": "TCP/PG", "weight": 0.58, "criticality": "medium"},
    {"source": "order-service", "target": "payment-service", "protocol": "gRPC", "weight": 0.96, "criticality": "critical"},
    {"source": "order-service", "target": "inventory-service", "protocol": "gRPC", "weight": 0.82, "criticality": "high"},
    {"source": "order-service", "target": "notification-service", "protocol": "AMQP", "weight": 0.35, "criticality": "low"},
    {"source": "order-service", "target": "postgres-primary", "protocol": "TCP/PG", "weight": 0.94, "criticality": "critical"},
    {"source": "payment-service", "target": "postgres-primary", "protocol": "TCP/PG", "weight": 0.98, "criticality": "critical"},
    {"source": "payment-service", "target": "redis-cache", "protocol": "RESP", "weight": 0.54, "criticality": "medium"},
    {"source": "payment-service", "target": "notification-service", "protocol": "AMQP", "weight": 0.30, "criticality": "low"},
    {"source": "inventory-service", "target": "postgres-primary", "protocol": "TCP/PG", "weight": 0.86, "criticality": "high"},
    {"source": "analytics-pipeline", "target": "order-service", "protocol": "Kafka", "weight": 0.62, "criticality": "medium"},
    {"source": "analytics-pipeline", "target": "postgres-primary", "protocol": "TCP/PG", "weight": 0.52, "criticality": "medium"},
]

ENV_MULTIPLIERS: dict[str, dict[str, float]] = {
    "production": {"rps": 1.0, "cpu": 1.0, "latency": 1.0, "error_rate": 1.0},
    "staging": {"rps": 0.42, "cpu": 0.72, "latency": 0.88, "error_rate": 1.25},
    "development": {"rps": 0.16, "cpu": 0.48, "latency": 0.79, "error_rate": 1.65},
}

SCENARIO_PROFILES: dict[str, dict[str, Any]] = {
    "normal": {
        "label": "Nominal Operations",
        "root_service": None,
        "description": "Balanced traffic with mild diurnal variation and no cascading fault injection.",
    },
    "db_latency_cascade": {
        "label": "Database Latency Cascade",
        "root_service": "postgres-primary",
        "description": "PostgreSQL I/O contention slows Payment Service, backs up Order Service threads, and degrades API Gateway & Web BFF.",
        "impacts": {
            "postgres-primary": {"lag": 0, "cpu": 1.95, "memory": 1.22, "latency": 6.8, "rps": 0.86, "error_rate": 9.5, "db_latency": 7.4, "network": 1.45},
            "payment-service": {"lag": 2, "cpu": 1.72, "memory": 1.31, "latency": 5.2, "rps": 0.74, "error_rate": 14.0, "db_latency": 6.1, "network": 1.28},
            "order-service": {"lag": 4, "cpu": 1.64, "memory": 1.35, "latency": 4.4, "rps": 0.68, "error_rate": 12.2, "db_latency": 5.4, "network": 1.19},
            "inventory-service": {"lag": 4, "cpu": 1.38, "memory": 1.16, "latency": 2.9, "rps": 0.88, "error_rate": 5.2, "db_latency": 3.8, "network": 1.12},
            "web-bff": {"lag": 6, "cpu": 1.45, "memory": 1.20, "latency": 3.6, "rps": 0.79, "error_rate": 8.4, "db_latency": 2.1, "network": 1.22},
            "api-gateway": {"lag": 7, "cpu": 1.32, "memory": 1.14, "latency": 2.8, "rps": 0.83, "error_rate": 6.1, "db_latency": 1.0, "network": 1.18},
            "analytics-pipeline": {"lag": 8, "cpu": 1.26, "memory": 1.12, "latency": 2.2, "rps": 0.76, "error_rate": 3.4, "db_latency": 2.5, "network": 0.92},
        },
    },
    "cache_eviction_storm": {
        "label": "Redis Cache Eviction Storm",
        "root_service": "redis-cache",
        "description": "Redis memory pressure triggers key evictions, flooding Auth Service and PostgreSQL with cache misses.",
        "impacts": {
            "redis-cache": {"lag": 0, "cpu": 2.6, "memory": 1.56, "latency": 14.0, "rps": 0.71, "error_rate": 24.0, "db_latency": 9.0, "network": 1.7},
            "auth-service": {"lag": 2, "cpu": 2.1, "memory": 1.38, "latency": 5.6, "rps": 0.78, "error_rate": 16.5, "db_latency": 4.2, "network": 1.5},
            "api-gateway": {"lag": 4, "cpu": 1.55, "memory": 1.22, "latency": 3.8, "rps": 0.72, "error_rate": 11.2, "db_latency": 1.0, "network": 1.3},
            "postgres-primary": {"lag": 3, "cpu": 1.72, "memory": 1.18, "latency": 3.2, "rps": 1.48, "error_rate": 4.8, "db_latency": 3.6, "network": 1.42},
        },
    },
    "auth_cpu_saturation": {
        "label": "Auth CPU Saturation",
        "root_service": "auth-service",
        "description": "Cryptographic token signing storm saturates Auth Service CPU and increases gateway 503/504 errors.",
        "impacts": {
            "auth-service": {"lag": 0, "cpu": 3.1, "memory": 1.42, "latency": 6.4, "rps": 1.32, "error_rate": 22.0, "db_latency": 2.4, "network": 1.58},
            "api-gateway": {"lag": 2, "cpu": 1.62, "memory": 1.18, "latency": 4.2, "rps": 0.69, "error_rate": 14.5, "db_latency": 1.0, "network": 1.22},
            "web-bff": {"lag": 4, "cpu": 1.34, "memory": 1.12, "latency": 2.9, "rps": 0.78, "error_rate": 7.2, "db_latency": 1.2, "network": 1.08},
        },
    },
}

ERROR_LOG_TEMPLATES: dict[str, list[str]] = {
    "postgres-primary": [
        "pg_stat_activity saturation: active connections at {val}/200 waiting on WAL fsync",
        "slow query detected (duration={lat:.0f}ms): SELECT * FROM payment_ledger WHERE status='PENDING' FOR UPDATE",
        "lock wait timeout approaching on table orders_idx_created_at (queue_depth={val})",
    ],
    "payment-service": [
        "HikariPool connection acquisition timeout after {lat:.0f}ms against postgres-primary",
        "Ledger commit latency breached SLO (>400ms); retry queue backing up ({val} pending)",
        "Upstream timeout posting authorization event for order batch",
    ],
    "order-service": [
        "Circuit breaker half-open for dependency payment-service (error_rate={err:.2f}%)",
        "Order checkout p95 latency degraded to {lat:.0f}ms; thread pool utilization high",
        "Idempotency lock acquisition delayed on postgres-primary",
    ],
    "redis-cache": [
        "OOM eviction policy volatile-lru evicting {val} keys/sec; hit ratio fell below 64%",
        "Command queue latency spike detected ({lat:.1f}ms avg) during background RDB fork",
    ],
    "auth-service": [
        "JWT RS256 verification worker pool saturated (cpu={cpu:.1f}%)",
        "Session cache fallback to postgres-primary elevated query load",
    ],
    "web-bff": [
        "Aggregator partial response triggered: order-service deadline exceeded ({lat:.0f}ms)",
        "HTTP 504 rate climbing on POST /api/checkout",
    ],
    "api-gateway": [
        "Upstream proxy timeout on route /v1/orders/* (latency={lat:.0f}ms)",
        "Ingress retry amplification detected; rate limiter engaged on burst clients",
    ],
    "inventory-service": [
        "Stock lock contention raised query duration to {lat:.0f}ms",
    ],
    "analytics-pipeline": [
        "Consumer lag increasing on topic orders.events (+{val} msgs)",
    ],
    "notification-service": [
        "Webhook delivery queue delayed due to upstream slow ack",
    ],
}

INFO_LOG_TEMPLATES: list[str] = [
    "Health check probe succeeded (200 OK) in {lat:.1f}ms",
    "Autoscaler evaluated steady-state load (cpu={cpu:.1f}%, rps={rps:.0f})",
    "Connection pool warm-up verified; idle connections nominal",
    "Periodic metrics flush completed to telemetry collector",
    "TLS session ticket rotation finished with zero dropped requests",
]


def _clamp(val: float, low: float, high: float) -> float:
    return max(low, min(high, val))


def generate_metric_point(
    service: dict[str, Any],
    timestamp: datetime,
    environment: str = "production",
    scenario: str = "normal",
    step_in_scenario: int = 0,
    rng: random.Random | None = None,
    phase_offset: float = 0.0,
) -> dict[str, Any]:
    """Generate a single realistic telemetry sample for a service."""
    r = rng or random
    base = service["baseline"]
    slug = service["slug"]
    env_m = ENV_MULTIPLIERS.get(environment, ENV_MULTIPLIERS["production"])

    # Smooth diurnal cycle (0..2pi)
    hour_frac = (timestamp.hour + timestamp.minute / 60.0) / 24.0
    diurnal = 1.0 + 0.14 * math.sin(2 * math.pi * (hour_frac - 0.25) + phase_offset)

    cpu = base["cpu"] * env_m["cpu"] * diurnal + r.gauss(0, 2.8)
    memory = base["memory"] * (0.94 + 0.06 * env_m["cpu"]) + r.gauss(0, 1.8) + 2.0 * math.sin(hour_frac * 2 * math.pi)
    latency = base["latency"] * env_m["latency"] * (0.95 + 0.08 * diurnal) + r.gauss(0, max(0.4, base["latency"] * 0.07))
    rps = base["rps"] * env_m["rps"] * diurnal + r.gauss(0, max(8.0, base["rps"] * 0.05))
    error_rate = max(0.01, base["error_rate"] * env_m["error_rate"] + r.gauss(0, max(0.02, base["error_rate"] * 0.22)))
    network = base["network"] * env_m["rps"] * diurnal + r.gauss(0, max(3.0, base["network"] * 0.06))
    db_latency = base["db_latency"] * (0.95 + 0.05 * diurnal) + (r.gauss(0, max(0.2, base["db_latency"] * 0.08)) if base["db_latency"] > 0 else 0.0)
    uptime = base["uptime"]

    # Apply cascading scenario progression
    label_failure_within_horizon = 0
    is_injected_anomaly = False
    if scenario != "normal" and scenario in SCENARIO_PROFILES:
        impact = SCENARIO_PROFILES[scenario].get("impacts", {}).get(slug)
        if impact:
            lag = impact["lag"]
            effective_step = step_in_scenario - lag
            # Smooth S-curve ramp up starting at effective_step >= 0
            if effective_step >= -4:
                # Failure precursor window counts as positive failure risk label
                label_failure_within_horizon = 1
            if effective_step >= 0:
                severity_ramp = _clamp(1.0 - math.exp(-effective_step / 5.5), 0.18, 1.0)
                is_injected_anomaly = severity_ramp > 0.35
                cpu = cpu * (1.0 + (impact["cpu"] - 1.0) * severity_ramp)
                memory = memory * (1.0 + (impact["memory"] - 1.0) * severity_ramp)
                latency = latency * (1.0 + (impact["latency"] - 1.0) * severity_ramp)
                rps = rps * (1.0 + (impact["rps"] - 1.0) * severity_ramp)
                error_rate = error_rate * (1.0 + (impact["error_rate"] - 1.0) * severity_ramp)
                network = network * (1.0 + (impact["network"] - 1.0) * severity_ramp)
                if db_latency > 0:
                    db_latency = db_latency * (1.0 + (impact["db_latency"] - 1.0) * severity_ramp)
                uptime = _clamp(uptime - 1.8 * severity_ramp * (error_rate / 10.0), 91.5, 99.99)
            elif effective_step >= -4:
                # Subtle precursor drift (realistic early warning signal for ML predictor!)
                precursor = (effective_step + 4) / 4.0 * 0.22
                cpu *= 1.0 + precursor * 0.55
                memory *= 1.0 + precursor * 0.25
                latency *= 1.0 + precursor * 0.85
                error_rate *= 1.0 + precursor * 1.4
                if db_latency > 0:
                    db_latency *= 1.0 + precursor * 1.1

    # Random minor transient spike (rare organic noise)
    if scenario == "normal" and r.random() < 0.015:
        spike = r.uniform(1.35, 1.95)
        latency *= spike
        cpu *= r.uniform(1.15, 1.35)
        error_rate *= r.uniform(1.8, 3.2)

    return {
        "service_slug": slug,
        "environment": environment,
        "timestamp": timestamp,
        "cpu_usage": round(_clamp(cpu, 2.0, 99.6), 2),
        "memory_usage": round(_clamp(memory, 10.0, 98.8), 2),
        "response_latency_ms": round(_clamp(latency, 0.8, 4500.0), 2),
        "request_rate_rps": round(_clamp(rps, 5.0, 15000.0), 2),
        "error_rate_pct": round(_clamp(error_rate, 0.01, 48.0), 3),
        "network_throughput_mbps": round(_clamp(network, 1.0, 2500.0), 2),
        "db_query_latency_ms": round(_clamp(db_latency, 0.0, 2800.0), 2),
        "uptime_pct": round(_clamp(uptime, 88.0, 100.0), 3),
        "is_simulated": True,
        "is_anomaly_gt": int(is_injected_anomaly),
        "failure_within_horizon": int(label_failure_within_horizon),
    }


def generate_historical_dataset(
    n_steps: int = 360,
    step_minutes: int = 5,
    environment: str = "production",
    seed: int = 42,
) -> pd.DataFrame:
    """Generate a rich, labeled multi-service historical AIOps dataset.

    Contains normal periods, subtle precursor ramps, and multiple cascading
    failure episodes so Isolation Forest, XGBoost/Random Forest, and time-series
    models can train and evaluate rigorously with temporal splits.
    """
    rng = random.Random(seed)
    now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    start = now - timedelta(minutes=n_steps * step_minutes)

    # Scheduled failure episodes (start_idx, end_idx, scenario_name)
    episodes: list[tuple[int, int, str]] = [
        (int(n_steps * 0.16), int(n_steps * 0.24), "auth_cpu_saturation"),
        (int(n_steps * 0.40), int(n_steps * 0.50), "db_latency_cascade"),
        (int(n_steps * 0.64), int(n_steps * 0.72), "cache_eviction_storm"),
        (int(n_steps * 0.84), int(n_steps * 0.94), "db_latency_cascade"),
    ]

    rows: list[dict[str, Any]] = []
    for step in range(n_steps):
        ts = start + timedelta(minutes=step * step_minutes)
        active_scenario = "normal"
        step_in_scenario = 0
        for s_start, s_end, s_name in episodes:
            if s_start <= step <= s_end:
                active_scenario = s_name
                step_in_scenario = step - s_start
                break

        for idx, svc in enumerate(DEFAULT_SERVICES):
            point = generate_metric_point(
                service=svc,
                timestamp=ts,
                environment=environment,
                scenario=active_scenario,
                step_in_scenario=step_in_scenario,
                rng=rng,
                phase_offset=idx * 0.35,
            )
            point["scenario"] = active_scenario
            rows.append(point)

    df = pd.DataFrame(rows)
    # Introduce a tiny fraction (~0.8%) of realistic missing telemetry values
    # so the preprocessing pipeline actively exercises imputation.
    np_rng = np.random.default_rng(seed)
    for col in ["cpu_usage", "memory_usage", "response_latency_ms", "db_query_latency_ms"]:
        mask = np_rng.random(len(df)) < 0.008
        df.loc[mask, col] = np.nan

    return df


def generate_log_entry(
    service_slug: str,
    metric_point: dict[str, Any],
    environment: str = "production",
    trace_id: str | None = None,
    rng: random.Random | None = None,
) -> dict[str, Any]:
    """Generate a structured application log aligned with telemetry health."""
    r = rng or random
    err = metric_point["error_rate_pct"]
    lat = metric_point["response_latency_ms"]
    cpu = metric_point["cpu_usage"]
    rps = metric_point["request_rate_rps"]

    if err > 4.0 or cpu > 85.0 or metric_point.get("is_anomaly_gt"):
        level = "ERROR" if err > 7.5 or cpu > 90.0 else "WARN"
        templates = ERROR_LOG_TEMPLATES.get(service_slug, ERROR_LOG_TEMPLATES["order-service"])
        msg = r.choice(templates).format(
            val=r.randint(42, 188),
            lat=lat,
            err=err,
            cpu=cpu,
            rps=rps,
        )
    elif err > 1.5 or cpu > 70.0:
        level = "WARN"
        msg = f"Elevated resource pressure observed (cpu={cpu:.1f}%, p95_latency={lat:.0f}ms, err={err:.2f}%)"
    else:
        level = "INFO"
        msg = r.choice(INFO_LOG_TEMPLATES).format(lat=lat, cpu=cpu, rps=rps)

    return {
        "service_slug": service_slug,
        "environment": environment,
        "timestamp": metric_point["timestamp"],
        "level": level,
        "message": msg,
        "trace_id": trace_id or f"tr-{uuid.uuid4().hex[:12]}",
        "metadata_json": {
            "cpu_usage": cpu,
            "latency_ms": lat,
            "error_rate_pct": err,
            "is_simulated": True,
        },
        "is_simulated": True,
    }


def generate_distributed_trace(
    root_service: str = "api-gateway",
    scenario: str = "db_latency_cascade",
    timestamp: datetime | None = None,
    environment: str = "production",
) -> dict[str, Any]:
    """Generate a distributed request trace illustrating latency breakdown across services."""
    ts = timestamp or datetime.now(timezone.utc)
    trace_id = f"tr-{uuid.uuid4().hex[:12]}"
    is_cascade = scenario == "db_latency_cascade"
    is_cache = scenario == "cache_eviction_storm"
    is_auth = scenario == "auth_cpu_saturation"

    spans = [
        {"span_id": "sp-1", "parent_id": None, "service": "api-gateway", "operation": "POST /v1/orders/checkout", "start_ms": 0, "duration_ms": 1480 if is_cascade else (920 if is_auth else 198), "status": "error" if (is_cascade or is_auth) else "ok"},
        {"span_id": "sp-2", "parent_id": "sp-1", "service": "auth-service", "operation": "VerifyJWT", "start_ms": 8, "duration_ms": 640 if is_auth else (310 if is_cache else 24), "status": "error" if (is_auth or is_cache) else "ok"},
        {"span_id": "sp-3", "parent_id": "sp-2", "service": "redis-cache", "operation": "GET session:{id}", "start_ms": 14, "duration_ms": 220 if is_cache else 4, "status": "error" if is_cache else "ok"},
        {"span_id": "sp-4", "parent_id": "sp-1", "service": "web-bff", "operation": "CheckoutAggregator.Submit", "start_ms": 38, "duration_ms": 1390 if is_cascade else 156, "status": "error" if is_cascade else "ok"},
        {"span_id": "sp-5", "parent_id": "sp-4", "service": "order-service", "operation": "OrderWorkflow.Create", "start_ms": 54, "duration_ms": 1240 if is_cascade else 112, "status": "error" if is_cascade else "ok"},
        {"span_id": "sp-6", "parent_id": "sp-5", "service": "inventory-service", "operation": "ReserveSKU", "start_ms": 72, "duration_ms": 185 if is_cascade else 38, "status": "warn" if is_cascade else "ok"},
        {"span_id": "sp-7", "parent_id": "sp-5", "service": "payment-service", "operation": "AuthorizeAndLedger", "start_ms": 96, "duration_ms": 1060 if is_cascade else 64, "status": "error" if is_cascade else "ok"},
        {"span_id": "sp-8", "parent_id": "sp-7", "service": "postgres-primary", "operation": "SQL UPDATE payment_ledger", "start_ms": 118, "duration_ms": 890 if is_cascade else 18, "status": "error" if is_cascade else "ok"},
    ]

    return {
        "trace_id": trace_id,
        "environment": environment,
        "timestamp": ts,
        "root_service": root_service,
        "total_duration_ms": spans[0]["duration_ms"],
        "status": spans[0]["status"],
        "spans": spans,
        "is_simulated": True,
    }
