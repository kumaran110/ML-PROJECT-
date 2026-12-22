"""CASCADEIQ AI — Failure Propagation Intelligence & Root-Cause Ranking Engine.

Represents microservices as a directed dependency graph using NetworkX.
Combines:
  1. Topological dependency centrality & downstream caller blast radius
  2. Temporal anomaly onset precedence (earliest anomalous ancestor/leaf)
  3. Anomaly severity magnitude (Isolation Forest score)
  4. Metric correlation evidence with the affected service

Explicitly labels findings as ranked probabilistic hypotheses rather than
claiming deterministic causal certainty from correlation alone.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import networkx as nx
import numpy as np
from sqlalchemy.orm import Session

from backend.app.models.entities import Anomaly, LogEntry, Prediction, Service, ServiceDependency, Telemetry


def _build_dependency_graph(db: Session) -> tuple[nx.DiGraph, dict[str, Service], dict[int, Service]]:
    """Build directed graph where edge (A -> B) means A depends on B."""
    services = db.query(Service).all()
    by_slug = {s.slug: s for s in services}
    by_id = {s.id: s for s in services}

    g = nx.DiGraph()
    for s in services:
        g.add_node(s.slug, id=s.id, name=s.name, category=s.category, tier=s.tier, status=s.status, owner=s.owner)

    deps = db.query(ServiceDependency).all()
    for d in deps:
        src = by_id.get(d.source_service_id)
        tgt = by_id.get(d.target_service_id)
        if src and tgt:
            g.add_edge(src.slug, tgt.slug, protocol=d.protocol, weight=float(d.weight), criticality=d.criticality)
    return g, by_slug, by_id


def compute_propagation_impact(
    db: Session,
    origin_slug: str,
    environment: str = "production",
) -> dict[str, Any]:
    """Trace Failure Propagation Intelligence from a detected or simulated origin service.

    Since edge (caller -> callee) means caller depends on callee, failure in callee
    propagates in the *reverse* graph direction to all callers (upstream dependents).
    """
    g, by_slug, _ = _build_dependency_graph(db)
    if origin_slug not in g:
        return {"origin": origin_slug, "observed_impact": [], "predicted_risk": [], "paths": []}

    rev_g = g.reverse(copy=True)
    # Latest anomaly & prediction per service
    cutoff = datetime.now(timezone.utc) - timedelta(hours=3)
    anomalies = (
        db.query(Anomaly)
        .filter(Anomaly.environment == environment, Anomaly.detected_at >= cutoff)
        .order_by(Anomaly.detected_at.desc())
        .all()
    )
    latest_anom: dict[int, Anomaly] = {}
    for a in anomalies:
        latest_anom.setdefault(a.service_id, a)

    predictions = (
        db.query(Prediction)
        .filter(Prediction.environment == environment)
        .order_by(Prediction.predicted_at.desc())
        .all()
    )
    latest_pred: dict[int, Prediction] = {}
    for p in predictions:
        latest_pred.setdefault(p.service_id, p)

    # Shortest propagation hops from origin_slug to dependent callers
    distances = nx.single_source_shortest_path_length(rev_g, origin_slug)
    paths_map = nx.single_source_shortest_path(rev_g, origin_slug)

    observed_impact: list[dict[str, Any]] = []
    predicted_risk: list[dict[str, Any]] = []

    for slug, hop in sorted(distances.items(), key=lambda x: x[1]):
        if slug == origin_slug:
            continue
        svc = by_slug[slug]
        path = paths_map[slug]

        # Compound edge weight along propagation path
        edge_factor = 1.0
        for i in range(len(path) - 1):
            u, v = path[i], path[i + 1]
            edge_data = rev_g.get_edge_data(u, v) or {}
            edge_factor *= float(edge_data.get("weight", 0.7))

        anom = latest_anom.get(svc.id)
        pred = latest_pred.get(svc.id)
        anom_score = float(anom.anomaly_score) if anom else 0.0
        fail_prob = float(pred.failure_probability) if pred else 0.0
        propagated_risk = round(float(np.clip(edge_factor * (0.94 ** (hop - 1)) * 0.92, 0.08, 0.96)), 3)

        entry = {
            "service_slug": slug,
            "service_name": svc.name,
            "tier": svc.tier,
            "hop_distance": hop,
            "propagation_path": path,
            "edge_coupling": round(edge_factor, 3),
            "observed_anomaly_score": round(anom_score, 3),
            "model_failure_probability": round(fail_prob, 3),
            "estimated_downstream_risk": propagated_risk,
            "classification": "observed_anomaly" if anom_score >= 0.55 else "predicted_risk",
        }
        if anom_score >= 0.55:
            observed_impact.append(entry)
        else:
            predicted_risk.append(entry)

    return {
        "origin_service": origin_slug,
        "origin_name": by_slug[origin_slug].name,
        "total_reachable_dependents": len(distances) - 1,
        "observed_impact": observed_impact,
        "predicted_risk": predicted_risk,
        "note": "Predicted downstream risks reflect structural coupling and hop decay; observed anomalies reflect live Isolation Forest telemetry findings.",
    }


def _metric_correlation(series_a: list[float], series_b: list[float]) -> float:
    n = min(len(series_a), len(series_b))
    if n < 6:
        return 0.0
    a = np.asarray(series_a[-n:], dtype=float)
    b = np.asarray(series_b[-n:], dtype=float)
    if np.std(a) < 1e-6 or np.std(b) < 1e-6:
        return 0.0
    corr = float(np.corrcoef(a, b)[0, 1])
    return 0.0 if np.isnan(corr) else round(corr, 3)


def rank_root_causes(
    db: Session,
    affected_service_slug: str,
    environment: str = "production",
    lookback_minutes: int = 120,
) -> dict[str, Any]:
    """Rank probable root-cause candidate services using graph, temporal, and metric evidence."""
    g, by_slug, _ = _build_dependency_graph(db)
    if affected_service_slug not in g:
        return {"affected_service": affected_service_slug, "candidates": [], "timeline": [], "disclaimer": ""}

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=lookback_minutes)

    # Candidate pool: affected service itself + all downstream dependencies it relies on
    dep_distances = nx.single_source_shortest_path_length(g, affected_service_slug)

    # Gather anomalies and telemetry for correlation & temporal precedence
    anomalies = (
        db.query(Anomaly)
        .filter(Anomaly.environment == environment, Anomaly.detected_at >= cutoff)
        .order_by(Anomaly.detected_at.asc())
        .all()
    )
    anom_by_svc: dict[int, list[Anomaly]] = {}
    for a in anomalies:
        anom_by_svc.setdefault(a.service_id, []).append(a)

    # Earliest anomaly timestamp across candidates for temporal precedence scoring
    earliest_ts_map: dict[str, datetime] = {}
    for slug in dep_distances:
        svc = by_slug[slug]
        svc_anoms = anom_by_svc.get(svc.id, [])
        if svc_anoms:
            earliest_ts_map[slug] = svc_anoms[0].detected_at

    ref_earliest = min(earliest_ts_map.values()) if earliest_ts_map else datetime.now(timezone.utc)

    # Latency series for correlation with affected service
    def get_latency_series(service_id: int) -> list[float]:
        rows = (
            db.query(Telemetry.response_latency_ms)
            .filter(Telemetry.service_id == service_id, Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .limit(40)
            .all()
        )
        return [float(r[0]) for r in reversed(rows) if r[0] is not None]

    target_series = get_latency_series(by_slug[affected_service_slug].id)

    candidates: list[dict[str, Any]] = []
    timeline: list[dict[str, Any]] = []

    for slug, depth in dep_distances.items():
        svc = by_slug[slug]
        svc_anoms = anom_by_svc.get(svc.id, [])
        max_score = max((float(a.anomaly_score) for a in svc_anoms), default=0.12)
        avg_score = float(np.mean([float(a.anomaly_score) for a in svc_anoms])) if svc_anoms else 0.08
        latest_anom = svc_anoms[-1] if svc_anoms else None

        # Temporal precedence: earlier anomaly onset scores higher
        if slug in earliest_ts_map:
            lag_min = max(0.0, (earliest_ts_map[slug] - ref_earliest).total_seconds() / 60.0)
            temporal_score = float(np.exp(-lag_min / 18.0))
        else:
            lag_min = None
            temporal_score = 0.15

        # Correlation with affected service latency
        cand_series = target_series if slug == affected_service_slug else get_latency_series(svc.id)
        corr = 1.0 if slug == affected_service_slug else abs(_metric_correlation(target_series, cand_series))

        # Topological origin likelihood: leaf dependencies (out_degree=0 or high in_degree)
        # that exhibit anomalies are stronger root-cause suspects than pure pass-through gateways.
        in_deg = g.in_degree(slug)
        out_deg = g.out_degree(slug)
        topo_prior = float(np.clip(0.35 + (0.14 * min(in_deg, 4)) + (0.18 if out_deg == 0 else 0.0), 0.25, 0.98))

        # Composite ranking score (0..1)
        composite = float(
            np.clip(
                0.38 * max_score
                + 0.24 * temporal_score
                + 0.20 * corr
                + 0.18 * topo_prior,
                0.05,
                0.98,
            )
        )

        # Build human-readable evidence explanations
        evidence: list[str] = []
        if max_score >= 0.65:
            evidence.append(f"High Isolation Forest anomaly score ({max_score:.2f}) detected across recent telemetry.")
        elif max_score >= 0.45:
            evidence.append(f"Moderate behavioural deviation observed (peak score {max_score:.2f}).")
        else:
            evidence.append("No severe anomaly spike observed; retained due to dependency coupling.")

        if lag_min is not None:
            if lag_min <= 2.0:
                evidence.append("Earliest anomaly onset in the dependency chain (temporal lead signal).")
            else:
                evidence.append(f"Anomaly appeared +{lag_min:.0f}m after the earliest chain deviation.")

        if slug != affected_service_slug and corr >= 0.5:
            evidence.append(f"Strong latency co-movement (|r| = {corr:.2f}) with {by_slug[affected_service_slug].name}.")
        if out_deg == 0:
            evidence.append("Foundational leaf component (zero outbound dependencies); faults propagate upward.")
        if in_deg >= 2:
            evidence.append(f"High fan-in dependency ({in_deg} callers depend on this service).")

        contrib = latest_anom.contributing_metrics_json if latest_anom else {}
        top_metric_names = list(contrib.keys())[:3]
        if top_metric_names:
            evidence.append(f"Primary deviating metrics: {', '.join(top_metric_names)}.")

        # Related recent logs
        recent_logs = (
            db.query(LogEntry)
            .filter(LogEntry.service_id == svc.id, LogEntry.environment == environment, LogEntry.level.in_(["ERROR", "WARN"]))
            .order_by(LogEntry.timestamp.desc())
            .limit(3)
            .all()
        )

        suggested_steps = [
            f"Inspect {svc.name} saturation (CPU, connection pools, slow queries/I/O) around incident onset.",
            f"Review recent deploys or config changes in {svc.name} ({svc.version}).",
            "Verify downstream retry/circuit-breaker settings to limit cascading back-pressure.",
        ]

        candidates.append(
            {
                "service_slug": slug,
                "service_name": svc.name,
                "category": svc.category,
                "owner": svc.owner,
                "dependency_depth": depth,
                "confidence_score": round(composite, 3),
                "anomaly_score_peak": round(max_score, 3),
                "anomaly_score_avg": round(avg_score, 3),
                "temporal_precedence_score": round(temporal_score, 3),
                "latency_correlation": round(corr, 3),
                "topological_prior": round(topo_prior, 3),
                "earliest_anomaly_at": earliest_ts_map[slug].isoformat() if slug in earliest_ts_map else None,
                "contributing_metrics": contrib,
                "evidence": evidence,
                "sample_logs": [
                    {"level": l.level, "message": l.message, "timestamp": l.timestamp.isoformat(), "trace_id": l.trace_id}
                    for l in recent_logs
                ],
                "suggested_steps": suggested_steps,
            }
        )

        for a in svc_anoms[-2:]:
            timeline.append(
                {
                    "timestamp": a.detected_at.isoformat(),
                    "service_slug": slug,
                    "service_name": svc.name,
                    "severity": a.severity,
                    "score": round(float(a.anomaly_score), 3),
                    "summary": a.summary,
                    "type": "observed_anomaly",
                }
            )

    candidates.sort(key=lambda c: c["confidence_score"], reverse=True)
    for idx, c in enumerate(candidates, start=1):
        c["rank"] = idx

    timeline.sort(key=lambda t: t["timestamp"])

    return {
        "affected_service": affected_service_slug,
        "affected_service_name": by_slug[affected_service_slug].name,
        "top_candidate": candidates[0] if candidates else None,
        "candidates": candidates,
        "timeline": timeline,
        "disclaimer": "Root-cause rankings synthesize temporal precedence, dependency topology, Isolation Forest scores, and metric correlation. Verify hypotheses against traces and logs before remediation — correlation alone does not prove causality.",
    }


def get_dependency_graph_payload(db: Session, environment: str = "production") -> dict[str, Any]:
    """Return full graph JSON for React Flow visualization with live health metrics."""
    g, by_slug, _ = _build_dependency_graph(db)
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []

    cutoff = datetime.now(timezone.utc) - timedelta(hours=2)
    recent_anoms = (
        db.query(Anomaly)
        .filter(Anomaly.environment == environment, Anomaly.detected_at >= cutoff)
        .order_by(Anomaly.detected_at.desc())
        .all()
    )
    latest_anom_map: dict[int, Anomaly] = {}
    for a in recent_anoms:
        latest_anom_map.setdefault(a.service_id, a)

    recent_preds = (
        db.query(Prediction)
        .filter(Prediction.environment == environment)
        .order_by(Prediction.predicted_at.desc())
        .all()
    )
    latest_pred_map: dict[int, Prediction] = {}
    for p in recent_preds:
        latest_pred_map.setdefault(p.service_id, p)

    # Hierarchical layout positions tuned for clean enterprise topology visualization
    positions: dict[str, dict[str, float]] = {
        "api-gateway": {"x": 460, "y": 40},
        "web-bff": {"x": 280, "y": 170},
        "auth-service": {"x": 680, "y": 170},
        "order-service": {"x": 260, "y": 310},
        "analytics-pipeline": {"x": 40, "y": 310},
        "inventory-service": {"x": 500, "y": 310},
        "payment-service": {"x": 260, "y": 455},
        "notification-service": {"x": 40, "y": 455},
        "redis-cache": {"x": 690, "y": 455},
        "postgres-primary": {"x": 470, "y": 595},
    }

    for slug in g.nodes:
        svc = by_slug[slug]
        latest_tel = (
            db.query(Telemetry)
            .filter(Telemetry.service_id == svc.id, Telemetry.environment == environment)
            .order_by(Telemetry.timestamp.desc())
            .first()
        )
        anom = latest_anom_map.get(svc.id)
        pred = latest_pred_map.get(svc.id)

        latency = float(latest_tel.response_latency_ms) if latest_tel and latest_tel.response_latency_ms is not None else 0.0
        error_rate = float(latest_tel.error_rate_pct) if latest_tel and latest_tel.error_rate_pct is not None else 0.0
        rps = float(latest_tel.request_rate_rps) if latest_tel and latest_tel.request_rate_rps is not None else 0.0
        cpu = float(latest_tel.cpu_usage) if latest_tel and latest_tel.cpu_usage is not None else 0.0
        anom_score = float(anom.anomaly_score) if anom else 0.0
        fail_prob = float(pred.failure_probability) if pred else 0.0

        health = "healthy"
        if error_rate >= 3.5 or anom_score >= 0.78 or fail_prob >= 0.75:
            health = "critical"
        elif error_rate >= 1.2 or anom_score >= 0.52 or fail_prob >= 0.45:
            health = "degraded"

        nodes.append(
            {
                "id": slug,
                "position": positions.get(slug, {"x": 300, "y": 300}),
                "data": {
                    "service_id": svc.id,
                    "slug": slug,
                    "name": svc.name,
                    "category": svc.category,
                    "tier": svc.tier,
                    "owner": svc.owner,
                    "version": svc.version,
                    "health": health,
                    "latency_ms": round(latency, 1),
                    "error_rate_pct": round(error_rate, 2),
                    "rps": round(rps, 0),
                    "cpu_usage": round(cpu, 1),
                    "anomaly_score": round(anom_score, 3),
                    "failure_probability": round(fail_prob, 3),
                    "in_degree": g.in_degree(slug),
                    "out_degree": g.out_degree(slug),
                },
            }
        )

    for u, v, data in g.edges(data=True):
        src_node = next((n for n in nodes if n["id"] == u), None)
        tgt_node = next((n for n in nodes if n["id"] == v), None)
        active_issue = bool(
            (src_node and src_node["data"]["health"] != "healthy")
            and (tgt_node and tgt_node["data"]["health"] != "healthy")
        )
        edges.append(
            {
                "id": f"{u}->{v}",
                "source": u,
                "target": v,
                "protocol": data.get("protocol", "HTTPS"),
                "weight": data.get("weight", 0.7),
                "criticality": data.get("criticality", "medium"),
                "animated": active_issue,
                "is_incident_path": active_issue,
            }
        )

    return {"nodes": nodes, "edges": edges, "environment": environment}
