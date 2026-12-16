# ADR 0002 — Tenant data lives in per-user workspaces

Status: accepted (2026-12-16)

## Context

The source project had one corpus, one page index, one answer cache (`index/answer-cache.json`)
and one vector table. Reusing any of those for multiple users would leak documents across
accounts. The audit lists each global (`docs/architecture/existing-rag-audit.md` §4).

## Decision

Every derived artifact belongs to a workspace directory:

```
RAG_DATA_DIR/workspaces/<user_id>/
  pages/<document_id>.json
  chunks/<document_id>.jsonl
  meta/<document_id>.json
  cache/answers.json
```

A `Workspace` object is passed explicitly to retrieval, verification, caching and
ingestion. There is no module-level page index and no module-level BM25 cache; the only
process-level caches are keyed by the workspace root *and* its index version.

Documents become visible through the presence of `meta/<document_id>.json`, written last,
so a crashed ingestion never leaves a half-visible document.

## Consequences

- A path cannot escape its tenant: identifiers are validated against `[A-Za-z0-9_-]{1,64}`.
- Deleting a user is `rm -rf` of one directory plus one Qdrant filter delete.
- Two users may upload files with the same name without colliding.
- The engine cannot answer a question without being told which user is asking, which makes
  the isolation property structural rather than a policy that a route might forget.
