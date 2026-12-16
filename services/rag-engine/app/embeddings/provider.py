"""Embedding providers.

The pipeline must not care which model produced a vector, but the store does care about
its dimension. Every provider reports `dim` and `signature`; the ingestion job records
both in the document metadata so a configuration change is visible instead of silently
mixing incompatible vectors.

Providers:
- `sentence-transformers` — local CPU model (default; a path or an HF id).
- `ollama` — an Ollama embedding model served over HTTP.
- `hashing` — deterministic lexical hashing. **Development and tests only.** It has no
  semantic understanding; it exists so the service and its tests can run with no model
  download. It is never selected implicitly.
"""

from __future__ import annotations

import hashlib
import math
import re
from functools import lru_cache
from typing import Protocol

import httpx

from app.config.settings import Settings


class EmbeddingError(RuntimeError):
    """An embedding provider that cannot be used as configured."""


class EmbeddingProvider(Protocol):
    name: str
    model: str
    dim: int

    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class SentenceTransformerProvider:
    name = "sentence-transformers"

    def __init__(self, model: str, model_path: str, batch_size: int):
        try:
            from sentence_transformers import SentenceTransformer
        except ImportError as exc:  # pragma: no cover - dependency is in requirements
            raise EmbeddingError("sentence-transformers is not installed") from exc
        source = model_path or model
        try:
            self._model = SentenceTransformer(source, device="cpu")
        except Exception as exc:  # noqa: BLE001
            raise EmbeddingError(
                f"could not load embedding model {source!r}: {exc.__class__.__name__}: {exc}"
            ) from exc
        self.model = source
        self.batch_size = batch_size
        self.dim = int(self._model.get_sentence_embedding_dimension())

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        vectors = self._model.encode(
            texts, batch_size=self.batch_size, convert_to_numpy=True,
            normalize_embeddings=True, show_progress_bar=False,
        )
        return [[float(value) for value in vector] for vector in vectors]

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


class OllamaEmbeddingProvider:
    name = "ollama"

    def __init__(self, base_url: str, model: str, dim: int, timeout: float = 60.0):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.dim = dim
        self.timeout = timeout

    def _embed(self, texts: list[str]) -> list[list[float]]:
        try:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.post(f"{self.base_url}/api/embed",
                                       json={"model": self.model, "input": texts})
        except httpx.HTTPError as exc:
            raise EmbeddingError(f"Ollama embeddings unreachable: {exc.__class__.__name__}") from exc
        if response.status_code != 200:
            raise EmbeddingError(f"Ollama embeddings failed: {response.status_code} {response.text[:200]}")
        payload = response.json()
        embeddings = payload.get("embeddings") or []
        if len(embeddings) != len(texts):
            raise EmbeddingError("Ollama returned a different number of embeddings")
        return [[float(value) for value in vector] for vector in embeddings]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return self._embed(texts)

    def embed_query(self, text: str) -> list[float]:
        return self._embed([text])[0]


class HashingEmbeddingProvider:
    """Deterministic feature hashing. Non-semantic; documented as a development fallback."""

    name = "hashing"

    def __init__(self, dim: int = 384):
        self.model = f"hashing-{dim}"
        self.dim = dim

    @staticmethod
    def _features(text: str) -> list[str]:
        words = re.findall(r"[a-z0-9]+", (text or "").lower())
        features = list(words)
        features.extend(f"{a}_{b}" for a, b in zip(words, words[1:]))
        return features

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        vectors = []
        for text in texts:
            vector = [0.0] * self.dim
            for feature in self._features(text):
                digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
                value = int.from_bytes(digest, "big")
                position = value % self.dim
                sign = 1.0 if (value >> 63) & 1 else -1.0
                vector[position] += sign
            norm = math.sqrt(sum(value * value for value in vector)) or 1.0
            vectors.append([value / norm for value in vector])
        return vectors

    def embed_query(self, text: str) -> list[float]:
        return self.embed_documents([text])[0]


@lru_cache(maxsize=4)
def _sentence_transformer(model: str, model_path: str, batch_size: int):
    return SentenceTransformerProvider(model, model_path, batch_size)


def build_embedding_provider(settings: Settings) -> EmbeddingProvider:
    provider = (settings.embedding_provider or "").strip().lower()
    if provider in ("sentence-transformers", "sentence_transformers", "local"):
        return _sentence_transformer(settings.embedding_model, settings.embedding_model_path,
                                     settings.embedding_batch_size)
    if provider == "ollama":
        return OllamaEmbeddingProvider(settings.llm_base_url, settings.ollama_embed_model,
                                      settings.embedding_dim)
    if provider in ("hashing", "dev", "deterministic"):
        return HashingEmbeddingProvider(settings.embedding_dim)
    raise EmbeddingError(f"unknown EMBEDDING_PROVIDER {settings.embedding_provider!r}")


def provider_signature(provider: EmbeddingProvider) -> dict:
    return {"provider": provider.name, "model": provider.model, "dim": provider.dim}
