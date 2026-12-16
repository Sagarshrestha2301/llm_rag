# ADR 0003 — Qdrant with mandatory tenant filtering; RRF fusion

Status: accepted (2026-12-16)

## Context

The source used LanceDB with one embedded table and documented that its hybrid fusion did
not beat page-level BM25 on the 97-document Nepal corpus (best fused 23/26 vs baseline
25/26; MRR 0.500 vs 0.885). That is a measured result on *that* corpus, not a law. The
product needs a store that supports filtering by payload across users and documents.

## Decision

Use Qdrant, with three modes: `server` (production), `local` (embedded, dev) and `memory`
(tests). Every point carries `user_id` and `document_id`. The store adds the `user_id`
filter itself and re-checks it on the returned payload; a caller cannot opt out.

Retrieval fuses BM25 over workspace chunks with dense search via reciprocal rank fusion
(`weight / (rrf_k + rank)`). Weights, depth and `k` are configuration. RRF is used because
BM25 scores and cosine similarities are not comparable before fusion.

A cross-encoder reranker remains available behind `RERANK_ENABLED=false` until an
evaluation on this product's data shows a gain.

## Consequences

- Changing `EMBEDDING_DIM` against an existing collection fails loudly instead of mixing
  incompatible vectors.
- The default BM25 gate floor is `0`. The source's floor of 15 was calibrated for a large
  corpus; on a one-document workspace a perfect match scores around 2, and the floor
  refused a correct answer during the first real smoke run. Any non-zero floor must be
  measured per deployment, and verification — not the floor — is the safety net.
- The old measured result is recorded as historical context, not as a claim about this
  system. `evaluation/` produces the numbers for this one.
