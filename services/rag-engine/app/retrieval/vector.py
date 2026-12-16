"""Qdrant vector store with mandatory tenant filtering.

Every point carries `user_id` and `document_id`. Every search builds a Qdrant filter from
the workspace's user id, so a bug in a caller cannot retrieve another tenant's vectors:
the filter is added here, not by the caller.

Modes:
- `server`: Qdrant over HTTP (`QDRANT_URL`), the production configuration.
- `local`: embedded Qdrant in `RAG_DATA_DIR/qdrant` (a real Qdrant, no server).
- `memory`: embedded in-memory Qdrant for tests.

Embedding-dimension changes are refused loudly. A silent mismatch would either drop
vectors or fill the collection with incompatible ones.
"""

from __future__ import annotations

import threading
import uuid
from typing import Iterable

from qdrant_client import QdrantClient, models

from app.config.settings import Settings

POINT_NAMESPACE = uuid.UUID("6f9619ff-8b86-d011-b42d-00c04fc964ff")


class VectorStoreError(RuntimeError):
    """The vector store cannot be used as configured."""


class QdrantVectorStore:
    def __init__(self, settings: Settings, dim: int, collection: str | None = None):
        self.settings = settings
        self.dim = dim
        self.collection = collection or settings.qdrant_collection
        mode = (settings.qdrant_mode or "local").lower()
        if mode == "server":
            self.client = QdrantClient(url=settings.qdrant_url,
                                       api_key=settings.qdrant_api_key or None,
                                       timeout=30)
        elif mode == "memory":
            self.client = QdrantClient(location=":memory:")
        elif mode == "local":
            self.client = QdrantClient(path=str(settings.qdrant_local_path))
        else:
            raise VectorStoreError(f"unknown QDRANT_MODE {settings.qdrant_mode!r}")
        self.mode = mode
        # The embedded local client is not safe for concurrent callers; FastAPI runs sync
        # routes in a thread pool, so operations are serialized for local/memory modes.
        self._lock = threading.RLock()
        self._ensure_collection()

    # --- schema ---------------------------------------------------------
    def _ensure_collection(self) -> None:
        existing = [item.name for item in self.client.get_collections().collections]
        if self.collection in existing:
            info = self.client.get_collection(self.collection)
            size = self._vector_size(info)
            if size is not None and int(size) != int(self.dim):
                raise VectorStoreError(
                    f"collection {self.collection!r} stores {size}-dimensional vectors but "
                    f"EMBEDDING_DIM is {self.dim}. Changing embedding configuration requires "
                    "re-indexing: run `python -m scripts.reindex` or delete the collection."
                )
            return
        self.client.create_collection(
            collection_name=self.collection,
            vectors_config=models.VectorParams(size=self.dim, distance=models.Distance.COSINE),
        )
        for field in ("user_id", "document_id"):
            try:
                self.client.create_payload_index(
                    collection_name=self.collection, field_name=field,
                    field_schema=models.PayloadSchemaType.KEYWORD,
                )
            except Exception:  # noqa: BLE001 - embedded mode may not expose index creation
                pass

    @staticmethod
    def _vector_size(info) -> int | None:
        try:
            vectors = info.config.params.vectors
            if isinstance(vectors, dict):
                first = next(iter(vectors.values()))
                return getattr(first, "size", None)
            return getattr(vectors, "size", None)
        except Exception:  # noqa: BLE001 - shape varies across client versions
            return None

    # --- writes ---------------------------------------------------------
    @staticmethod
    def point_id(user_id: str, document_id: str, chunk_id: str) -> str:
        return str(uuid.uuid5(POINT_NAMESPACE, f"{user_id}:{document_id}:{chunk_id}"))

    def upsert(self, *, user_id: str, document_id: str, document_name: str,
               chunks: list[dict], vectors: list[list[float]]) -> int:
        if len(chunks) != len(vectors):
            raise VectorStoreError("chunk/vector count mismatch")
        if not chunks:
            return 0
        points = []
        for chunk, vector in zip(chunks, vectors):
            if len(vector) != self.dim:
                raise VectorStoreError(
                    f"vector dimension {len(vector)} != collection dimension {self.dim}")
            payload = {
                "user_id": user_id,
                "document_id": document_id,
                "document_name": document_name,
                "chunk_id": chunk["chunk_id"],
                "page_start": int(chunk["page_start"]),
                "page_end": int(chunk["page_end"]),
                "type": chunk.get("type", "text"),
                "section_path": chunk.get("section_path") or [],
                "text": chunk["text"],
                "embedding_model": chunk.get("embedding_model", ""),
            }
            points.append(models.PointStruct(
                id=self.point_id(user_id, document_id, chunk["chunk_id"]),
                vector=vector,
                payload=payload,
            ))
        with self._lock:
            self.client.upsert(collection_name=self.collection, points=points, wait=True)
        return len(points)

    # --- reads ----------------------------------------------------------
    def search(self, *, user_id: str, query_vector: list[float], limit: int,
               document_ids: Iterable[str] | None = None) -> list[dict]:
        must = [models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id))]
        if document_ids is not None:
            ids = list(document_ids)
            if not ids:
                return []
            must.append(models.FieldCondition(key="document_id",
                                            match=models.MatchAny(any=ids)))
        query_filter = models.Filter(must=must)
        with self._lock:
            response = self.client.query_points(
                collection_name=self.collection,
                query=query_vector,
                query_filter=query_filter,
                limit=limit,
                with_payload=True,
            )
        results = []
        for point in response.points:
            payload = point.payload or {}
            # Defensive re-check: even if a filter were dropped by a client version, a
            # foreign point must never cross the boundary.
            if payload.get("user_id") != user_id:
                continue
            results.append({
                "chunk_id": payload.get("chunk_id"),
                "document_id": payload.get("document_id"),
                "document_name": payload.get("document_name"),
                "page_start": int(payload.get("page_start") or 1),
                "page_end": int(payload.get("page_end") or payload.get("page_start") or 1),
                "type": payload.get("type", "text"),
                "section_path": payload.get("section_path") or [],
                "text": payload.get("text", ""),
                "score": float(point.score),
            })
        return results

    def delete_document(self, *, user_id: str, document_id: str) -> None:
        with self._lock:
            self.client.delete(
                collection_name=self.collection,
                points_selector=models.FilterSelector(filter=models.Filter(must=[
                    models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id)),
                    models.FieldCondition(key="document_id", match=models.MatchValue(value=document_id)),
                ])),
                wait=True,
            )

    def delete_workspace(self, *, user_id: str) -> None:
        with self._lock:
            self.client.delete(
                collection_name=self.collection,
                points_selector=models.FilterSelector(filter=models.Filter(must=[
                    models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id)),
                ])),
                wait=True,
            )

    def count(self, *, user_id: str, document_id: str | None = None) -> int:
        must = [models.FieldCondition(key="user_id", match=models.MatchValue(value=user_id))]
        if document_id:
            must.append(models.FieldCondition(key="document_id",
                                            match=models.MatchValue(value=document_id)))
        with self._lock:
            result = self.client.count(collection_name=self.collection,
                                       count_filter=models.Filter(must=must), exact=True)
        return int(result.count)

    def health(self) -> dict:
        try:
            with self._lock:
                collections = [item.name for item in self.client.get_collections().collections]
            return {"ok": self.collection in collections, "mode": self.mode,
                    "collection": self.collection, "dim": self.dim}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "mode": self.mode, "error": exc.__class__.__name__}
