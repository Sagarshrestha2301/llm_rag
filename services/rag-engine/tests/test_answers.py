"""The answer loop: real retrieval, scripted model, real verification, real caching."""

from __future__ import annotations

import pytest

from app.embeddings.provider import HashingEmbeddingProvider
from app.generation.cache import AnswerCache
from app.generation.prompt import NOT_FOUND_TEXT
from app.generation.service import AnswerDeps, answer
from app.ingestion.pipeline import IngestionPipeline
from app.retrieval.hybrid import HybridRetriever
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import WorkspaceStore
from support import FakeProvider, make_pdf

PAGE = (
    "Flood report 1970. The 24-hour rainfall depth of 540 mm at Tistung was "
    "recorded in July 1970. Of the 139 households surveyed, 71 were growers."
)

GOOD_ANSWER = (
    "The 24-hour rainfall depth was 540 mm at Tistung [1].\n\n"
    '[1] flood.pdf, p. 1: "540 mm at Tistung"'
)
BAD_ANSWER = (
    "The rainfall depth was 999 mm at Tistung [1].\n\n"
    '[1] flood.pdf, p. 1: "999 mm at Tistung"'
)


@pytest.fixture()
def workspace(settings):
    store = WorkspaceStore(settings)
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="answer_test")
    pipeline = IngestionPipeline(settings, store, vectors, embedder)
    retriever = HybridRetriever(store, vectors, embedder)

    path = settings.storage_root / "alice" / "flood.pdf"
    make_pdf(path, [PAGE])
    pipeline.process(user_id="alice", document_id="doc1", document_name="flood.pdf",
                     pdf_path=str(path))
    return store, retriever, store.workspace("alice")


def deps_for(settings, store, retriever, provider) -> AnswerDeps:
    return AnswerDeps(settings, store, retriever, provider,
                      AnswerCache(store, enabled=True))


def test_a_verified_answer_carries_a_verified_page_citation(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([GOOD_ANSWER])
    record = answer(deps_for(settings, store, retriever, provider), ws,
                    "What was the 24-hour rainfall depth at Tistung?", use_cache=False)

    assert record["status"] == "verified"
    assert record["citations"], record["problems"]
    citation = record["citations"][0]
    assert citation["verified"] is True
    assert citation["document_id"] == "doc1"
    assert citation["document_name"] == "flood.pdf"
    assert citation["page"] == 1
    assert "540 mm" in citation["quote"]
    assert record["model"] == "fake-model"


def test_a_refusal_uses_the_exact_line_and_is_not_verified(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([NOT_FOUND_TEXT])
    record = answer(deps_for(settings, store, retriever, provider), ws,
                    "What was the 24-hour rainfall depth at Tistung?", use_cache=False)
    assert record["status"] == "not_found"
    assert record["answer"] == NOT_FOUND_TEXT
    assert record["citations"] == []


def test_a_fabricated_quote_is_retried_then_reported_unverified(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([BAD_ANSWER, BAD_ANSWER])
    record = answer(deps_for(settings, store, retriever, provider), ws,
                    "What was the 24-hour rainfall depth at Tistung?", use_cache=False)

    assert record["status"] == "unverified"
    assert record["attempts"] == 2
    assert len(provider.calls) == 2
    assert record["problems"]
    assert all(not citation["verified"] for citation in record["citations"])


def test_a_retry_can_still_land_on_a_verified_answer(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([BAD_ANSWER, GOOD_ANSWER])
    record = answer(deps_for(settings, store, retriever, provider), ws,
                    "What was the 24-hour rainfall depth at Tistung?", use_cache=False)
    assert record["attempts"] == 2
    assert record["status"] == "verified"
    assert record["citations"][0]["verified"] is True


def test_a_verified_answer_is_cached_and_replayed(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([GOOD_ANSWER])
    deps = deps_for(settings, store, retriever, provider)

    first = answer(deps, ws, "What was the 24-hour rainfall depth at Tistung?")
    second = answer(deps, ws, "What was the 24-hour rainfall depth at Tistung?")

    assert first["cached"] is False
    assert second["cached"] is True
    assert second["answer"] == first["answer"]
    assert len(provider.calls) == 1


def test_an_unverified_answer_is_never_cached(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([BAD_ANSWER, BAD_ANSWER, GOOD_ANSWER])
    deps = deps_for(settings, store, retriever, provider)

    first = answer(deps, ws, "What was the 24-hour rainfall depth at Tistung?")
    assert first["status"] == "unverified" and first["cached"] is False

    # A third provider answer is available only because nothing was cached; the replay
    # must therefore call the model again and can now succeed.
    second = answer(deps, ws, "What was the 24-hour rainfall depth at Tistung?")
    assert second["cached"] is False
    assert second["status"] == "verified"
    assert len(provider.calls) == 3


def test_a_users_answer_is_never_replayed_to_another_user(settings, workspace):
    store, retriever, ws = workspace
    provider = FakeProvider([GOOD_ANSWER])
    deps = deps_for(settings, store, retriever, provider)

    first = answer(deps, ws, "What was the 24-hour rainfall depth at Tistung?")
    assert first["status"] == "verified"

    bob = store.workspace("bob")
    provider.answers = [NOT_FOUND_TEXT]
    second = answer(deps, bob, "What was the 24-hour rainfall depth at Tistung?")

    assert second["cached"] is False
    assert second["status"] == "not_found"
    assert len(provider.calls) == 2
