"""Ingestion end-to-end with real PDFs: parse, chunk, embed, index, retrieve, delete."""

from __future__ import annotations

import pytest

from app.embeddings.provider import HashingEmbeddingProvider
from app.ingestion.pipeline import IngestionError, IngestionPipeline, delete_document
from app.retrieval.hybrid import HybridRetriever
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import WorkspaceStore
from support import make_pdf

RAINFALL = (
    "Flood report 1970. The 24-hour rainfall depth of 540 mm at Tistung was "
    "recorded in July 1970. Of the 139 households surveyed, 71 were growers."
)
RICE = (
    "Agricultural survey. Rice yields in Chitwan rose after the monsoon because "
    "fertiliser subsidies were extended to smallholders in the same season."
)


@pytest.fixture()
def stack(settings):
    store = WorkspaceStore(settings)
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="ingestion_test")
    pipeline = IngestionPipeline(settings, store, vectors, embedder)
    retriever = HybridRetriever(store, vectors, embedder)
    return store, vectors, pipeline, retriever


def _pdf(settings, name: str, text: str):
    path = settings.storage_root / "alice" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    return make_pdf(path, [text])


def test_ingestion_makes_a_real_pdf_searchable(settings, stack):
    store, vectors, pipeline, _retriever = stack
    path = _pdf(settings, "flood.pdf", RAINFALL)

    result = pipeline.process(user_id="alice", document_id="doc1",
                              document_name="flood.pdf", pdf_path=str(path))

    assert result["page_count"] == 1
    assert result["chunk_count"] >= 1
    assert result["vector_count"] == result["chunk_count"]
    assert vectors.count(user_id="alice", document_id="doc1") == result["chunk_count"]

    workspace = store.workspace("alice")
    meta = store.metadata(workspace, "doc1")
    assert meta["document_name"] == "flood.pdf"
    assert meta["embedding_model"].startswith("hashing")

    page = store.load_pages(workspace, "doc1")
    assert "540 mm" in page["pages"][0]["text"]


def test_ingested_document_is_retrievable_and_page_attributed(settings, stack):
    store, _vectors, pipeline, retriever = stack
    path = _pdf(settings, "flood.pdf", RAINFALL)
    pipeline.process(user_id="alice", document_id="doc1", document_name="flood.pdf",
                     pdf_path=str(path))

    result = retriever.search(store.workspace("alice"), "rainfall Tistung 540 mm", top_k=5)
    assert result.hits
    top = result.hits[0]
    assert top["document_id"] == "doc1"
    assert top["document_name"] == "flood.pdf"
    assert top["page"] == 1
    assert "540 mm" in (top["context"] or "")


def test_two_users_ingesting_same_file_name_never_cross(settings, stack):
    store, vectors, pipeline, retriever = stack

    alice_path = _pdf(settings, "alice/report.pdf", RAINFALL)
    bob_dir = settings.storage_root / "bob"
    bob_dir.mkdir(parents=True, exist_ok=True)
    bob_path = make_pdf(bob_dir / "report.pdf", [RICE])

    pipeline.process(user_id="alice", document_id="a1", document_name="report.pdf",
                     pdf_path=str(alice_path))
    pipeline.process(user_id="bob", document_id="b1", document_name="report.pdf",
                     pdf_path=str(bob_path))

    alice_hits = retriever.search(store.workspace("alice"), "rainfall Tistung", top_k=5).hits
    bob_hits = retriever.search(store.workspace("bob"), "rainfall Tistung", top_k=5).hits

    assert {hit["document_id"] for hit in alice_hits} == {"a1"}
    assert all("540 mm" in (hit["context"] or "") for hit in alice_hits if hit["document_id"] == "a1")

    # Bob's document is about rice; Alice's rainfall query must not surface it, and
    # Bob's own workspace must never contain Alice's chunk ids.
    alice_chunk_ids = {hit["chunk_id"] for hit in alice_hits}
    bob_chunk_ids = {hit["chunk_id"] for hit in bob_hits}
    assert alice_chunk_ids.isdisjoint(bob_chunk_ids)
    assert vectors.count(user_id="bob", document_id="b1") >= 1


def test_deleting_a_document_removes_it_from_retrieval_and_vectors(settings, stack):
    store, vectors, pipeline, retriever = stack
    path = _pdf(settings, "flood.pdf", RAINFALL)
    pipeline.process(user_id="alice", document_id="doc1", document_name="flood.pdf",
                     pdf_path=str(path))
    assert retriever.search(store.workspace("alice"), "rainfall Tistung", top_k=5).hits

    delete_document(settings, store, vectors, user_id="alice", document_id="doc1")

    assert vectors.count(user_id="alice", document_id="doc1") == 0
    assert store.document_ids(store.workspace("alice")) == []
    assert retriever.search(store.workspace("alice"), "rainfall Tistung", top_k=5).hits == []


def test_reprocessing_replaces_rather_than_duplicates(settings, stack):
    _store, vectors, pipeline, _retriever = stack
    path = _pdf(settings, "flood.pdf", RAINFALL)
    first = pipeline.process(user_id="alice", document_id="doc1",
                             document_name="flood.pdf", pdf_path=str(path))
    second = pipeline.process(user_id="alice", document_id="doc1",
                              document_name="flood.pdf", pdf_path=str(path))
    assert first["vector_count"] == second["vector_count"]
    assert vectors.count(user_id="alice", document_id="doc1") == second["vector_count"]


def test_pdf_outside_the_storage_root_is_refused(settings, stack):
    _store, _vectors, pipeline, _retriever = stack
    outside = settings.storage_root.parent / "outside.pdf"
    make_pdf(outside, [RAINFALL])
    with pytest.raises(IngestionError, match="outside the configured storage root"):
        pipeline.process(user_id="alice", document_id="doc1", document_name="outside.pdf",
                         pdf_path=str(outside))


def test_a_non_pdf_is_refused(settings, stack):
    _store, _vectors, pipeline, _retriever = stack
    path = settings.storage_root / "alice" / "not.pdf"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"<html>not a pdf</html>")
    with pytest.raises(IngestionError, match="PDF header"):
        pipeline.process(user_id="alice", document_id="doc1", document_name="not.pdf",
                         pdf_path=str(path))


def test_declared_hash_mismatch_is_refused(settings, stack):
    _store, _vectors, pipeline, _retriever = stack
    path = _pdf(settings, "flood.pdf", RAINFALL)
    with pytest.raises(IngestionError, match="hash does not match"):
        pipeline.process(user_id="alice", document_id="doc1", document_name="flood.pdf",
                         pdf_path=str(path), expected_sha256="0" * 64)
