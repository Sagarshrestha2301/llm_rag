"""Hybrid retrieval: workspace BM25 + tenant-filtered Qdrant, fused with RRF.

The original project fused three lists (page BM25, chunk BM25, chunk dense). Page BM25
was only meaningful because the whole corpus was one global page list; with per-user
chunk stores the equivalent "page" signal is folded into the chunk list. Two lists remain:

    BM25 over the workspace's chunks
    dense search over Qdrant, filtered by user_id and the selected documents

They are fused by rank (`weight / (rrf_k + rank)`), which is scale-free: BM25 scores and
cosine similarities share no units. The weights and depth are configuration, not claims
about what is optimal — `evaluation/` measures them on the product dataset.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from app.embeddings.provider import EmbeddingProvider
from app.retrieval.bm25 import ChunkIndex
from app.retrieval.text_utils import label_for, snippet
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import Workspace, WorkspaceStore

# Keyed by workspace root + index version + document filter. The key contains the tenant
# path, so two users can never be served each other's index; the cache is only an
# optimisation, never an authority.
_INDEX_CACHE: dict[tuple[str, str, tuple[str, ...] | None], ChunkIndex] = {}
_CACHE_LIMIT = 16


def clear_index_cache() -> None:
    _INDEX_CACHE.clear()


@dataclass
class RetrievalResult:
    hits: list[dict] = field(default_factory=list)
    timings_ms: dict[str, float] = field(default_factory=dict)
    stats: dict[str, int] = field(default_factory=dict)


class HybridRetriever:
    def __init__(self, store: WorkspaceStore, vectors: QdrantVectorStore,
                 embedder: EmbeddingProvider, *, rrf_k: int = 60):
        self.store = store
        self.vectors = vectors
        self.embedder = embedder
        self.rrf_k = rrf_k

    def _chunk_index(self, workspace: Workspace) -> ChunkIndex:
        key = (str(workspace.root), self.store.index_version(workspace),
               workspace.document_filters)
        cached = _INDEX_CACHE.get(key)
        if cached is not None:
            return cached
        index = ChunkIndex.build(self.store.all_chunks(workspace))
        if len(_INDEX_CACHE) >= _CACHE_LIMIT:
            _INDEX_CACHE.pop(next(iter(_INDEX_CACHE)))
        _INDEX_CACHE[key] = index
        return index

    def search(self, workspace: Workspace, query: str, *, top_k: int = 5,
               candidates: int = 40, bm25_weight: float = 1.0,
               dense_weight: float = 0.7, use_dense: bool = True,
               mode: str = "hybrid") -> RetrievalResult:
        """Retrieve from one workspace.

        `mode` exists for the evaluation runner: `bm25` and `dense` measure each list on
        its own, `hybrid` fuses them. It is not exposed through the HTTP API, so a caller
        cannot silently downgrade the product's retrieval.
        """
        if mode not in ("hybrid", "bm25", "dense"):
            raise ValueError(f"unknown retrieval mode {mode!r}")
        run_bm25 = mode in ("hybrid", "bm25")
        run_dense = use_dense and mode in ("hybrid", "dense")
        started = time.perf_counter()
        result = RetrievalResult()
        result.stats["mode"] = mode
        index = self._chunk_index(workspace)

        # --- lexical list -------------------------------------------------
        lex_started = time.perf_counter()
        lexical = index.search(query, limit=candidates) if run_bm25 else []
        result.timings_ms["bm25"] = round((time.perf_counter() - lex_started) * 1000, 2)
        result.stats["bm25_candidates"] = len(lexical)

        bm25_scores = {chunk["chunk_id"]: score for score, chunk in lexical}

        # --- dense list ---------------------------------------------------
        dense: list[dict] = []
        if run_dense:
            dense_started = time.perf_counter()
            try:
                vector = self.embedder.embed_query(query)
                dense = self.vectors.search(
                    user_id=workspace.user_id, query_vector=vector, limit=candidates,
                    document_ids=workspace.document_filters,
                )
            except Exception as exc:  # noqa: BLE001 - dense failure degrades to BM25
                result.stats["dense_error"] = 1
                result.timings_ms["dense_error"] = 1.0
                import sys
                print(f"[retrieval] dense side disabled: {exc.__class__.__name__}: {exc}",
                      file=sys.stderr)
            result.timings_ms["dense"] = round((time.perf_counter() - dense_started) * 1000, 2)
            result.stats["dense_candidates"] = len(dense)

        # --- reciprocal rank fusion --------------------------------------
        fused: dict[str, dict] = {}

        def entry(chunk_id: str) -> dict:
            return fused.setdefault(chunk_id, {"score": 0.0, "bm25": None, "dense": None})

        for rank, (_score, chunk) in enumerate(lexical, start=1):
            item = entry(chunk["chunk_id"])
            item["score"] += bm25_weight / (self.rrf_k + rank)
            item["bm25"] = chunk

        for rank, chunk in enumerate(dense, start=1):
            chunk_id = chunk["chunk_id"]
            item = entry(chunk_id)
            item["score"] += dense_weight / (self.rrf_k + rank)
            item["dense"] = chunk

        ordered = sorted(fused.items(), key=lambda pair: pair[1]["score"], reverse=True)
        hits = []
        seen_text: set[tuple[str, int, str]] = set()
        for chunk_id, item in ordered:
            chunk = item["bm25"] or item["dense"]
            document_id = chunk.get("document_id") or ""
            page = int(chunk.get("page_start") or chunk.get("page") or 1)
            text = chunk.get("text") or ""
            key = (document_id, page, text[:120])
            if key in seen_text:
                continue
            seen_text.add(key)
            hits.append({
                "chunk_id": chunk_id,
                "document_id": document_id,
                "doc": chunk.get("document_name") or chunk.get("doc") or document_id,
                "document_name": chunk.get("document_name") or chunk.get("doc") or document_id,
                "page": page,
                "page_end": int(chunk.get("page_end") or page),
                "label": label_for(chunk.get("document_name") or chunk.get("doc") or ""),
                "score": round(item["score"], 6),
                "bm25_score": round(bm25_scores.get(chunk_id, 0.0), 4),
                "dense_score": round(float((item["dense"] or {}).get("score") or 0.0), 4),
                "type": chunk.get("type", "text"),
                "context": text,
                "snippet": snippet(text, query.split()),
                "ocr": bool(chunk.get("ocr")),
            })
            if len(hits) >= max(top_k, candidates):
                break

        result.hits = hits
        result.timings_ms["total"] = round((time.perf_counter() - started) * 1000, 2)
        return result
