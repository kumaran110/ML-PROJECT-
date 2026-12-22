"""API integration tests for CASCADEIQ AI backend endpoints."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def _auth_headers(client: TestClient) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"email": "admin@cascadeiq.ai", "password": "CascadeAdmin!2026"})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_health_endpoint(client: TestClient):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "healthy"
    assert body["models_loaded"]["anomaly_detector"] is not None
    assert body["models_loaded"]["failure_predictor"] is not None


def test_auth_protects_private_routes(client: TestClient):
    res = client.get("/api/overview")
    assert res.status_code == 401


def test_overview_services_and_telemetry(client: TestClient):
    headers = _auth_headers(client)
    ov = client.get("/api/overview?environment=production&time_range=6h", headers=headers)
    assert ov.status_code == 200
    assert ov.json()["kpis"]["total_services"] == 10

    svcs = client.get("/api/services?environment=production", headers=headers)
    assert svcs.status_code == 200
    assert len(svcs.json()["services"]) == 10

    tel = client.get("/api/telemetry?service_slug=order-service&environment=production", headers=headers)
    assert tel.status_code == 200
    assert len(tel.json()["series"]) > 0


def test_dependency_graph_and_root_cause(client: TestClient):
    headers = _auth_headers(client)
    dep = client.get("/api/dependencies?environment=production", headers=headers)
    assert dep.status_code == 200
    assert len(dep.json()["nodes"]) == 10
    assert len(dep.json()["edges"]) >= 12

    prop = client.get("/api/dependencies/propagation/postgres-primary?environment=production", headers=headers)
    assert prop.status_code == 200
    assert prop.json()["total_reachable_dependents"] >= 4

    rca = client.get("/api/root-cause?affected_service=order-service&environment=production", headers=headers)
    assert rca.status_code == 200
    assert len(rca.json()["candidates"]) >= 2
    assert "correlation alone" in rca.json()["disclaimer"].lower()


def test_anomalies_predictions_and_incidents(client: TestClient):
    headers = _auth_headers(client)
    anoms = client.get("/api/anomalies?environment=production", headers=headers)
    assert anoms.status_code == 200
    assert isinstance(anoms.json()["anomalies"], list)

    preds = client.get("/api/predictions?environment=production", headers=headers)
    assert preds.status_code == 200
    assert len(preds.json()["predictions"]) == 10

    # Create and update incident
    created = client.post(
        "/api/incidents",
        headers=headers,
        json={
            "title": "Automated test latency breach",
            "description": "Integration test incident",
            "severity": "medium",
            "environment": "staging",
            "affected_service_slug": "payment-service",
        },
    )
    assert created.status_code == 201
    inc_id = created.json()["id"]

    updated = client.patch(
        f"/api/incidents/{inc_id}",
        headers=headers,
        json={"status": "resolved", "resolution_notes": "Verified by pytest"},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "resolved"


def test_models_datasets_and_upload_validation(client: TestClient):
    headers = _auth_headers(client)
    models = client.get("/api/models", headers=headers)
    assert models.status_code == 200
    assert len(models.json()["models"]) >= 3

    ds = client.get("/api/datasets", headers=headers)
    assert ds.status_code == 200
    assert len(ds.json()["datasets"]) >= 1

    # Reject non-CSV malicious upload
    bad = client.post(
        "/api/datasets/upload",
        headers=headers,
        files={"file": ("exploit.exe", b"MZ\x00\x00", "application/octet-stream")},
    )
    assert bad.status_code == 400
