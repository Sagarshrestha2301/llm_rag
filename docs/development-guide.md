# Development guide

How to set up, run, change and debug DocuMind AI locally.

## 1. Repository layout

```
apps/
  api/                  Express 5 + TypeScript backend, BullMQ worker, scripts/
  web/                  React 19 + Vite + Tailwind frontend
services/
  rag-engine/           FastAPI + Python 3.12 RAG engine
evaluation/             dataset, runner, reports (dm-eval-1)
infrastructure/
  docker/               Dockerfiles (api, worker, rag, web) and nginx.conf
  compose.env.example   env template for docker compose
  prod.env.example      env template for managed-service production
docs/
  architecture/         audit, reuse plan, target architecture, roadmap
  architecture/decisions/  ADRs 0001–0008
  api/rest-api.md       REST API reference
  screenshots/          captures from the running app
  implementation-progress.md  engineering log per milestone
  development-guide.md, testing-guide.md, deployment-guide.md
compose.yaml            full stack: web, api, worker, rag, mongo, redis, qdrant, ollama
TRACKER.md              milestone checklist, evidence and commit blocks
.env.example            local development environment template
```

Details on what each module does are in `docs/architecture/target-architecture.md` and
`docs/architecture/reuse-and-refactoring-plan.md`.

## 2. Prerequisites

- Node.js 22+ and npm (API and web; `engines.node >= 20`, CI and Docker use 22).
- Python 3.12+ (the engine `pyproject.toml` requires `>=3.12`; the repository has a
  `.venv` checked out locally).
- MongoDB 7 (API tests and runtime).
- Redis 7 (durable queue; optional with `QUEUE_DRIVER=inline` for quick local runs).
- Ollama with a chat model (default `qwen3.5:4b`).
- Qdrant is optional locally: the engine defaults to `QDRANT_MODE=local` (embedded on
  disk) and supports `server` (HTTP) and `memory` (tests).
- Docker Desktop/Engine with Compose v2 if you prefer to run the whole stack in
  containers.

## 3. Environment files

Copy `.env.example` to `.env` in the repository root and adjust values. Both the API
(`dotenv` loads `../../.env` then `apps/api/.env`) and the engine (`pydantic-settings`
loads `services/rag-engine/.env` and `../../.env`) read it. Never commit `.env`.

Key variables for local development (see `.env.example` for the complete annotated list):

| Group | Variables |
|---|---|
| API | `API_PORT`, `MONGODB_URI`, `SESSION_SECRET` (≥ 32 chars), `COOKIE_SECURE` (`false` locally), `CORS_ORIGINS`, `PUBLIC_WEB_URL`, `STORAGE_DRIVER` (`local`), `STORAGE_ROOT` (shared with the engine), `QUEUE_DRIVER` (`inline` or `redis`), `REDIS_URL`, `RATE_LIMIT_*`, `CHAT_RATE_LIMIT_MAX`, `UPLOAD_MAX_BYTES`, `DOCUMENT_QUOTA`, `STORAGE_QUOTA_BYTES` |
| Engine | `RAG_DATA_DIR`, `STORAGE_ROOT`, `RAG_SERVICE_TOKEN` (must match the API), `QDRANT_MODE/URL/API_KEY/COLLECTION`, `EMBEDDING_PROVIDER/MODEL/MODEL_PATH/DIM`, `LLM_PROVIDER/MODEL/BASE_URL/API_KEY`, `RETRIEVAL_*`, `HYBRID_*`, `RRF_K`, `GATE_FLOOR`, `RERANK_*`, `RAG_CACHE_ENABLED` |
| Web | `VITE_API_BASE_URL` (e.g. `http://localhost:4000` for local dev, empty behind nginx) |

`STORAGE_ROOT` must be the same absolute path for the API/worker and the engine: uploads
are written there by the API and read there by the engine, which rejects paths outside it.
`RAG_SERVICE_TOKEN` is the shared bearer token for the internal engine API. In production
the API additionally validates secrets and `COOKIE_SECURE=true` at startup
(`apps/api/src/config.ts`).

Embeddings: `EMBEDDING_PROVIDER=sentence-transformers` (default, semantic, needs the model
on disk or reachable on Hugging Face), `ollama` (HTTP embedding model), or `hashing`
(deterministic, non-semantic — tests/dev only). The tests always use `hashing`.

## 4. Run the stack locally

### 4.1 Infrastructure (MongoDB, Redis, Qdrant, Ollama)

If you already run MongoDB, Redis, Qdrant and Ollama on the host, use those. The Compose
file keeps those services on its private network (only `web` and the loopback API port
are published), so for host-based development either use local installs on the default
ports or add a small Compose override that publishes `27017`, `6379`, `6333` and
`11434` for development only. Do not publish them in a deployed stack.

The default host ports assumed by `.env.example` are MongoDB `27017`, Redis `6379`, Qdrant
`6333`, Ollama `11434`, engine `8001`, API `4000` and web `5173`.

### 4.2 RAG engine (Python)

```powershell
# one-time
.venv\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch
.venv\Scripts\python.exe -m pip install -r services\rag-engine\requirements.txt

# run from the repository root
$env:PYTHONPATH="services/rag-engine"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine
```

Health check: `GET http://127.0.0.1:8001/internal/health`. The engine only accepts
requests carrying `Authorization: Bearer <RAG_SERVICE_TOKEN>` on its internal routes.

The default embedding provider downloads `BAAI/bge-small-en-v1.5` on first use. For a fully
offline run, point `EMBEDDING_MODEL_PATH` at a local model directory (this repo has one
under `models/bge-small-en-v1.5`, which is git-ignored) or use `EMBEDDING_PROVIDER=hashing`
(non-semantic; do not evaluate with it).

### 4.3 Express API and worker (Node.js)

```powershell
cd apps\api
npm ci
npm run dev       # API on http://localhost:4000 (tsx watch)
```

For background processing, set `QUEUE_DRIVER=redis` in `.env` and start the worker in a
second terminal:

```powershell
cd apps\api
npm run worker    # tsx src/worker.ts
```

With `QUEUE_DRIVER=inline` the API processes jobs in-process right after upload — no
worker or Redis needed, suitable for tests and quick UI work.

### 4.4 Web frontend

```powershell
cd apps\web
npm ci
npm run dev       # Vite on http://localhost:5173, proxies nothing: calls VITE_API_BASE_URL
```

Set `VITE_API_BASE_URL=http://localhost:4000` in `.env` (or export it before `npm run
dev`). `CORS_ORIGINS` on the API must include `http://localhost:5173`, which is the default.

### 4.5 Whole stack with Docker

See `docs/deployment-guide.md`: `cp infrastructure/compose.env.example .env`, fill in
secrets, `docker compose up -d --build`.

## 5. How the pieces fit together

1. **Upload.** `POST /api/documents` (multipart) validates magic bytes, size, quotas and
   SHA-256 dedupe, stores the PDF through `services/storage.ts` (local disk or R2), creates
   a `Document` (`pending`) and a `ProcessingJob`, and enqueues the job (`src/queue`).
2. **Processing.** `jobs/documentProcessor.ts` (API inline or BullMQ worker) calls the
   engine `POST /internal/documents/process` with `user_id`, `document_id`, `storage_key`.
   The engine parses pages, chunks, embeds, upserts Qdrant points tagged with `user_id` and
   `document_id`, writes workspace files under `RAG_DATA_DIR/workspaces/<user_id>/`, and
   the worker marks the document `ready` (or `failed` with an error).
3. **Chat.** `POST /api/conversations/:id/messages` checks ownership, loads document scope
   and recent history (ordered by `createdAt`, tie-broken by `_id`), and calls the engine
   `POST /internal/chat` (streaming when `?stream=true` / SSE). The engine loads the
   per-user workspace, checks the answer cache, runs hybrid retrieval, generates with the
   LLM, verifies every quotation against the page reader, retries once on failure, caches
   only verified answers, and the API persists the assistant message and streams NDJSON/SSE
   events to the browser.
4. **Delete.** `DELETE /api/documents/:id` cancels/completes job handling, calls engine
   `DELETE /internal/documents/...`, removes the stored PDF and MongoDB records; engine
   deletion removes Qdrant rows for that user/document, workspace files and cache entries.

## 6. Code map

### `apps/api`

| Path | Responsibility |
|---|---|
| `src/index.ts` | HTTP server bootstrap, graceful shutdown |
| `src/worker.ts` | BullMQ worker entrypoint |
| `src/app.ts` | Express app: helmet, CORS allowlist, cookie-parser, request logging, routes |
| `src/config.ts` | Zod env schema + production safety checks |
| `src/db.ts`, `src/errors.ts`, `src/logger.ts` | Mongo connection, typed `AppError`s and error handler, pino logger |
| `src/models/index.ts` | Mongoose schemas: User, Session, Document, Conversation, Message, ProcessingJob, UsageRecord |
| `src/middleware/auth.ts`, `validate.ts` | Session auth + CSRF, Zod body/query validation |
| `src/routes/*.ts` | `auth`, `account`, `documents`, `conversations`, `usage`, `admin` |
| `src/services/*.ts` | `authService`, `accountService`, `documentService`, `conversationService`, `chatService`, `ragClient`, `storage`, `pdfUpload` |
| `src/schemas/index.ts` | Request schemas |
| `src/queue/` | Redis/BullMQ connection, queue creation, worker registration |
| `src/jobs/documentProcessor.ts` | Processing job with retry/failure bookkeeping |
| `scripts/smoke-api.mjs`, `scripts/smoke-isolation.mjs` | Live smoke scripts |

### `services/rag-engine/app`

| Path | Responsibility |
|---|---|
| `main.py` | FastAPI app factory |
| `api/routes.py`, `deps.py`, `schemas.py` | Internal routes, service-token dependency, Pydantic schemas |
| `config/settings.py` | Pydantic settings from env |
| `workspaces/store.py` | Per-user workspace: pages, chunks, meta, answer cache, id validation |
| `parsing/` | PDF page extraction (`pdf.py`), tables, text helpers, OCR fallback (`ocr.py`), parser facade (`parser.py`) |
| `chunking/` | Structure-aware chunk builders (`base`, `build`, `structure`, `tables`, `text`, `meta`) |
| `embeddings/provider.py` | `sentence-transformers`, Ollama, and hashing embedders |
| `retrieval/` | `bm25.py`, `vector.py` (Qdrant with `user_id` filter), `hybrid.py` (RRF), `rerank.py` |
| `generation/` | `prompt.py` (untrusted-passage system rules), `provider.py` (Ollama + OpenAI-compatible), `service.py` (answer loop, retry), `gate.py`, `router.py`, `condense.py`, `think.py`, `cache.py` |
| `verification/verify.py` | Exact-quote page verification with an injected page reader |
| `ingestion/pipeline.py` | Parse → chunk → embed → upsert workspace + Qdrant; document deletion |

### `apps/web/src`

| Path | Responsibility |
|---|---|
| `App.tsx`, `main.tsx` | Router, providers (QueryClient, auth) |
| `features/auth/` | Login/register pages, auth context, protected route |
| `features/dashboard/` | Dashboard stats and recent activity |
| `features/documents/` | Library, upload panel, status badges |
| `features/chat/` | Chat page, message bubbles, composer, document scope picker, citation cards, API/stream helpers |
| `features/pdf/` | PDF.js viewer sheet with quote highlight |
| `features/settings/`, `features/admin/` | Profile/usage settings, account deletion, admin gating |
| `lib/api.ts`, `lib/upload.ts`, `lib/stream.ts` | Fetch wrapper with CSRF/cookie handling, XHR upload progress, SSE parser |
| `components/ui/` | Button, card, field, sheet |
| `types.ts` | Shared API types |

## 7. Development workflow

1. Pick the next milestone item in `TRACKER.md`; read the relevant ADRs first.
2. Make focused changes that follow existing module boundaries and naming.
3. Update or add tests alongside the change (see `docs/testing-guide.md`).
4. Run the relevant suite and type checks:
   - engine: `python -m pytest -q` in `services/rag-engine`
   - API: `npm run typecheck && npm test` in `apps/api`
   - web: `npm run typecheck && npm test` in `apps/web`
5. For changes touching ingestion, chat, auth or storage, run the live smoke scripts
   against the real stack as well.
6. Record the outcome in `docs/implementation-progress.md` and update `TRACKER.md`
   checkboxes only after the acceptance criteria are verified. Add a copy-paste commit
   block.
7. If the change alters architecture, auth, storage or retrieval boundaries, add an ADR in
   `docs/architecture/decisions/` using the same `NNNN-title.md` format.

### Conventions

- **TypeScript:** ESM with `.js` extensions in relative imports (NodeNext), strict
  TypeScript, Zod for all external input, `AppError` subclasses for expected failures,
  pino for structured logs. Never trust client-supplied ownership or roles.
- **Python:** type hints throughout, pydantic settings, explicit dependency injection via
  `AnswerDeps`/`IngestionDeps` (tests replace providers/stores without monkeypatching
  internals), no hardcoded paths, no module-level mutable corpus state.
- **Tenancy:** every query, vector search, cache lookup and file path is scoped by the
  authenticated user id. Never accept a user id from request bodies; derive it from the
  session.
- **Secrets/logging:** never log passwords, tokens, cookies or full document contents.
  Structured logs include request ids, job ids, latencies and failure categories.
- **No placeholders:** buttons and endpoints must do real work; unverified answers are
  returned as `unverified`, never presented as grounded.

## 8. Debugging

- **API logs:** pino JSON logs to stdout; set `LOG_LEVEL=debug` for SQL-like details.
- **Engine logs:** structured logs from the FastAPI app; `/internal/health` reports
  readiness.
- **Inspect a workspace:** files live under `$RAG_DATA_DIR/workspaces/<user_id>/`
  (`pages/`, `chunks/`, `cache/`, `meta/`). Delete the directory only for a user you own
  and only after removing their documents through the API to keep Qdrant/Mongo consistent.
- **Reset local state:** stop services, delete `storage/`, `services/rag-engine/data/`
  (or the configured `RAG_DATA_DIR`) and the MongoDB `documind` database. Do not reset a
  database that holds anything you care about.
- **Embedding/model issues:** check that the model directory exists (`models/` is
  git-ignored) or set `EMBEDDING_MODEL_PATH`; `hashing` embeddings are for tests only.
- **Queue issues:** confirm Redis is reachable at `REDIS_URL`; the API and worker must use
  the same Redis database number (`/0` by default, tests use `/15` and inline mode).

## 9. Git workflow

The repository keeps one commit per milestone; `TRACKER.md` contains the exact `git add` /
`git commit` block for every milestone M0–M8. Commit in milestone order. Keep `.env`,
`storage/`, `services/rag-engine/data/`, `evaluation/.work/`, `models/` and
`node_modules/` out of git — `.gitignore` already covers them. Do not push without the
owner's explicit authorization.
