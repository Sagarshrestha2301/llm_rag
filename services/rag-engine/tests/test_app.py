"""The assembled application: health is reachable, data endpoints are not."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_health_requires_the_service_token(settings):
    client = TestClient(app)
    response = client.get("/internal/health")
    assert response.status_code == 401


def test_ready_requires_the_service_token(settings):
    client = TestClient(app)
    response = client.get("/internal/ready")
    assert response.status_code == 401


def test_health_is_reachable_with_a_token(settings):
    client = TestClient(app)
    response = client.get(
        "/internal/health",
        headers={"Authorization": f"Bearer {settings.service_token}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is True
    assert body["service"] == "ragar-rag-engine"
    assert response.headers["X-Content-Type-Options"] == "nosniff"


def test_chat_requires_the_service_token(settings):
    client = TestClient(app)
    response = client.post("/internal/chat", json={"user_id": "u1", "question": "hello"})
    assert response.status_code == 401


def test_process_requires_the_service_token(settings):
    client = TestClient(app)
    response = client.post("/internal/documents/process", json={
        "user_id": "u1", "document_id": "d1", "document_name": "a.pdf",
        "pdf_path": "/tmp/a.pdf"})
    assert response.status_code == 401


def test_a_wrong_token_cannot_process(settings):
    client = TestClient(app)
    response = client.post("/internal/documents/process",
                           headers={"Authorization": "Bearer wrong"},
                           json={"user_id": "u1", "document_id": "d1",
                                 "document_name": "a.pdf", "pdf_path": "/tmp/a.pdf"})
    assert response.status_code == 403


def test_invalid_body_is_rejected_before_any_work(settings):
    client = TestClient(app)
    response = client.post("/internal/documents/process",
                           headers={"Authorization": f"Bearer {settings.service_token}"},
                           json={"user_id": "u1"})
    assert response.status_code == 422
    assert response.json()["error"] == "invalid_request"
