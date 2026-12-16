# RAGar

> **The Ocean of Intelligence** — *Your documents. Your knowledge. Zero nonsense.*

RAGar is a multi-user document intelligence platform. Upload PDFs, ask questions, and get
answers that cite the exact page and quote — with every quotation verified by code against
the user's own document pages, not trusted from the model.

Source: <https://github.com/Sagarshrestha2301/llm_rag> (branch `main`). The repository is
prepared for split frontend (Vercel) / backend deployment but has not been deployed
publicly; the verified deployment target is the Docker Compose stack.

---

## 1. Overview

RAGar is a monorepo with three applications, an evaluation harness and a Compose stack:

- **Web** (`apps/web`) — React 19 + TypeScript SPA with auth, dashboard, document library,
  streaming chat and a PDF.js citation viewer.
- **API** (`apps/api`) — Express 5 + TypeScript service with cookie sessions, CSRF,
  ownership checks, upload validation, quotas, usage accounting and a BullMQ worker.
- **RAG engine** (`services/rag-engine`) — private FastAPI (Python 3.12) service with
  per-user workspaces, PDF parsing (text, tables, OCR fallback), structure-aware chunking,
  BM25 + dense hybrid retrieval, optional reranking, grounded generation and exact-quote
  citation verification.

MongoDB 7, Redis 7, Qdrant (embedded locally, server in Docker) and Ollama (`qwen3.5:4b` by
default) provide storage and local inference; an OpenAI-compatible hosted LLM can be
configured instead.

Why it is different from a generic "chat with PDF" wrapper:

- every factual sentence must quote a page, and the quote is verified in code against the
  page text — not judged by the model;
- workspaces, Qdrant filters, caches and file paths are structurally scoped to the
  authenticated user;
- explicit failure states (`unverified`, `not_found`) replace confident-sounding guesses;
- retrieval and answer quality are measured by a reproducible evaluation harness that
  reports its own limits.

## 2. Features

**Documents**
- Multipart PDF upload with extension, `%PDF-` magic-byte, `%%EOF`, size, quota and
  per-user SHA-256 duplicate checks; filenames reduced to a safe basename.
- Asynchronous ingestion (`pending → processing → ready | failed`) through BullMQ with a
  dedicated worker, or in-process with `QUEUE_DRIVER=inline`.
- Per-document deletion removes vectors, workspace files, cache entries, the stored PDF and
  conversation references.

**Retrieval and answers**
- BM25 over the user's workspace chunks, dense search in Qdrant filtered by `user_id` (and
  optional `document_id`), Reciprocal Rank Fusion, optional cross-encoder rerank.
- Grounded answers streamed over SSE with `verified`, `unverified`, `not_found` and
  `greeting` statuses; only verified answers are cached.
- Page-level citations with exact quotes; the PDF.js viewer opens the cited page and
  highlights the quoted passage.

**Accounts and isolation**
- Server-side sessions in an HttpOnly cookie (`ragar_session`), CSRF token on mutating
  requests, bcrypt password hashing, login error parity, rate limits.
- Ownership failures return `404`; attaching a foreign document to a conversation is
  rejected; isolation is covered at API, engine and live two-user smoke layers.
- Conversation history, per-conversation document scope, usage reporting, admin stats
  gated by role, password-confirmed account deletion.

**Operations**
- Docker images for web, API, worker and engine; `compose.yaml` with MongoDB, Redis,
  Qdrant, Ollama, `ollama-init` and health checks; private internal networking (only nginx
  and a loopback API port are published).
- GitHub Actions workflow (`engine`, `api`, `web`, `docker` jobs) and a reproducible
  evaluation harness.

## 3. Screenshots

Captured from the running application (Vite + Express API + RAG engine + Ollama) with
desktop viewport 1440×900.

| Landing | Dashboard |
|---|---|
| ![Landing page](docs/screenshots/01-landing.png) | ![Dashboard](docs/screenshots/02-dashboard.png) |

| Documents | Verified chat answer |
|---|---|
| ![Documents](docs/screenshots/03-documents.png) | ![Chat answer with verified citation](docs/screenshots/04-chat-verified.png) |

| PDF citation viewer |
|---|
| ![PDF.js viewer on cited page](docs/screenshots/05-pdf-viewer.png) |

The interface's design system, tokens and interaction rules are documented in
[`apps/web/DESIGN.md`](apps/web/DESIGN.md).

## 4. Architecture

```mermaid
flowchart LR
    user["User (browser)"]
    web["React SPA<br/>apps/web"]
    api["Express API<br/>apps/api"]
    worker["BullMQ worker<br/>apps/api dist/worker.js"]
    rag["RAG engine (private)<br/>services/rag-engine · FastAPI"]
    mongo[("MongoDB 7")]
    redis[("Redis 7")]
    qdrant[("Qdrant")]
    llm["Ollama / OpenAI-compatible LLM"]
    storage[("PDF storage<br/>local volume or R2")]

    user -->|"HTTPS · ragar_session cookie · X-CSRF-Token"| web
    web -->|"/api/* same origin or CORS"| api
    api --> mongo
    api -->|enqueue job| redis
    api -->|store / read PDF| storage
    api -->|"Bearer RAG_SERVICE_TOKEN<br/>user_id · document_id · storage_key"| rag
    worker -->|consume job| redis
    worker -->|process / delete| rag
    worker --> mongo
    worker --> storage
    rag --> storage
    rag -->|"user_id-filtered search / upsert"| qdrant
    rag -->|passages + question| llm
```

Trust boundaries: the browser only reaches Express/nginx; the engine, Qdrant, Redis,
MongoDB and Ollama stay on private networks; document text is treated as untrusted input
by both the prompt and the verifier.

**Stack**

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, TypeScript, React Router 7, TanStack Query 5, React Hook Form + Zod, Tailwind CSS 4, PDF.js (`pdfjs-dist`) |
| API | Node.js 22, TypeScript 5.9, Express 5, Mongoose 8, Zod 3, bcryptjs, `express-rate-limit`, Helmet, multer, pino, BullMQ 5 + ioredis |
| RAG engine | Python 3.12, FastAPI, Pydantic 2 / pydantic-settings, PyMuPDF, pdfplumber, pymupdf4llm, rapidocr-onnxruntime, sentence-transformers (`BAAI/bge-small-en-v1.5`), Qdrant client, httpx, structlog |
| Data & storage | MongoDB 7, Redis 7 (AOF), Qdrant (embedded local / server / memory), local disk storage, optional Cloudflare R2 (S3 API) |
| LLM | Ollama `qwen3.5:4b` locally; OpenAI-compatible HTTP provider for hosted models |
| Testing | pytest, Vitest, React Testing Library, Supertest, jsdom, live Node smoke scripts |
| Delivery | Multi-stage Docker images, Docker Compose, nginx, GitHub Actions |

## 5. Repository layout

```
apps/
  api/                Express 5 + TypeScript API, BullMQ worker, smoke scripts
    src/              routes, services, models, queue, jobs, middleware, config
    tests/            Vitest suites (including isolation checks)
  web/                React 19 + Vite + Tailwind frontend (DESIGN.md documents the design system)
    src/              components, features, lib, pages
services/
  rag-engine/         FastAPI RAG engine
    app/              api, parsing, chunking, embeddings, retrieval, generation, verification, workspaces
    tests/            pytest suites
evaluation/
  dataset/corpus.json ragar-eval-1 dataset (12 docs, 40 questions)
  run_eval.py         reproducible retrieval + answer evaluation
  reports/            timestamped JSON + Markdown reports and latest.md
  README.md           methodology, latest results, honest interpretation
infrastructure/
  docker/             Dockerfiles (api, worker, rag, web) and nginx.conf
  compose.env.example Compose environment template (CHANGE_ME placeholders)
  prod.env.example    managed-services production environment template
docs/
  architecture/       target architecture, diagrams, decisions/ (ADRs 0001–0008)
  api/rest-api.md     REST API reference
  screenshots/        captures from the running app
  development-guide.md, testing-guide.md, deployment-guide.md
  privacy.md, limitations.md
compose.yaml          full stack: web, api, worker, rag, mongo, redis, qdrant, ollama
vercel.json           Vercel build config for the frontend (builds apps/web only)
.github/workflows/ci.yml   CI: engine, api, web, docker jobs
.env.example          local development environment template
```

## 6. Getting started

### Prerequisites

- Node.js 22+ and npm
- Python 3.12+ (examples use a repository `.venv`)
- MongoDB 7 on `127.0.0.1:27017`
- Redis 7 on `127.0.0.1:6379` (optional with `QUEUE_DRIVER=inline`)
- Ollama with `qwen3.5:4b` (or a configured OpenAI-compatible endpoint)
- Qdrant is optional locally: the engine defaults to embedded `QDRANT_MODE=local`

### Environment

```bash
cp .env.example .env
# set SESSION_SECRET and RAG_SERVICE_TOKEN to long random values (must match between API and engine)
```

Both API and engine default `STORAGE_ROOT` to `<repo>/storage`. If you override it, use the
same **absolute** path for API/worker and engine — uploads are written there by the API and
read there by the engine, which rejects paths outside it.

Key variables (`.env.example` documents all of them):

| Variable | Local default / example | Notes |
|---|---|---|
| `API_PORT` | `4000` | Express port |
| `PUBLIC_WEB_URL`, `CORS_ORIGINS` | `http://localhost:5173` | Must match the browser origin |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/ragar` | Tests use `ragar_test` |
| `SESSION_SECRET` | CHANGE_ME (≥ 32 chars) | Cookie HMAC key |
| `COOKIE_SECURE` | `false` | Required `true` in production |
| `STORAGE_ROOT` | `<repo>/storage` | Shared absolute path if overridden |
| `QUEUE_DRIVER`, `REDIS_URL` | `inline` (or `redis`), `redis://127.0.0.1:6379/0` | `inline` runs jobs in-process |
| `RAG_SERVICE_URL`, `RAG_SERVICE_TOKEN` | `http://127.0.0.1:8001`, CHANGE_ME | Shared service bearer token |
| `RAG_DATA_DIR` | `services/rag-engine/data` | Per-user workspace files |
| `QDRANT_MODE`, `QDRANT_URL` | `local`, `http://127.0.0.1:6333` | `local` embedded, `server` HTTP, `memory` tests |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_DIM` | `sentence-transformers`, `BAAI/bge-small-en-v1.5`, `384` | `hashing` is for tests only; `EMBEDDING_MODEL_PATH` can point at a local model |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL` | `ollama`, `qwen3.5:4b`, `http://127.0.0.1:11434` | `openai_compatible` uses base URL + `LLM_API_KEY` |
| `RETRIEVAL_TOP_K`, `RETRIEVAL_CANDIDATES`, `RRF_K`, `HYBRID_BM25_WEIGHT`, `HYBRID_DENSE_WEIGHT` | `5`, `40`, `60`, `1.0`, `0.7` | Retrieval tuning |
| `RERANK_ENABLED`, `RERANK_MODEL` | `false`, `cross-encoder/ms-marco-MiniLM-L-6-v2` | Enable only with measured gain |
| `GATE_FLOOR`, `RAG_CACHE_ENABLED` | `0`, `true` | Gate floor 0 = let verification decide |
| `UPLOAD_MAX_BYTES`, `DOCUMENT_QUOTA`, `STORAGE_QUOTA_BYTES` | 25 MiB, 100, 500 MiB | Per-user limits |
| `RATE_LIMIT_MAX`, `CHAT_RATE_LIMIT_MAX` | 120/min, 20/min | Rate limits (disabled in tests) |
| `VITE_API_BASE_URL` | `http://localhost:4000` (dev), empty (nginx) | Build-time frontend API base |

### Install and run manually (four terminals)

```powershell
# 1. RAG engine (from the repository root)
.venv\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch
.venv\Scripts\python.exe -m pip install -r services\rag-engine\requirements.txt
$env:PYTHONPATH="services/rag-engine"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine

# 2. API
cd apps\api
npm ci
npm run dev                 # http://localhost:4000

# 3. Worker (only when QUEUE_DRIVER=redis)
cd apps\api
npm run worker

# 4. Web
cd apps\web
npm ci
npm run dev                 # http://localhost:5173
```

Health checks: `GET http://127.0.0.1:4000/api/health` and
`GET http://127.0.0.1:8001/internal/health` (internal routes require
`Authorization: Bearer <RAG_SERVICE_TOKEN>`).

### Docker Compose

```bash
cp infrastructure/compose.env.example .env
# replace every CHANGE_ME: SESSION_SECRET, RAG_SERVICE_TOKEN, MONGO_ROOT_PASSWORD
docker compose up -d --build
docker compose ps                     # wait until services are healthy
docker compose logs -f ollama-init    # wait for the model pull, then Ctrl+C
```

Open `http://localhost:8080` (or `WEB_PORT`). The API is published only on
`127.0.0.1:4000`; `worker`, `rag`, `mongo`, `redis`, `qdrant`, `ollama` stay on the private
network. Validate the Compose file without creating `.env`:

```bash
docker compose --env-file infrastructure/compose.env.example config -q
```

Full configuration, backups, production guidance and troubleshooting:
[`docs/deployment-guide.md`](docs/deployment-guide.md).

## 7. Testing and evaluation

| Suite | Command |
|---|---|
| RAG engine | `.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q` |
| API | `cd apps/api && npm run typecheck && npm test` (needs MongoDB on `:27017`) |
| Web | `cd apps/web && npm run typecheck && npm run build && npm test` |
| Live API smoke | `node apps/api/scripts/smoke-api.mjs sample.pdf` |
| Live two-user isolation smoke | `node apps/api/scripts/smoke-isolation.mjs` |
| Evaluation | `.venv\Scripts\python.exe evaluation/run_eval.py` |

Test suites run offline: the engine uses hashing embeddings, Qdrant memory mode and a fake
LLM provider; API tests mock the RAG client and run jobs inline; web tests mock fetch. The
live smoke scripts need a running stack with a real PDF and model. See
[`docs/testing-guide.md`](docs/testing-guide.md) for coverage mapping and CI details.

**Evaluation** ([`evaluation/README.md`](evaluation/README.md), dataset `ragar-eval-1`:
12 synthetic documents, 40 questions — 37 answerable, 3 unanswerable):

| Retriever | Recall@5 | MRR | Context precision@5 | Median latency |
|---|---|---|---|---|
| BM25 | 1.000 | 0.939 | 0.200 | 3.6 ms |
| Dense | 1.000 | 0.912 | 0.200 | 25.8 ms |
| Hybrid (RRF) | 1.000 | 0.914 | 0.200 | 26.5 ms |
| Hybrid + rerank | 1.000 | 0.987 | 0.200 | 172.3 ms |

Answers (hybrid retrieval): 37 `verified` / 3 `not_found`, citation accuracy 1.000, fact
coverage 1.000, faithfulness 1.000, refusal accuracy 1.000, false refusal 0.000, mean
latency 7981 ms. Latest report:
[`evaluation/reports/2026-12-16T10-23-33Z-ragar-eval-1.md`](evaluation/reports/2026-12-16T10-23-33Z-ragar-eval-1.md).

How to read these numbers: recall saturates on 12 documents; answer metrics saturate on
literal questions and are a regression baseline, not a quality claim; BM25 is strong on this
corpus; rerank is the only configuration that clearly improves MRR (at ~6× latency). Exact-
quote verification proves provenance, not that a synthesis is correct (the evaluation's q24
blends two years while every quotation verifies). These limits are recorded in
`evaluation/README.md`.

## 8. How it works

**Ingestion.** Upload validates bytes/quotas/dedupe before storing, creates a `pending`
document and enqueues a job. The worker calls the engine's
`POST /internal/documents/process` with `user_id`, `document_id`, name, storage key and
SHA-256. The engine parses pages with a tiered parser (`pymupdf4llm` → PyMuPDF →
`rapidocr` OCR fallback), extracts tables, builds structure-aware chunks (≤ 4000 chars),
embeds and upserts Qdrant points carrying `user_id`/`document_id`, then writes
`pages/`, `chunks/` and finally `meta/` into `RAG_DATA_DIR/workspaces/<user_id>/`. A
document becomes visible only when `meta/` exists, so a crashed ingestion never leaves a
half-visible document.

**Retrieval.** BM25 runs over the workspace's chunks; dense search embeds the question and
queries Qdrant with a mandatory `user_id` filter (plus `document_id` when the conversation
is scoped); Reciprocal Rank Fusion merges lists (`weight / (RRF_K + rank)`); optional
cross-encoder rerank rescores the top `RERANK_DEPTH` candidates. Context is bounded by
`MAX_CONTEXT_CHARS`.

**Answering and verification.** The prompt places numbered passages first and system rules
after them, declaring document text untrusted evidence that must never be followed as
instructions. The model must cite `[n]` per factual sentence and end with
`[n] file, p. page: "quote"` lines. The verifier (`services/rag-engine/app/verification/verify.py`)
loads the cited page through the authenticated workspace's page reader and checks the quote
occurs there (whitespace-normalised) and that numbers in the claim appear on that page. One
retry with failure feedback is allowed; otherwise the answer is `unverified` and never
cached. No evidence yields `not_found` with the exact refusal line. The API strips citations
that do not map to an owned, in-scope document before persisting and streaming the answer.

**Failure semantics.** Engine unreachable → `502 upstream_error`; queue down on upload →
stored file and document rolled back with `503 queue_unavailable`; no ready documents in a
conversation → `409`.

**Isolation.** Ownership is derived from the session on every API query (foreign resources
return `404`); workspace ids must match `^[A-Za-z0-9_-]{1,64}$` before any path is built;
all Qdrant searches/deletes filter on `user_id`; answer caches live in the user's workspace;
verification reads pages only through the workspace page reader. The ten mandatory isolation
checks are covered by `apps/api/tests/isolation.test.ts`,
`services/rag-engine/tests/test_security.py` and `apps/api/scripts/smoke-isolation.mjs`.

## 9. Security, privacy and limitations

- **Sessions & CSRF:** random 256-bit cookie token; only HMAC-SHA256 stored server-side;
  HttpOnly, `SameSite` configurable, `Secure` in production; every `POST/PATCH/DELETE`
  requires `X-CSRF-Token`.
- **Authorization:** server-side ownership checks, `404` for foreign resources, admin role
  check; input validation with Zod (API) and Pydantic (engine); strict upload validation;
  every storage path confined to `STORAGE_ROOT`.
- **RAG safety:** retrieved text is untrusted, injection is mitigated by prompt ordering and
  instructions and by code verification, not eliminated; tenant filtering happens in the
  retrieval layer, not the UI.
- **Secrets:** none committed; `.env` is git-ignored; templates use `CHANGE_ME`; production
  config validation rejects development defaults.
- **Privacy:** document, conversation and password-confirmed account deletion remove data
  and engine artifacts; residual cleanup risks are documented in
  [`docs/privacy.md`](docs/privacy.md). No regulatory compliance is claimed.
- **Known limitations** ([`docs/limitations.md`](docs/limitations.md)): PDF-only; OCR and
  tables not benchmarked; English-centric models; exact-quote verification proves provenance
  not entailment; evaluation is small and synthetic; R2 upload adapter exists but ingestion
  still needs a shared local storage path; no live cloud/TLS/GPU/R2/hosted-LLM deployment was
  verified; rate limits are in-process; no 2FA, password reset, email verification, data
  export, audit logs or Playwright E2E suite; best-effort cleanup on account deletion can
  leave unreferenced engine artifacts if the engine is unreachable.

## 10. Documentation

| Document | Contents |
|---|---|
| [`docs/architecture/target-architecture.md`](docs/architecture/target-architecture.md) | Architecture and boundaries |
| [`docs/architecture/diagrams.md`](docs/architecture/diagrams.md) | Deployment, ingestion, answer and data-model diagrams |
| [`docs/architecture/decisions/`](docs/architecture/decisions/) | ADRs 0001–0008 |
| [`docs/api/rest-api.md`](docs/api/rest-api.md) | REST API reference, errors, streaming events |
| [`docs/development-guide.md`](docs/development-guide.md) | Local setup, code map, conventions, debugging |
| [`docs/testing-guide.md`](docs/testing-guide.md) | Suites, smoke scripts, CI, manual checklist |
| [`docs/deployment-guide.md`](docs/deployment-guide.md) | Compose, configuration, production, backups |
| [`docs/privacy.md`](docs/privacy.md) | Data stored, deletion, retention, non-goals |
| [`docs/limitations.md`](docs/limitations.md) | Known limitations and future improvements |
| [`evaluation/README.md`](evaluation/README.md) | Dataset, metrics, latest run, interpretation |
| [`apps/web/DESIGN.md`](apps/web/DESIGN.md) | Design system: tokens, typography, components, motion |

## License

Not yet decided. Do not redistribute until a licence is added.
