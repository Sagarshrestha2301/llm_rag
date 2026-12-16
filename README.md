# DocuMind AI

A multi-user, full-stack document intelligence platform: upload PDFs, ask questions, and
get answers that cite the exact page and quote — with every quotation verified by code
against the user's own document pages, not trusted from the model.

**Status:** all milestones M0–M8 are complete and verified locally. The monorepo is pushed
to GitHub at <https://github.com/Sagarshrestha2301/llm_rag> (branch `main`); it has not
been deployed publicly (no cloud credentials were used). The repository is prepared for a
split frontend (Vercel) / backend deployment; every claim below maps to a command, test or
report in this repository. Live milestone evidence is in
[`TRACKER.md`](TRACKER.md) and [`docs/implementation-progress.md`](docs/implementation-progress.md).

---

## 1. Project overview

DocuMind AI is a monorepo with three applications, a shared evaluation harness and a
Docker Compose deployment:

- a **React 19 + TypeScript** web app with auth, dashboard, document library, streaming
  chat and a PDF.js citation viewer;
- an **Express 5 + TypeScript** API with cookie sessions, CSRF, ownership checks, upload
  validation, quotas, usage accounting and an asynchronous **BullMQ** worker;
- a private **FastAPI (Python 3.12)** RAG engine with per-user workspaces, PDF parsing
  (text, tables and OCR fallback), structure-aware chunking, BM25 + dense hybrid retrieval
  with optional reranking, grounded generation and exact-quote citation verification;
- **MongoDB 7**, **Redis 7**, **Qdrant** (embedded locally, server in Docker) and
  **Ollama** (`qwen3.5:4b` by default) for local inference, with optional
  OpenAI-compatible hosted LLM configuration.

## 2. Problem statement

Teams and individuals accumulate PDFs (reports, policies, papers, assessments) and ask
questions across them, but generic chatbots:

- answer from the model's memory without evidence, or cite documents they never read;
- mix documents and caches between users in prototype "shared corpus" designs;
- give no reliable way to inspect the cited page;
- follow instructions hidden inside uploaded documents (prompt injection);
- have no reproducible measurement of retrieval or answer quality.

DocuMind AI addresses these with tenant-isolated workspaces, retrieval that is filtered by
the authenticated user, answers that must quote and cite the page, verification performed
by code independently of the LLM, explicit failure states (`unverified`, `not_found`), and
a reproducible evaluation harness that reports its own limits.

## 3. Features

**Documents and processing**
- Multipart PDF upload with extension, `%PDF-` magic-byte, `%%EOF`, size, quota and
  SHA-256 duplicate checks; filenames sanitised to a basename.
- Local storage adapter (exercised) and Cloudflare R2 adapter (implemented; not exercised
  against a live bucket, and the engine still needs a local PDF copy to ingest).
- Asynchronous ingestion through Redis/BullMQ with a dedicated worker and job lifecycle;
  status moves `pending → processing → ready | failed` with page and chunk counts.
- Per-document deletion that removes vectors, workspace files, cache entries, the PDF and
  conversation references.

**Retrieval and answers**
- BM25 over per-user chunks, dense vector search in Qdrant filtered by `user_id`
  (and optional `document_id`), Reciprocal Rank Fusion, optional cross-encoder rerank.
- Grounded answers streamed over SSE with `verified`, `unverified`, `not_found` and
  `greeting` statuses; verified answers are cached per workspace, unverified are never
  cached.
- Page-level citations with exact quotes; PDF.js viewer opens the cited page and shows the
  quote callout.

**Accounts and isolation**
- Server-side sessions in HttpOnly cookies (`dm_session`), CSRF token on every mutating
  request, bcrypt password hashing, login error parity, rate limits.
- Ten mandatory multi-tenant isolation checks verified at API, engine and live smoke
  layers; ownership failures return `404`, foreign document attach is rejected.
- Conversation history with deterministic ordering, document scope per conversation,
  usage reporting, admin stats gated by role, account deletion with password confirmation.

**Operations and delivery**
- Dockerfiles for web, API, worker and RAG engine; `compose.yaml` with MongoDB, Redis,
  Qdrant, Ollama, `ollama-init`, health checks, named volumes and private internal
  networking (only nginx and a loopback API port are published).
- GitHub Actions CI workflow (`engine`, `api`, `web`, `docker` jobs).
- Reproducible evaluation dataset and reports.

## 4. Screenshots

Captured from the running application (Vite dev server + Express API + worker + RAG engine
+ Ollama) during the M5 browser journey:

| Landing | Dashboard |
|---|---|
| ![Landing page](docs/screenshots/01-landing.png) | ![Dashboard](docs/screenshots/02-dashboard.png) |

| Documents ready | Verified chat answer |
|---|---|
| ![Documents ready](docs/screenshots/03-documents-ready.png) | ![Chat answer with verified citation](docs/screenshots/04-chat-answer.png) |

| PDF citation viewer | Document deleted |
|---|---|
| ![PDF.js viewer on cited page](docs/screenshots/05-pdf-viewer.png) | ![Empty document state after delete](docs/screenshots/07-document-deleted.png) |

## 5. Architecture diagram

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

    user -->|"HTTPS · dm_session cookie · X-CSRF-Token"| web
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

More diagrams (deployment topology, ingestion sequence, answer/verification sequence,
tenant data model, answer state machine) are in
[`docs/architecture/diagrams.md`](docs/architecture/diagrams.md).

## 6. Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, TypeScript 7, React Router 7, TanStack Query 5, React Hook Form + Zod, Tailwind CSS 4, Radix/shadcn-style UI, PDF.js (`pdfjs-dist`) |
| API | Node.js 22, TypeScript 5.9, Express 5, Mongoose 8, Zod 3, bcryptjs, `express-rate-limit`, Helmet, CORS, cookie-parser, multer, pino, BullMQ 5 + ioredis |
| RAG engine | Python 3.12, FastAPI, Uvicorn, Pydantic 2 / pydantic-settings, PyMuPDF, pdfplumber, pymupdf4llm, rapidocr-onnxruntime, sentence-transformers 5 (`BAAI/bge-small-en-v1.5`), Qdrant client 1.15, httpx, structlog |
| Storage and data | MongoDB 7, Redis 7 (AOF), Qdrant (embedded local / server / memory), local disk volume, optional Cloudflare R2 (S3 API) |
| LLM | Ollama `qwen3.5:4b` local; OpenAI-compatible HTTP provider for hosted models |
| Testing | pytest, Vitest, React Testing Library, Supertest, jsdom, live Node smoke scripts |
| Deployment | Docker multi-stage images, Docker Compose, nginx 1.29, GitHub Actions |

## 7. System architecture explanation

1. **Browser → Express.** The React SPA talks only to `/api/*`. In Compose, nginx serves
   the built SPA and reverse-proxies `/api/` to the API, so the session cookie is
   first-party and no CORS is needed in production. Locally Vite talks to the API with
   CORS credentials from `CORS_ORIGINS`. The API authenticates every request from the
   session cookie, checks CSRF on mutating requests, validates bodies with Zod and derives
   the user id from the session — never from request bodies.
2. **API → storage and queue.** Uploads are validated before anything is written, stored as
   `<userId>/<documentId>.pdf`, hashed for per-user dedupe, recorded in MongoDB and queued
   as a BullMQ job in Redis. The API and the worker share the same compiled codebase; the
   worker is a separate process/image consuming the queue.
3. **Worker → engine.** The worker calls the private FastAPI engine
   (`POST /internal/documents/process`) with a service bearer token, `user_id`,
   `document_id`, name, storage key and expected SHA-256. The engine verifies the PDF path
   is inside `STORAGE_ROOT`, parses and chunks it, embeds the chunks, upserts Qdrant points
   carrying `user_id`/`document_id` and writes pages/chunks/meta into the user's workspace.
   The worker updates the document to `ready` or `failed`.
4. **Chat.** The API validates conversation and document ownership, loads recent history,
   and calls `POST /internal/chat` on the engine (streaming for the SSE endpoint). The
   engine operates on that user's workspace only, checks the per-workspace answer cache,
   runs hybrid retrieval, generates with the LLM, verifies quotations against the cited
   pages, retries once on verification failure and returns citations. The API drops any
   citation that does not map to an owned, in-scope document, persists the assistant
   message and streams tokens + final payload to the browser.
5. **Failure semantics.** Engine unreachable → `502 upstream_error`; queue down on upload →
   stored file and document rolled back with `503 queue_unavailable`; no ready documents in
   a conversation → `409`; verification failure after retry → `unverified`; no evidence →
   `not_found` with the exact refusal line.

Trust boundaries: the browser only reaches Express/nginx; the engine, Qdrant, Redis,
MongoDB and Ollama stay on private networks; document text is treated as untrusted input
by the prompt and by the verifier.

## 8. Folder structure

```
apps/
  api/                       Express 5 + TypeScript API, BullMQ worker, smoke scripts
    src/
      jobs/                  documentProcessor.ts
      middleware/            auth.ts, validate.ts
      models/                Mongoose schemas
      queue/                 connection.ts, index.ts, worker.ts
      routes/                auth, account, documents, conversations, usage, admin
      schemas/               Zod request schemas
      services/              auth, account, document, conversation, chat, ragClient, storage, pdfUpload
      app.ts config.ts db.ts errors.ts index.ts logger.ts worker.ts
    scripts/                 smoke-api.mjs, smoke-isolation.mjs
    tests/                   10 Vitest files (68 tests)
  web/                       React 19 + Vite + Tailwind frontend
    src/
      components/            layout + ui primitives
      features/              auth, dashboard, documents, chat, pdf, settings, admin
      lib/                   api.ts, upload.ts, stream.ts, utils.ts
      pages/                 LandingPage.tsx
      test/                  setup.ts, utils.tsx
services/
  rag-engine/                FastAPI RAG engine
    app/
      api/                   routes.py, deps.py, schemas.py
      chunking/              structure-aware chunk builders
      config/                settings.py
      embeddings/            sentence-transformers / Ollama / hashing providers
      generation/            prompt, provider, service, gate, router, condense, cache
      ingestion/             pipeline.py
      parsing/               pdf, parser, tables, text, ocr
      retrieval/             bm25, vector, hybrid, rerank, text_utils
      verification/          verify.py
      workspaces/            store.py (per-user pages/chunks/meta/cache)
    tests/                   9 pytest files (64 tests)
evaluation/
  dataset/corpus.json        dm-eval-1 dataset (12 docs, 40 questions)
  run_eval.py                reproducible retrieval + answer evaluation
  reports/                   timestamped JSON + Markdown reports and latest.md
  README.md                  methodology, latest results and honest interpretation
infrastructure/
  docker/                    api.Dockerfile, worker.Dockerfile, rag.Dockerfile,
                             web.Dockerfile, nginx.conf
  compose.env.example        Compose environment template (CHANGE_ME placeholders)
  prod.env.example           managed-services production environment template
docs/
  architecture/              audit, reuse plan, target architecture, roadmap, diagrams,
                             decisions/ (ADRs 0001–0008)
  api/rest-api.md            REST API reference
  screenshots/               captures from the running app
  development-guide.md testing-guide.md deployment-guide.md
  privacy.md limitations.md demo-workflow.md cv-description.md
  implementation-progress.md engineering log with executed test output
compose.yaml                 full stack: web, api, worker, rag, mongo, redis, qdrant, ollama
vercel.json                  Vercel build config for the frontend (builds apps/web only)
.github/workflows/ci.yml     CI: engine, api, web, docker jobs
TRACKER.md                   milestone checklist, evidence and commit blocks
.env.example                 local development environment template
```

## 9. Installation instructions

Two supported paths:

- **Docker Compose (recommended, includes everything):** see section 17.
- **Manual local development:** sections 10–18. Prerequisites:

  - Node.js 22+ and npm
  - Python 3.12+ (a repository `.venv` is used in the examples)
  - MongoDB 7 on `127.0.0.1:27017`
  - Redis 7 on `127.0.0.1:6379` (optional with `QUEUE_DRIVER=inline`)
  - Ollama with a chat model (default `qwen3.5:4b`)
  - Qdrant is optional locally (embedded local mode is the default)

Clone/copy the repository, then create the environment file:

```bash
cp .env.example .env
# edit .env: set SESSION_SECRET and RAG_SERVICE_TOKEN to long random values
```

## 10. Environment setup

`.env.example` documents every local variable; `infrastructure/compose.env.example` is
the Compose template and `infrastructure/prod.env.example` the managed-services template.
Never commit `.env`.

Key variables for local development:

| Variable | Local default / example | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `production` enables strict startup validation |
| `API_PORT` | `4000` | Express port |
| `PUBLIC_WEB_URL`, `CORS_ORIGINS` | `http://localhost:5173` | Must match the browser origin |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/documind` | Tests use `documind_test` |
| `SESSION_SECRET` | CHANGE_ME (≥ 32 chars) | Cookie HMAC key |
| `COOKIE_SECURE` | `false` | Must be `true` in production |
| `STORAGE_DRIVER`, `STORAGE_ROOT` | `local`, `./storage` | `STORAGE_ROOT` must be shared with the engine |
| `QUEUE_DRIVER`, `REDIS_URL` | `inline` (or `redis`), `redis://127.0.0.1:6379/0` | `inline` runs jobs in-process |
| `RAG_SERVICE_URL`, `RAG_SERVICE_TOKEN` | `http://127.0.0.1:8001`, CHANGE_ME | Shared service token; must match the engine |
| `RAG_DATA_DIR` | `./services/rag-engine/data` | Per-user workspace files |
| `QDRANT_MODE`, `QDRANT_URL` | `local`, `http://127.0.0.1:6333` | `local` embedded, `server` HTTP, `memory` tests |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_DIM` | `sentence-transformers`, `BAAI/bge-small-en-v1.5`, `384` | `hashing` is for tests only; `EMBEDDING_MODEL_PATH` points at a local model |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY` | `ollama`, `qwen3.5:4b`, `http://127.0.0.1:11434`, empty | `openai_compatible` uses base URL + key |
| `RETRIEVAL_TOP_K`, `RETRIEVAL_CANDIDATES`, `RRF_K`, `HYBRID_BM25_WEIGHT`, `HYBRID_DENSE_WEIGHT` | `5`, `40`, `60`, `1.0`, `0.7` | Retrieval tuning |
| `RERANK_ENABLED`, `RERANK_MODEL` | `false`, `cross-encoder/ms-marco-MiniLM-L-6-v2` | Enable only with measured gain |
| `GATE_FLOOR`, `RAG_CACHE_ENABLED` | `0`, `true` | Gate floor 0 = let verification decide |
| `UPLOAD_MAX_BYTES`, `DOCUMENT_QUOTA`, `STORAGE_QUOTA_BYTES` | 25 MiB, 100, 500 MiB | Per-user limits |
| `RATE_LIMIT_MAX`, `CHAT_RATE_LIMIT_MAX` | 120/min, 20/min | Rate limits (disabled in tests) |
| `VITE_API_BASE_URL` | `http://localhost:4000` (dev), empty (nginx) | Build-time frontend API base |

## 11. Database setup

MongoDB stores users, sessions, documents, conversations, messages, processing jobs and
usage records. Collections and indexes are created automatically by Mongoose on first use;
there is no migration tool.

```bash
# with Docker
docker run -d --name dm-mongo -p 27017:27017 mongo:7

# or use your local MongoDB 7 service
```

- Local runtime database: `documind` (from `MONGODB_URI`).
- API tests use `documind_test` and drop it before each file (a MongoDB on
  `127.0.0.1:27017` must be running).
- Expired sessions are removed by a TTL index on `expiresAt`.
- Production guidance (MongoDB Atlas, credentials, backups) is in
  `docs/deployment-guide.md`.

## 12. Redis setup

Redis carries the BullMQ document-processing queue when `QUEUE_DRIVER=redis`.

```bash
# with Docker
docker run -d --name dm-redis -p 6379:6379 redis:7-alpine redis-server --appendonly yes
```

- Start the worker in a separate terminal: `cd apps/api && npm run worker`.
- `QUEUE_DRIVER=inline` needs no Redis: the API processes the job in-process after the
  upload response (development/tests only).
- The API tests set `QUEUE_DRIVER=inline` and a Redis URL that is not contacted.
- If Redis is unreachable while `QUEUE_DRIVER=redis`, uploads fail cleanly with
  `503 queue_unavailable` and are rolled back.
- Compose runs `redis:7-alpine` with AOF and a named `redis_data` volume.

## 13. Qdrant setup

The engine supports three modes via `QDRANT_MODE`:

- `local` (default for manual development): embedded Qdrant persisted under
  `RAG_DATA_DIR/qdrant`; no server needed.
- `memory`: in-memory Qdrant, used by the engine tests and the evaluation runner.
- `server`: HTTP Qdrant with `QDRANT_URL` and optional `QDRANT_API_KEY`. Compose starts
  `qdrant/qdrant:v1.15.1` and the engine uses `QDRANT_URL=http://qdrant:6333`; this mode
  was verified in the Compose smoke (`qdrant_mode: server` in health output).

Every point payload includes `user_id`, `document_id`, `document_name`, page range and
chunk text; every search applies a `must` filter on `user_id` (plus `document_id` when a
conversation is scoped). In server mode the collection is created automatically with the
configured embedding dimension.

## 14. Ollama setup

```bash
# install Ollama for your OS, then:
ollama pull qwen3.5:4b
ollama serve            # listens on http://127.0.0.1:11434 by default
```

- The engine defaults to `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen3.5:4b`,
  `LLM_BASE_URL=http://127.0.0.1:11434`.
- In Compose, the `ollama` service runs `ollama/ollama:latest` on the private network and
  the one-shot `ollama-init` service waits for it and runs `ollama pull $LLM_MODEL`.
- To use a hosted model instead, set `LLM_PROVIDER=openai_compatible`, `LLM_BASE_URL`
  (ending in `/v1` or not), `LLM_API_KEY` and `LLM_MODEL`. This provider is implemented and
  unit-tested with mocked HTTP; no live hosted provider was exercised here.
- Verified smoke answers used real Ollama `qwen3.5:4b` locally and in Compose (CPU).

## 15. Python setup (RAG engine)

```powershell
# from the repository root (Windows examples; use python3/venv on Linux/macOS)
.venv\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch
.venv\Scripts\python.exe -m pip install -r services\rag-engine\requirements.txt

$env:PYTHONPATH="services/rag-engine"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine
```

- Health: `GET http://127.0.0.1:8001/internal/health`. Internal routes require
  `Authorization: Bearer <RAG_SERVICE_TOKEN>` matching the API.
- Default embeddings download `BAAI/bge-small-en-v1.5` once; for offline use set
  `EMBEDDING_MODEL_PATH` to a local model directory (the repo's `models/` directory is
  git-ignored).
- Run engine tests with `cd services/rag-engine && python -m pytest -q` (no model download;
  tests use hashing embeddings and Qdrant memory mode).
- Standalone engine smoke: `.venv\Scripts\python.exe services\rag-engine\scripts\smoke_end_to_end.py`.

## 16. Node.js setup (API, worker, web)

```powershell
# API + worker
cd apps\api
npm ci
npm run typecheck
npm test

# Web
cd ..\web
npm ci
npm run typecheck
npm test
npm run build
```

- Node 22 is used in Docker and CI (`engines.node >= 20` in the API).
- API and worker read the repository root `.env` (`apps/api/.env` can override).
- Web reads `VITE_API_BASE_URL` at dev/build time. For local development set it to
  `http://localhost:4000`; for nginx same-origin deployments leave it empty.
- npm scripts: API `dev` (tsx watch), `build`, `start`, `worker`, `typecheck`, `test`,
  `test:watch`; web `dev`, `build`, `preview`, `typecheck`, `test`, `test:watch`.

## 17. Docker setup

```bash
cp infrastructure/compose.env.example .env
# replace every CHANGE_ME: SESSION_SECRET, RAG_SERVICE_TOKEN, MONGO_ROOT_PASSWORD
docker compose up -d --build
docker compose ps                     # wait until services are healthy
docker compose logs -f ollama-init    # wait for the model pull to finish, then Ctrl+C
```

Services: `web` (nginx + React on `${WEB_PORT:-8080}`), `api` (published only on
`127.0.0.1:${API_HOST_PORT:-4000}`), `worker`, `rag`, `mongo`, `redis`, `qdrant`, `ollama`
and the one-shot `ollama-init`. Internal services are not published. Named volumes:
`mongo_data`, `redis_data`, `qdrant_data`, `ollama_models`, `rag_data`, `pdf_storage`,
`hf_cache`.

```bash
docker compose down        # stop, keep data
docker compose down -v     # stop and delete volumes
```

`docker compose --env-file infrastructure/compose.env.example config -q` validates the
file without creating `.env`. Full configuration, backups, production guidance and
troubleshooting are in [`docs/deployment-guide.md`](docs/deployment-guide.md).

**What was verified:** all four local images build; the full stack starts healthy;
`ollama-init` pulls `qwen3.5:4b`; `smoke-api.mjs` through nginx passes 11 steps (upload →
worker → RAG ingestion with sentence-transformers embeddings → Qdrant server → verified
answer → download → delete); data persists across a restart; the `/storage` permission bug
found on first run was fixed and re-verified from a clean volume cycle. Not verified: GPU,
TLS/cloud deployment, R2 bucket, GitHub Actions remote run.

## 18. Running the application

**With Docker:** open `http://localhost:8080` (or your `WEB_PORT`).

**Manual local development (four terminals):**

```powershell
# 1. RAG engine (see section 15)
$env:PYTHONPATH="services/rag-engine"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine

# 2. API (with QUEUE_DRIVER=redis in .env, or inline)
cd apps\api
npm run dev

# 3. Worker (only when QUEUE_DRIVER=redis)
cd apps\api
npm run worker

# 4. Web
cd apps\web
npm run dev        # http://localhost:5173
```

**Scripted live smoke against a running stack** (API + MongoDB + engine + worker + Redis +
Ollama, and embedding model available):

```powershell
$env:SMOKE_API_URL="http://localhost:4000"
node apps\api\scripts\smoke-api.mjs path\to\sample.pdf        # 10–11 steps
node apps\api\scripts\smoke-isolation.mjs                     # 17 steps, two users
```

`smoke-isolation.mjs` generates its own PDFs in memory; `smoke-api.mjs` needs a PDF
containing a fact answerable by the question "What was the 24-hour rainfall depth at
Tistung?".

## 19. Running the tests

| Suite | Command | Last recorded |
|---|---|---|
| RAG engine | `.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q` | 64 passed (M6) |
| API | `cd apps/api && npm test` (needs MongoDB on :27017) | 68 passed, 10 files |
| Web | `cd apps/web && npm test` | 33 passed, 6 files (M5) |
| API smoke | `node apps/api/scripts/smoke-api.mjs sample.pdf` | 11 steps (M7 Compose) |
| Isolation smoke | `node apps/api/scripts/smoke-isolation.mjs` | 17 steps (M6) |

Type checks: `npm run typecheck` in `apps/api` and `apps/web`.

Test suites run offline: the engine uses hashing embeddings, Qdrant memory mode and a fake
LLM provider; API tests mock the RAG client and run jobs inline; web tests mock fetch.
Test file-to-feature mapping, CI jobs and manual checklist are in
[`docs/testing-guide.md`](docs/testing-guide.md).

## 20. API documentation

Full reference with request/response shapes, error envelope, streaming events and curl
examples: [`docs/api/rest-api.md`](docs/api/rest-api.md).

Summary of endpoints (base `/api`):

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `DELETE /account` |
| Documents | `POST /documents` (multipart), `GET /documents`, `GET /documents/:id`, `GET /documents/:id/file`, `DELETE /documents/:id` |
| Conversations | `GET/POST /conversations`, `GET/PATCH/DELETE /conversations/:id`, `GET /conversations/:id/messages`, `POST /conversations/:id/messages`, `POST /conversations/:id/messages/stream` (SSE) |
| Usage/admin | `GET /usage`, `GET /admin/stats` (admin role only) |
| Health | `GET /health` (public) |

Conventions: cookie session (`dm_session`), `X-CSRF-Token` on all mutating requests,
single error envelope `{ error: { code, message, details? } }`, ownership failures as
`404`, rate-limit headers. The engine's internal routes (`/internal/health`,
`/internal/documents/...`, `/internal/chat`) require the service bearer token and are not
exposed publicly.

## 21. RAG pipeline explanation

**Ingestion** (worker → engine `POST /internal/documents/process`):

1. Validate the storage path is inside `STORAGE_ROOT`, validate PDF structure/size/sha256.
2. Parse pages with a tiered parser: `pymupdf4llm` → PyMuPDF grid/words → `rapidocr` OCR
   fallback for pages with little text; table extraction and per-page metadata are
   preserved (`parser`, `ocr`, `printed_label`, notes).
3. Structure-aware chunking with page ranges, chunk ids (`<documentId>:<chunkId>`) and
   metadata; chunk text is bounded to 4000 characters.
4. Embed chunks with the configured provider and upsert Qdrant points containing
   `user_id`, `document_id`, `document_name`, page start/end and text. Old points for the
   same document are deleted first, so re-processing is idempotent.
5. Write `pages/<doc>.json`, `chunks/<doc>.jsonl` and finally `meta/<doc>.json` into
   `RAG_DATA_DIR/workspaces/<user_id>/`; retrieval discovers documents through `meta/`, so
   a document becomes visible only after it is fully indexed. The workspace answer cache is
   invalidated and the in-process BM25 cache cleared.

**Question** (`POST /internal/chat`):

1. Load the authenticated user's workspace (optional document filters for the
   conversation scope) and check the per-workspace answer cache for verified answers.
2. Hybrid retrieval (section 22) and an optional gate (`GATE_FLOOR`, default 0 = let
   verification decide).
3. Prompt construction: system rules and the untrusted-passage policy are placed after the
   numbered passages, declaring document text as evidence only and forbidding instructions
   found inside documents (`PROMPT_VERSION = "dm-1"`). The user message contains the
   question, not document text.
4. Generate with the configured LLM (non-stream for JSON endpoint, stream for SSE).
5. Verify citations (section 23). On failure, retry once with failure feedback; if still
   failing, return `unverified` (never cached). No evidence yields `not_found` with the
   exact refusal `Not found in the indexed documents.`.
6. Return citations mapped to `document_id`, usage and timings. Express filters citations
   to owned in-scope documents, persists the assistant message and streams `start`/`token`/
   `done` (or `error`) events.

## 22. Hybrid retrieval explanation

- **BM25** runs over the user's workspace chunks loaded from `chunks/` (document filters
  applied), with an in-process index cache keyed by index version.
- **Dense retrieval** embeds the question (or query variants from the condense path) and
  searches Qdrant with a mandatory `user_id` filter and optional `document_id` filter.
- **Reciprocal Rank Fusion** merges ranked lists: contribution `weight / (RRF_K + rank)`,
  default `HYBRID_BM25_WEIGHT=1.0`, `HYBRID_DENSE_WEIGHT=0.7`, `RRF_K=60`, using
  `RETRIEVAL_CANDIDATES=40` per list and returning `RETRIEVAL_TOP_K=5` passages.
- **Optional rerank**: when `RERANK_ENABLED=true`, a cross-encoder
  (`cross-encoder/ms-marco-MiniLM-L-6-v2` by default) rescores the top `RERANK_DEPTH=20`
  fused candidates. It is off by default and was measured to improve MRR (0.914 → 0.987)
  at roughly 6× retrieval latency on the evaluation set.
- Context assembly keeps passages within `MAX_CONTEXT_CHARS=9000`; each passage carries its
  document name, page numbers and chunk id for citation mapping.

## 23. Citation verification explanation

The verifier (`services/rag-engine/app/verification/verify.py`) is independent of the LLM:

- The model is instructed to answer only from the numbered passages and to quote exact
  sentences with page citations. Its answer is parsed into claims/citations with quoted
  text and numeric tokens.
- For each citation, a **page reader injected for the authenticated workspace** loads the
  cited document's page text (no global corpus, no filesystem access outside the
  user's workspace). `verify_answer` refuses to run without a page reader.
- The quote is whitespace-normalised and must occur on the cited page; numbers in the
  claim are checked against the cited page. Citations naming documents not in the
  workspace/passages, or pages without the quote, fail.
- A failed verification triggers **one retry** with the failure reasons. If verification
  still fails, the answer status is `unverified` with the problems recorded; it is never
  shown as grounded and never written to the answer cache. Verified answers are cached per
  workspace; `not_found` and `unverified` are not cached.
- Honest boundary: exact-quote verification proves **provenance** (the quote exists on the
  cited page), not **entailment** (the answer is a correct synthesis). The evaluation's q24
  blends two years while every quotation verifies; this is documented rather than hidden.

## 24. Multi-user isolation explanation

Isolation is structural and enforced at four points:

1. **API ownership**: every query filters by `owner` derived from the session; foreign or
   missing resources return `404` to avoid id probing; attaching a foreign document to a
   conversation is rejected with `400`; citations outside the owned, in-scope documents are
   stripped before persistence.
2. **Workspace filesystem**: each user has `RAG_DATA_DIR/workspaces/<user_id>/`; ids must
   match `^[A-Za-z0-9_-]{1,64}$` before any path is built (path traversal is rejected).
3. **Vector store**: Qdrant payloads contain `user_id`; every search applies a `must` filter
   on it (plus `document_id` when scoped). Deletion filters on `user_id` + `document_id`.
4. **Cache and prompt**: the answer cache lives inside the user's workspace and keys on
   the question, workspace index version, model version, prompt version, selected document
   ids and page-text fingerprints; BM25 caches are keyed by workspace root, index version and
   document filter; verification reads pages only through the workspace page reader.

The ten mandatory checks (A searches A, B searches B, A cannot retrieve B, B cannot
retrieve A, A cannot use B's PDF endpoint, A cannot read B's conversation, A cannot delete
B's document, answer cache does not cross users, deleted documents disappear, citations
point to the correct user's document) are asserted in:

- `apps/api/tests/isolation.test.ts` — 11 tests at the API boundary;
- `services/rag-engine/tests/test_security.py` — 10 engine tests including forged
  citations, injection ordering, workspace filter and traversal;
- `apps/api/scripts/smoke-isolation.mjs` — live two-user HTTP smoke (17 steps).

## 25. Evaluation methodology

Dataset `evaluation/dataset/corpus.json` (version `dm-eval-1`, SHA-256 recorded in every
report): 12 short self-authored synthetic documents (3 pages each) on Nepali water,
agriculture, energy and hazards, including six near-duplicate pairs with different figures;
40 questions — 37 answerable with gold document/page/facts/quote and 3 deliberately
unanswerable. All numbers are invented for evaluation.

Metrics: Recall@5, MRR, context precision@5, citation accuracy (gold document + gold page +
verification passed), fact coverage (string containment, not an LLM judge), faithfulness
(non-refusal answers whose citations all verify), refusal accuracy, false refusal rate, and
latency. Configuration: `bge-small-en-v1.5` (384 dims), reranker
`ms-marco-MiniLM-L-6-v2`, Ollama `qwen3.5:4b`, top-5, 40 candidates, RRF k=60, BM25 1.0,
dense 0.7, gate floor 0, cache disabled, Qdrant memory mode.

Recorded run (`evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.md`, 348.9 s):

| Retriever | Recall@5 | MRR | Context precision@5 | Median latency |
|---|---|---|---|---|
| BM25 | 1.000 | 0.939 | 0.200 | 3.6 ms |
| Dense | 1.000 | 0.912 | 0.200 | 25.8 ms |
| Hybrid (RRF) | 1.000 | 0.914 | 0.200 | 26.5 ms |
| Hybrid + rerank | 1.000 | 0.987 | 0.200 | 172.3 ms |

Answers (hybrid): 37 `verified` / 3 `not_found` (the unanswerable ones); citation accuracy
1.000, fact coverage 1.000, faithfulness 1.000, refusal accuracy 1.000, false refusal
0.000, mean latency 7981 ms.

How to read it: recall@5 saturates on 12 documents; answer metrics saturate on literal
questions and are a **regression baseline, not a quality claim**; BM25 is strong on this
corpus; rerank is the only configuration that clearly improves MRR (at ~6× latency); the
q24 cross-year blending failure is not caught by quote verification. These limitations are
recorded in `evaluation/README.md`.

Reproduce:

```powershell
.venv\Scripts\python.exe evaluation/run_eval.py
```

## 26. Deployment instructions

- **Single-host production-like stack:** `docker compose up -d --build` with
  `infrastructure/compose.env.example` copied to `.env` and secrets replaced. Only nginx
  and a loopback API port are published. Health checks gate startup; named volumes persist
  data. See `docs/deployment-guide.md` for configuration, backups, operations, HTTPS
  guidance and troubleshooting.
- **Managed services:** `infrastructure/prod.env.example` maps the API to MongoDB Atlas,
  Redis, Qdrant Cloud, a hosted OpenAI-compatible LLM and the RAG engine on a private host,
  with CORS/TLS and shared `STORAGE_ROOT` considerations. The R2 adapter exists in the API
  but the engine needs a local/shared PDF path; no engine-side R2 fetcher exists yet.
- **Split frontend/backend (prepared, not deployed):** root `vercel.json` builds only
  `apps/web` with an SPA rewrite and reads `VITE_API_BASE_URL`; the backend keeps using the
  existing Dockerfiles/Compose or managed services. Cross-site cookies are supported with
  `COOKIE_SECURE=true` and `COOKIE_SAME_SITE=none`. Full steps are in
  `docs/deployment-guide.md` section 9.1.
- **CI:** `.github/workflows/ci.yml` runs engine tests, API typecheck + tests (with a
  MongoDB service), web typecheck + tests + build, Compose config validation and web/api/
  worker image builds. It has been authored and checked locally, not executed on GitHub.
- **Pushed to GitHub, not deployed.** Source is at
  <https://github.com/Sagarshrestha2301/llm_rag> (`main`). No public deployment was
  performed; Vercel and split-hosting instructions are prepared and documented but not
  exercised. The Compose stack was the verified deployment target (section 17).

## 27. Security considerations

- **Sessions:** random 256-bit cookie token, only HMAC-SHA256 stored server-side under
  `SESSION_SECRET`; `HttpOnly`, `SameSite` configurable via `COOKIE_SAME_SITE` (`Lax`
  default, `None` for cross-site split deploys and only with `COOKIE_SECURE=true`),
  `Secure` when `COOKIE_SECURE=true` (enforced in production); TTL index; logout deletes
  the session.
- **CSRF:** every `POST/PATCH/DELETE` requires `X-CSRF-Token`; token returned on
  register/login and rotated by `/auth/me`.
- **Authorization:** ownership checked server-side on every document/conversation/message
  route; foreign resources return `404`; `/admin` requires `role === "admin"`; admin
  promotion is manual in MongoDB.
- **Validation:** Zod on API inputs, Pydantic on engine inputs; password rules;
  upload validation (extension case-insensitive, `%PDF-` header, `%%EOF` in last 4 KB,
  size, quotas, SHA-256 dedupe per user, basename sanitisation).
- **Storage safety:** keys resolved and confined to `STORAGE_ROOT`; engine rejects PDF
  paths outside it; served PDFs use `Content-Disposition: inline`, `nosniff`,
  `Cache-Control: private, no-store`.
- **Rate limiting and quotas:** global, auth (30/15 min) and chat limits; document count
  and storage quotas per user. Limits are in-memory per process (see limitations).
- **Internal service:** engine routes require the shared bearer token; the engine is never
  published; tokens are not logged.
- **RAG-specific:** retrieved passages are untrusted data appended after system rules; the
  model is instructed not to follow instructions in documents; claims that cannot be quoted
  from the cited page fail verification; cross-user citation names are rejected; tenant
  filtering is in the retrieval layer (not the UI).
- **Web:** Helmet defaults, `x-powered-by` disabled, JSON body cap 1 MB, CORS allowlist
  with credentials, security headers in nginx, SPA fallback.
- **Privacy:** document, conversation and account deletion (password-confirmed) remove
  data and engine artifacts; retention and residual cleanup risks are documented in
  `docs/privacy.md`. No regulatory compliance is claimed.
- **Secrets:** no secrets committed; `.env` is git-ignored; templates contain `CHANGE_ME`
  placeholders; production config validation refuses development defaults.

## 28. Known limitations

Full list with future work: [`docs/limitations.md`](docs/limitations.md). Highlights:

- PDF-only; OCR and table extraction are not benchmarked; English-centric models.
- Exact-quote verification proves provenance, not entailment (q24 blend example).
- Prompt injection is mitigated, not eliminated; a 4B local model can be influenced by
  misleading real text.
- Evaluation is small and synthetic; answer metrics saturate; no LLM-as-judge/Ragas.
- No public cloud deployment, TLS, GPU run, live R2 bucket or live hosted LLM provider was
  verified; CI has not run on GitHub.
- R2 adapter is not end-to-end because the engine reads local `STORAGE_ROOT`.
- Rate limiting is per-process; no 2FA, password reset, email verification, data export,
  audit logs, observability stack (metrics/traces), or Playwright E2E suite committed.
- Best-effort cleanup on account deletion can leave unreferenced engine artifacts if the
  engine is unreachable.
- Unused `redis`/`rq` packages remain in the engine requirements from migration.

## 29. Future improvements

Ordered plan in `docs/limitations.md`: entailment-aware verification (keep exact-quote as
hard requirement), engine-side R2/S3 fetching for multi-host storage, larger and more
diverse evaluation with calibrated LLM judge and repeated runs, OpenTelemetry/Prometheus
observability, Playwright E2E in CI, production hardening (Redis-backed rate limits, 2FA,
password reset, secret manager, backup drills, orphan reaper), richer citation UX,
multi-format ingestion, retrieval tuning per corpus, and dependency/license cleanup.

---

## Documentation map

| Document | Contents |
|---|---|
| [`TRACKER.md`](TRACKER.md) | Milestone status, evidence and copy-paste commit blocks |
| [`docs/implementation-progress.md`](docs/implementation-progress.md) | Engineering log per milestone with executed output |
| [`docs/architecture/existing-rag-audit.md`](docs/architecture/existing-rag-audit.md) | Audit of the source prototype |
| [`docs/architecture/reuse-and-refactoring-plan.md`](docs/architecture/reuse-and-refactoring-plan.md) | Module-by-module migration mapping |
| [`docs/architecture/target-architecture.md`](docs/architecture/target-architecture.md) | Planned architecture and decisions |
| [`docs/architecture/diagrams.md`](docs/architecture/diagrams.md) | Current Mermaid architecture diagrams |
| [`docs/architecture/decisions/`](docs/architecture/decisions/) | ADRs 0001–0008 |
| [`docs/api/rest-api.md`](docs/api/rest-api.md) | REST API reference |
| [`docs/development-guide.md`](docs/development-guide.md) | Local development setup, code map, workflow |
| [`docs/testing-guide.md`](docs/testing-guide.md) | Test suites, smoke scripts, manual checklist, CI |
| [`docs/deployment-guide.md`](docs/deployment-guide.md) | Compose stack, config, backups, production, troubleshooting |
| [`docs/privacy.md`](docs/privacy.md) | Data stored, deletion, retention, non-goals |
| [`docs/limitations.md`](docs/limitations.md) | Known limitations and future improvements |
| [`docs/demo-workflow.md`](docs/demo-workflow.md) | 10–15 minute portfolio demonstration script |
| [`docs/cv-description.md`](docs/cv-description.md) | CV/resume bullets and interview talking points |
| [`evaluation/README.md`](evaluation/README.md) | Evaluation dataset, metrics, results, honest reading |

## License

Not yet decided. Do not redistribute until a licence is added.
