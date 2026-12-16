"""Workspace isolation: paths, identifiers, cache versions and deletions."""

from __future__ import annotations

import pytest

from app.generation.cache import AnswerCache, cache_key, page_fingerprint
from app.workspaces.store import WorkspaceError, WorkspaceStore


def test_user_workspaces_are_separate_directories(settings):
    store = WorkspaceStore(settings)
    a = store.workspace("userA")
    b = store.workspace("userB")
    assert a.root != b.root
    assert a.root.name == "userA"
    assert b.root.name == "userB"


@pytest.mark.parametrize("bad", ["../escape", "a/b", "a\\b", "", "x" * 65, "user id"])
def test_identifiers_cannot_escape_the_workspace(settings, bad):
    store = WorkspaceStore(settings)
    with pytest.raises(WorkspaceError):
        store.workspace(bad)


def test_documents_are_written_and_deleted_per_workspace(settings):
    store = WorkspaceStore(settings)
    a = store.workspace("userA")
    b = store.workspace("userB")
    record = {"document_name": "a.pdf", "sha256": "x", "page_count": 1, "chunk_count": 1}
    store.save_pages(a, "doc1", {"document_name": "a.pdf", "pages": [
        {"pdf_page": 1, "text": "Alice secret rainfall"}]})
    store.save_chunks(a, "doc1", [{"chunk_id": "doc1:c1", "text": "Alice secret rainfall",
                                   "document_id": "doc1", "document_name": "a.pdf",
                                   "page_start": 1, "page_end": 1}])
    store.save_metadata(a, "doc1", record)

    assert store.document_ids(a) == ["doc1"]
    assert store.document_ids(b) == []
    assert store.all_chunks(b) == []
    assert store.find_document_id(b, "a.pdf") is None

    store.delete_document(a, "doc1")
    assert store.document_ids(a) == []
    assert store.load_pages(a, "doc1") is None


def test_answer_cache_is_per_workspace_and_rejects_changed_pages(settings):
    store = WorkspaceStore(settings)
    cache = AnswerCache(store)
    a = store.workspace("userA")
    b = store.workspace("userB")
    store.save_pages(a, "doc1", {"pages": [{"pdf_page": 1, "text": "540 mm at Tistung"}]})
    store.save_metadata(a, "doc1", {"document_name": "a.pdf", "sha256": "x",
                                    "page_count": 1, "chunk_count": 1})

    key = cache_key(question="rainfall?", search_question="rainfall?",
                    index_version="v1", model_version="m", prompt_version="p",
                    document_ids=[])
    record = {"answer": "540 mm", "passages": [
        {"document_id": "doc1", "page": 1, "doc": "a.pdf"}]}
    cache.put(a, key, record)

    assert cache.get(a, key) is not None
    # A different tenant cannot read it even with the same key.
    assert cache.get(b, key) is None
    assert cache.get(a, "different-key") is None

    # Editing the page invalidates the entry: the quoted text no longer exists.
    store.save_pages(a, "doc1", {"pages": [{"pdf_page": 1, "text": "something else"}]})
    assert cache.get(a, key) is None


def test_page_fingerprint_is_stable_and_text_dependent():
    assert page_fingerprint("abc") == page_fingerprint("abc")
    assert page_fingerprint("abc") != page_fingerprint("abd")
