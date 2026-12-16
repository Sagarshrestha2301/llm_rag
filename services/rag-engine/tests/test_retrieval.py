"""Retrieval: BM25 ranking, tenant-filtered vectors and real hybrid fusion."""

from __future__ import annotations

import pytest

from app.embeddings.provider import HashingEmbeddingProvider
from app.retrieval.bm25 import ChunkIndex
from app.retrieval.hybrid import HybridRetriever
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import WorkspaceStore


def chunk(document_id: str, name: str, cid: str, text: str, page: int = 1) -> dict:
    return {
        "chunk_id": cid,
        "document_id": document_id,
        "document_name": name,
        "page_start": page,
        "page_end": page,
        "type": "text",
        "section_path": [],
        "text": text,
    }


def test_bm25_ranks_the_chunk_that_contains_the_terms_first():
    index = ChunkIndex.build([
        chunk("d1", "a.pdf", "c1", "Rice yields rose after the monsoon in Chitwan."),
        chunk("d1", "a.pdf", "c2", "The 24-hour rainfall depth of 540 mm at Tistung."),
        chunk("d1", "a.pdf", "c3", "A discussion of fiscal policy and taxation."),
    ])
    hits = index.search("rainfall Tistung", limit=3)
    assert hits
    assert hits[0][1]["chunk_id"] == "c2"
    assert all(score > 0 for score, _chunk in hits)


def test_bm25_returns_nothing_for_a_term_that_is_not_indexed():
    index = ChunkIndex.build([chunk("d1", "a.pdf", "c1", "rainfall in the valley")])
    assert index.search("glacier", limit=5) == []


def test_vector_search_never_returns_another_tenants_points(settings):
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="isolation_test")

    alice = chunk("aliceDoc", "alice.pdf", "aliceDoc:c1", "Alice secret rainfall figures")
    bob = chunk("bobDoc", "bob.pdf", "bobDoc:c1", "Bob secret rainfall figures")

    vectors.upsert(user_id="alice", document_id="aliceDoc", document_name="alice.pdf",
                   chunks=[alice], vectors=embedder.embed_documents([alice["text"]]))
    vectors.upsert(user_id="bob", document_id="bobDoc", document_name="bob.pdf",
                   chunks=[bob], vectors=embedder.embed_documents([bob["text"]]))

    query = embedder.embed_query("secret rainfall figures")
    alice_hits = vectors.search(user_id="alice", query_vector=query, limit=10)
    bob_hits = vectors.search(user_id="bob", query_vector=query, limit=10)

    assert [hit["document_id"] for hit in alice_hits] == ["aliceDoc"]
    assert [hit["document_id"] for hit in bob_hits] == ["bobDoc"]

    # Deleting one tenant's document leaves the other intact.
    vectors.delete_document(user_id="alice", document_id="aliceDoc")
    assert vectors.count(user_id="alice", document_id="aliceDoc") == 0
    assert vectors.count(user_id="bob", document_id="bobDoc") == 1


def test_hybrid_retrieval_is_scoped_to_the_workspace(settings):
    store = WorkspaceStore(settings)
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="hybrid_test")
    retriever = HybridRetriever(store, vectors, embedder, rrf_k=60)

    alice_chunk = chunk("aliceDoc", "alice.pdf", "aliceDoc:c1",
                        "The 24-hour rainfall depth of 540 mm at Tistung was recorded in 1970.")
    bob_chunk = chunk("bobDoc", "bob.pdf", "bobDoc:c1",
                      "Bob's unrelated note about rice yields and fertiliser subsidies.")

    alice_ws = store.workspace("alice")
    bob_ws = store.workspace("bob")

    for workspace, document_id, name, record in (
        (alice_ws, "aliceDoc", "alice.pdf", alice_chunk),
        (bob_ws, "bobDoc", "bob.pdf", bob_chunk),
    ):
        store.save_pages(workspace, document_id, {"pages": [{"pdf_page": 1,
                                                           "text": record["text"]}]})
        store.save_chunks(workspace, document_id, [record])
        store.save_metadata(workspace, document_id, {
            "document_name": name, "sha256": document_id, "page_count": 1,
            "chunk_count": 1})
        vectors.upsert(user_id=workspace.user_id, document_id=document_id,
                       document_name=name, chunks=[record],
                       vectors=embedder.embed_documents([record["text"]]))

    alice_result = retriever.search(alice_ws, "rainfall Tistung 540 mm", top_k=5)
    bob_result = retriever.search(bob_ws, "rainfall Tistung 540 mm", top_k=5)

    assert alice_result.hits
    assert {hit["document_id"] for hit in alice_result.hits} == {"aliceDoc"}
    assert all(hit["document_name"] == "alice.pdf" for hit in alice_result.hits)

    # Bob has no document mentioning the query terms, so nothing crosses over.
    assert {hit["document_id"] for hit in bob_result.hits} <= {"bobDoc"}
    assert all(hit["document_id"] != "aliceDoc" for hit in bob_result.hits)


def test_document_filter_limits_retrieval_within_one_workspace(settings):
    store = WorkspaceStore(settings)
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="filter_test")
    retriever = HybridRetriever(store, vectors, embedder)

    first = chunk("doc1", "one.pdf", "doc1:c1", "Rainfall was 540 mm at Tistung.")
    second = chunk("doc2", "two.pdf", "doc2:c1", "Rainfall was 110 mm at Tistung.")
    ws = store.workspace("alice")
    for document_id, name, record in (("doc1", "one.pdf", first),
                                      ("doc2", "two.pdf", second)):
        store.save_chunks(ws, document_id, [record])
        store.save_metadata(ws, document_id, {"document_name": name, "sha256": document_id,
                                              "page_count": 1, "chunk_count": 1})
        vectors.upsert(user_id="alice", document_id=document_id, document_name=name,
                       chunks=[record], vectors=embedder.embed_documents([record["text"]]))

    scoped = store.workspace("alice", ["doc2"])
    result = retriever.search(scoped, "rainfall Tistung", top_k=5)
    assert result.hits
    assert {hit["document_id"] for hit in result.hits} == {"doc2"}


def test_retrieval_modes_are_selectable_and_unknown_modes_rejected(settings):
    """The evaluation runner asks for one list at a time; the mode must be explicit."""
    store = WorkspaceStore(settings)
    embedder = HashingEmbeddingProvider(dim=256)
    vectors = QdrantVectorStore(settings, dim=256, collection="mode_test")
    retriever = HybridRetriever(store, vectors, embedder)

    record = chunk("doc1", "one.pdf", "doc1:c1", "Rainfall was 540 mm at Tistung.")
    ws = store.workspace("alice")
    store.save_chunks(ws, "doc1", [record])
    store.save_metadata(ws, "doc1", {"document_name": "one.pdf", "sha256": "doc1",
                                     "page_count": 1, "chunk_count": 1})
    vectors.upsert(user_id="alice", document_id="doc1", document_name="one.pdf",
                   chunks=[record], vectors=embedder.embed_documents([record["text"]]))

    for mode in ("hybrid", "bm25", "dense"):
        result = retriever.search(ws, "rainfall Tistung", top_k=5, mode=mode)
        assert result.stats["mode"] == mode
        assert result.hits, mode
        assert {hit["document_id"] for hit in result.hits} == {"doc1"}

    with pytest.raises(ValueError):
        retriever.search(ws, "rainfall Tistung", mode="semantic-ish")
