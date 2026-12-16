"""BM25 over a workspace's chunks.

The scorer is the original project's `corpus.BM25` (`k1=1.5`, `b=0.75`). What changed:
it is built from the chunks of one workspace rather than from one global page list, and
the cache is keyed by the workspace root plus its index version, so two tenants can never
share a scorer built from different text.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from app.retrieval.text_utils import tokens


class BM25:
    """Standard BM25 over a list of documents (each a list of tokens)."""

    def __init__(self, documents: list[list[str]], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.docs = documents
        self.lengths = [len(doc) for doc in documents]
        self.avg = (sum(self.lengths) / len(self.lengths)) if self.lengths else 0.0
        document_frequency: dict[str, int] = {}
        for doc in self.docs:
            for term in set(doc):
                document_frequency[term] = document_frequency.get(term, 0) + 1
        count = len(self.docs)
        self.idf = {term: math.log(1 + (count - freq + 0.5) / (freq + 0.5))
                    for term, freq in document_frequency.items()}
        self.term_frequency: list[dict[str, int]] = []
        for doc in self.docs:
            counts: dict[str, int] = {}
            for term in doc:
                counts[term] = counts.get(term, 0) + 1
            self.term_frequency.append(counts)

    def score(self, query: list[str], index: int) -> float:
        total = 0.0
        norm = self.k1 * (1 - self.b + self.b * (
            self.lengths[index] / self.avg if self.avg else 0))
        for term in query:
            frequency = self.term_frequency[index].get(term, 0)
            if not frequency:
                continue
            total += self.idf.get(term, 0.0) * (frequency * (self.k1 + 1)) / (
                frequency + norm or 1)
        return total


@dataclass
class ChunkIndex:
    """A workspace's chunks with a BM25 scorer built over them."""

    chunks: list[dict]
    bm25: BM25

    @classmethod
    def build(cls, chunks: list[dict]) -> "ChunkIndex":
        return cls(chunks=chunks, bm25=BM25([tokens(chunk.get("text", "")) for chunk in chunks]))

    def search(self, query: str, limit: int = 40) -> list[tuple[float, dict]]:
        terms = tokens(query)
        if not terms or not self.chunks:
            return []
        scored = []
        for position, chunk in enumerate(self.chunks):
            score = self.bm25.score(terms, position)
            if score > 0:
                scored.append((score, chunk))
        scored.sort(key=lambda item: item[0], reverse=True)
        return scored[:limit]
