# Implementation roadmap

Milestones are sequential. Each has an acceptance test that is executed, not assumed.
The tracker (`TRACKER.md`) holds the live checklist; this document holds the reasoning.

## M0 — Audit (complete)

Deliverables: audit, reuse plan, target architecture, roadmap, tracker.
Acceptance: documents exist, source untouched, baseline test suite executed (17 passed).

## M1 — Tenant-aware RAG engine

Scope:
- Migrate parsing/chunking/generation/verification modules with rewritten imports.
- `Workspace` context object; per-workspace page/chunk/cache paths.
- Workspace-scoped answer cache keyed on question, model, prompt, document-set version and
  page fingerprints.
- FastAPI internal API (`/internal/health`, `/ready`, `/documents/process`,
  `/documents/delete`, `/documents/status`, `/chat`) with bearer service auth.
- Port pure-logic tests; add isolation tests.

Acceptance:
- `pytest` passes for migrated + new tests.
- Two workspaces: text from one is never returned for the other.
- Deleting a document removes its chunks from retrieval and its vectors.

## M2 — Hybrid retrieval

Scope:
- Embedding provider: `sentence-transformers` (local path or HF id), `ollama` (HTTP), and
  `hashing` (deterministic development fallback; documented as non-semantic).
- Qdrant store behind a small interface: server URL or embedded path; tenant payload
  filter on every search; upsert/delete by document.
- BM25 + dense RRF fusion; optional cross-encoder rerank.
- Evaluation dataset and runner (BM25 / dense / hybrid / reranked), metrics, report.

Acceptance:
- Three retrievers run on the same dataset and produce a machine-readable report.
- A query in workspace A with workspace B's document filter returns nothing.
- Report records model names, embedding config, dataset hash and date.

## M3 — Express API

Scope: TypeScript, Express 5, Mongoose, Zod, cookie sessions, CSRF, rate limits,
repositories/services/controllers, typed errors, OpenAPI-ish docs.

Acceptance: registration/login/logout/me, documents CRUD, conversations, messages, chat
proxy, usage, admin; ownership tests; `npm test` green.

## M4 — Background processing

Scope: Redis + RQ, multipart upload with magic-byte validation, SHA-256 dedupe, quotas,
local + R2 storage adapters, processing status, retry-safe deletion.

Acceptance: upload a real PDF through the API, watch status go pending → processing →
ready, ask a question, delete, confirm retrieval no longer finds it.

## M5 — React application

Scope: Vite/React/TS/Tailwind/shadcn-style components, TanStack Query, React Hook Form +
Zod, React Router, PDF.js viewer, streaming chat.

Acceptance: register → upload → wait → chat → cite → open page → reload → conversation
persisted; mobile layout usable; no dead buttons.

## M6 — Security and testing

Scope: isolation matrix, prompt-injection tests, upload abuse tests, E2E smoke, dependency
audit, security headers.

Acceptance: the ten mandatory isolation checks pass.

## M7 — Docker and deployment

Scope: Dockerfiles, compose with Mongo/Redis/Qdrant/Ollama, health checks, volumes, CI,
environment templates, deployment guide.

Acceptance: `docker compose config` validates; stack starts where images are available;
no secrets committed.

## M8 — Portfolio

Scope: README, ADRs, screenshots only if the app runs, evaluation report, limitations, CV
paragraph.

Acceptance: a developer can clone and run by following the README; every claim on the
README is backed by a command/output in the repository.

## Ordering constraints

- M2 depends on M1's workspace and ingestion.
- M4 depends on M1's internal endpoints and M3's document model.
- M5 depends on M3 + M4 for real data.
- M6 is continuous; the isolation matrix is written as soon as two users can exist.

## Out of scope unless requested

- Hosted deployment, paid cloud resources, public publishing.
- Push to GitHub.
- Training/fine-tuning models.
- GraphRAG or agentic loops.
