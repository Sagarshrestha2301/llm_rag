"""Internal API: service-token authentication and request validation."""

from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.api import deps
from app.api.schemas import ChatRequest, ProcessRequest


def test_missing_token_is_rejected(settings):
    container = deps.ServiceContainer(settings)
    with pytest.raises(HTTPException) as error:
        deps.require_service_token(authorization=None, container=container)
    assert error.value.status_code == 401


def test_wrong_token_is_rejected(settings):
    container = deps.ServiceContainer(settings)
    with pytest.raises(HTTPException) as error:
        deps.require_service_token(authorization="Bearer not-the-token", container=container)
    assert error.value.status_code == 403


def test_correct_token_is_accepted(settings):
    container = deps.ServiceContainer(settings)
    deps.require_service_token(authorization=f"Bearer {settings.service_token}",
                               container=container)


def test_chat_request_deduplicates_document_ids():
    request = ChatRequest(user_id="u1", question="rainfall?", document_ids=["a", "a", "b"])
    assert request.document_ids == ["a", "b"]


def test_process_request_requires_a_document_name():
    with pytest.raises(ValueError):
        ProcessRequest(user_id="u1", document_id="d1", document_name="",
                       pdf_path="/tmp/a.pdf")


def test_chat_request_rejects_an_unknown_history_role():
    with pytest.raises(ValueError):
        ChatRequest(user_id="u1", question="q", history=[{"role": "system", "content": "x"}])
