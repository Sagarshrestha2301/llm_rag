"""Shared fixtures for the RAG engine tests.

The tests use the deterministic hashing embedder and in-memory Qdrant so they run with no
model download and no server. That is a test double for the *embedding model*, not for the
retrieval logic: BM25, fusion, filtering, verification and ingestion are the real code.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

TESTS_ROOT = Path(__file__).resolve().parent
if str(TESTS_ROOT) not in sys.path:
    sys.path.insert(0, str(TESTS_ROOT))

from app.config.settings import Settings, reset_settings_cache  # noqa: E402
from app.retrieval.hybrid import clear_index_cache  # noqa: E402
from support import FakeProvider  # noqa: E402,F401 - re-exported as a fixture


@pytest.fixture()
def settings(tmp_path, monkeypatch) -> Settings:
    data = tmp_path / "data"
    storage = tmp_path / "storage"
    storage.mkdir(parents=True)
    monkeypatch.setenv("RAG_DATA_DIR", str(data))
    monkeypatch.setenv("STORAGE_ROOT", str(storage))
    monkeypatch.setenv("EMBEDDING_PROVIDER", "hashing")
    monkeypatch.setenv("EMBEDDING_DIM", "256")
    monkeypatch.setenv("QDRANT_MODE", "memory")
    monkeypatch.setenv("QDRANT_COLLECTION", "test_chunks")
    monkeypatch.setenv("RAG_SERVICE_TOKEN", "test-service-token")
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    monkeypatch.setenv("RAG_CACHE_ENABLED", "true")
    monkeypatch.setenv("GATE_FLOOR", "0")
    reset_settings_cache()
    clear_index_cache()
    settings = Settings()  # type: ignore[call-arg]
    settings.ensure_dirs()
    yield settings
    reset_settings_cache()
    clear_index_cache()


@pytest.fixture()
def fake_provider() -> FakeProvider:
    return FakeProvider([])
