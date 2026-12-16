"""Optional cross-encoder reranking.

The original project measured a cross-encoder and did not keep it on; this module keeps
the capability behind `RERANK_ENABLED` and lets the evaluation decide per dataset. It is
never enabled implicitly, and a missing model degrades to the fused order instead of
failing the answer.
"""

from __future__ import annotations

import sys

from app.config.settings import Settings


class Reranker:
    def __init__(self, settings: Settings):
        self.settings = settings
        self._model = None
        self._error = ""

    def _load(self):
        if self._model is not None or self._error:
            return self._model
        try:
            from sentence_transformers import CrossEncoder
            source = self.settings.rerank_model_path or self.settings.rerank_model
            self._model = CrossEncoder(source, device="cpu")
        except Exception as exc:  # noqa: BLE001 - reranking must never break retrieval
            self._error = f"{exc.__class__.__name__}: {exc}"
            print(f"[rerank] disabled: {self._error}", file=sys.stderr)
        return self._model

    def apply(self, hits: list[dict], question: str, k: int) -> list[dict]:
        if not self.settings.rerank_enabled or not hits:
            return hits[:k]
        model = self._load()
        if model is None:
            return hits[:k]
        depth = min(len(hits), max(k, self.settings.rerank_depth))
        candidates = hits[:depth]
        pairs = [(question, (hit.get("context") or "")[:2000]) for hit in candidates]
        try:
            scores = model.predict(pairs)
        except Exception as exc:  # noqa: BLE001
            print(f"[rerank] prediction failed: {exc.__class__.__name__}", file=sys.stderr)
            return hits[:k]
        for hit, score in zip(candidates, scores):
            hit["rerank_score"] = float(score)
        candidates.sort(key=lambda hit: hit.get("rerank_score", 0.0), reverse=True)
        return (candidates + [hit for hit in hits if hit not in candidates])[:k]
