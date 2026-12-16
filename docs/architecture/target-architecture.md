# Target architecture

> This document captures the planned architecture from M0. Where the implementation
differed (the background worker is a Node BullMQ worker sharing the API build, not a Python
RQ worker; list endpoints live under `/api/conversations/:id/messages`), the diagrams in
`docs/architecture/diagrams.md` and the code are authoritative. Storage: local disk/volume
is the exercised path; the API has an R2 adapter but the engine reads PDFs from a local
`STORAGE_ROOT`.

## System context

```
┌──────────────────────────────────────────────────────────────────────┐
│ Browser                                                              │
│  React + TypeScript + Vite + Tailwind + shadcn/ui + PDF.js          │
└───────────────┬──────────────────────────────────────────────────────┘
                │ HTTPS, HTTP-only session cookie, CSRF header
┌───────────────▼──────────────────────────────────────────────────────┐
│ apps/api — Express 5 + TypeScript + Mongoose                          │
│  auth · users · documents · conversations · messages · chat · usage   │
│  storage abstraction (local / R2) · job submission · rate limiting    │
└──────┬─────────────────────┬──────────────────────┬───────────────────┘
       │ Mongo               │ Redis (jobs)          │ internal HTTP + service token
┌──────▼───────┐     ┌───────▼────────┐     ┌───────▼───────────────────┐
│ MongoDB      │     │ BullMQ worker  │     │ services/rag-engine       │
│ app data     │     │ (Node, apps/api│     │ FastAPI                   │
└──────────────┘     │  dist/worker)  │     │  ingestion · retrieval    │
                     └───────┬────────┘     │  generation · verification│
                             │              │                           │
                             └─────────────►│                           │
                                            └───┬───────────┬───────────┘
                                                │           │
                                        ┌───────▼───┐ ┌─────▼──────┐
                                        │ Qdrant    │ │ Ollama /   │
                                        │ vectors   │ │ hosted LLM │
                                        └───────────┘ └────────────┘
```

## Trust boundaries

1. **Browser → Express.** The only public API. Session cookie, CSRF token, Zod validation,
   rate limits. The browser never sees a user ID it can change and never talks to the RAG
   engine.
2. **Express → RAG engine.** Private network only, `Authorization: Bearer <service token>`.
   Express sends the authenticated `userId`, `documentId` and the server-side storage path.
   The engine re-validates that the path is inside the configured storage root.
3. **RAG engine → Qdrant / LLM.** Qdrant payloads always contain `user_id`; every search
   uses a `must` filter on it. Document content passed to the LLM is explicitly framed as
   untrusted evidence, and the system prompt forbids following instructions found in it.

## Tenant model

```
user_id (Mongo ObjectId string)
  └── workspace root: DATA_DIR/workspaces/<user_id>/
        ├── pages/<document_id>.json      extracted page text + OCR source
        ├── chunks/<document_id>.jsonl    chunks with page ranges
        ├── cache/answers.json            tenant-scoped answer cache
        └── meta/<document_id>.json       parse metadata / versions
  └── Qdrant points:
        payload = {user_id, document_id, document_name, page_start, page_end, chunk_id, text}
```

A workspace object is passed explicitly to every operation. There is no module-level index,
no module-level BM25 cache and no shared answer cache.

## Retrieval

```
question
  ├── BM25 over the workspace's chunks (document filter applied)
  ├── dense search over Qdrant (user_id + document_id filter)
  ├── Reciprocal Rank Fusion (weight / (60 + rank))
  ├── optional cross-encoder rerank of the top N
  └── top-k passages → prompt
```

Configuration (top-k, candidate depth, RRF weights, rerank on/off, min score) comes from
environment variables; defaults are recorded in `.env.example` and are not claimed to be
optimal — the evaluation runner measures them.

## Ingestion

```
POST /api/documents (Express)
  → validate magic bytes, size, sha256, quota
  → store PDF (local or R2)
  → create Document(status=pending) + ProcessingJob
  → enqueue Redis job (BullMQ)
Node BullMQ worker (apps/api/dist/worker.js)
  → POST /internal/documents/process (service token)
  → engine: parse pages → chunk → embed → upsert Qdrant → write workspace files
  → update job/document status (ready / failed with error)
```

Processing is idempotent per document: re-processing replaces the document's Qdrant rows
and workspace files. Deletion removes Qdrant rows by `user_id + document_id`, removes the
workspace files and invalidates the workspace answer cache.

## Answer flow

```
POST /api/conversations/:id/messages[/stream]
  → auth + ownership of conversation and selected documents
  → POST /internal/chat {user_id, question, history, document_ids}
  → engine: workspace → cache → retrieve → gate → prompt → LLM (stream)
  → verification (exact quotation + numbers)
  → citations mapped to document IDs
  → stream tokens, then a final event with citations/usage
  → Express persists the assistant message and streams to the browser
```

## Failure semantics

| Failure | Behaviour |
|---|---|
| No relevant evidence | `not_found`, exact refusal line, no model call if below floor |
| Model unavailable | typed provider error, HTTP 503 from engine, message in UI |
| Quotation not on page | one retry; then `unverified` with problems, never shown as verified |
| Ingestion failure | document `failed`, job error stored, retry allowed |
| Deleted during processing | job cancellation check before indexing; rows removed |

## Decisions recorded as ADRs

- `docs/architecture/decisions/0001-monorepo.md`
- `0002-tenant-workspaces.md`
- `0003-qdrant-hybrid-retrieval.md`
- `0004-session-auth.md`
- `0005-verification-independent-of-llm.md`
- `0006-vector-store-fallback.md`
- `0007-background-processing.md`
- `0008-document-storage.md`

Current diagrams (Mermaid) live in `docs/architecture/diagrams.md`.
