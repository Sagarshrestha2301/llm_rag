# ADR 0006 — Embedding providers and the development fallback

Status: accepted (2026-12-16)

## Context

The target machine may have no GPU, no network, no Ollama embedding model, and CI must run
without downloading multi-hundred-megabyte weights. At the same time, retrieval quality
claims must not be based on a toy embedder.

## Decision

Provide three providers behind one interface, selected explicitly by
`EMBEDDING_PROVIDER`:

| Provider | Use | Semantic |
|---|---|---|
| `sentence-transformers` | default local model (`BAAI/bge-small-en-v1.5`, 384 dims) | yes |
| `ollama` | HTTP embedding model (`nomic-embed-text`) | yes |
| `hashing` | tests and offline smoke runs | **no** — lexical feature hashing only |

The provider reports `name`, `model` and `dim`; ingestion records them in the document
metadata so a configuration change is visible. Qdrant refuses a dimension mismatch.

The `hashing` provider is never selected implicitly and every document that used it records
`embedding_provider: "hashing"`. Evaluation reports must state which provider produced
their numbers.

## Consequences

- `pytest` and CI run with no model download and no server, while still exercising BM25,
  fusion, filtering, verification and ingestion for real.
- A dense-only retrieval claim measured with `hashing` would be meaningless, so the
  evaluation runner labels results with the provider and refuses to publish a
  semantic-quality claim under `hashing`.
