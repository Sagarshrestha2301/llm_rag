"""Service container and authentication dependency.

Heavy objects (embedding model, Qdrant client) are built lazily on first use so `/health`
is cheap and a missing embedding model produces a clear error at the call that needs it
rather than preventing the process from starting.
"""

from __future__ import annotations

import secrets
import threading

from fastapi import Depends, Header, HTTPException, status

from app.config.settings import Settings, get_settings
from app.embeddings.provider import EmbeddingProvider, build_embedding_provider
from app.generation.cache import AnswerCache
from app.generation.provider import LLMProvider, build_provider
from app.generation.service import AnswerDeps
from app.ingestion.pipeline import IngestionPipeline
from app.retrieval.hybrid import HybridRetriever
from app.retrieval.rerank import Reranker
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import WorkspaceStore


class _LockedCachedProperty:
    """Like functools.cached_property, but safe across concurrent sync routes.

    FastAPI runs sync endpoints in a thread pool. Without a lock, two first requests can
    both build a heavy dependency (e.g. the embedded Qdrant client) and the second one
    fails on Qdrant's folder lock.
    """

    def __init__(self, func):
        self.func = func
        self.name = func.__name__

    def __get__(self, instance, owner=None):
        if instance is None:
            return self
        with instance._init_lock:
            if self.name not in instance.__dict__:
                instance.__dict__[self.name] = self.func(instance)
            return instance.__dict__[self.name]


class ServiceContainer:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._init_lock = threading.RLock()

    @_LockedCachedProperty
    def store(self) -> WorkspaceStore:
        return WorkspaceStore(self.settings)

    @_LockedCachedProperty
    def embedder(self) -> EmbeddingProvider:
        return build_embedding_provider(self.settings)

    @_LockedCachedProperty
    def vectors(self) -> QdrantVectorStore:
        return QdrantVectorStore(self.settings, dim=self.embedder.dim)

    @_LockedCachedProperty
    def retriever(self) -> HybridRetriever:
        return HybridRetriever(self.store, self.vectors, self.embedder,
                               rrf_k=self.settings.rrf_k)

    @_LockedCachedProperty
    def provider(self) -> LLMProvider:
        return build_provider(self.settings)

    @_LockedCachedProperty
    def cache(self) -> AnswerCache:
        return AnswerCache(self.store, enabled=self.settings.cache_enabled)

    @_LockedCachedProperty
    def reranker(self) -> Reranker:
        return Reranker(self.settings)

    @_LockedCachedProperty
    def answer_deps(self) -> AnswerDeps:
        return AnswerDeps(self.settings, self.store, self.retriever, self.provider,
                          self.cache, self.reranker)

    @_LockedCachedProperty
    def ingestion(self) -> IngestionPipeline:
        return IngestionPipeline(self.settings, self.store, self.vectors, self.embedder)


_container: ServiceContainer | None = None


def get_container(settings: Settings = Depends(get_settings)) -> ServiceContainer:
    global _container
    if _container is None or _container.settings is not settings:
        _container = ServiceContainer(settings)
    return _container


def reset_container() -> None:
    global _container
    _container = None


def require_service_token(
    authorization: str | None = Header(default=None),
    container: ServiceContainer = Depends(get_container),
) -> None:
    """Bearer-token authentication for every internal endpoint that touches data."""
    expected = container.settings.service_token
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail="missing service token")
    supplied = authorization.split(" ", 1)[1].strip()
    if not secrets.compare_digest(supplied, expected):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="invalid service token")
