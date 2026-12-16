# DocuMind AI — Implementation Tracker

Single source of truth for milestone progress. Detailed engineering log lives in
`docs/implementation-progress.md`. Every milestone ends with a verified state and a
copy-paste commit command.

> Rule: an item is only checked when its acceptance criteria have been executed.

---

## Current status

| Milestone | State | Evidence |
|---|---|---|
| M0 — Source audit | ✅ complete | `docs/architecture/existing-rag-audit.md`; 17 existing tests passed |
| M1 — RAG engine migration | ✅ complete | `services/rag-engine/`; 53 engine tests pass; real Ollama smoke verified |
| M2 — Retrieval improvements | ✅ complete | 54 engine tests pass; `evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.md` |
| M3 — Express backend | ✅ complete | 33 API tests pass; real boot + auth flow on :4011; `docs/api/rest-api.md` |
| M4 — Upload processing | ✅ complete | 48 API tests pass; real Redis + worker + engine upload smoke, 11 steps |
| M5 — React frontend | ✅ complete | 33 web tests pass; build clean; real browser journey on :5173/:4000/:8001 verified (9 steps) |
| M6 — Security and testing | ✅ complete | 66 API tests / 64 engine tests pass; live two-user isolation smoke passed (17 steps) |
| M7 — Docker and deployment | ✅ complete | Compose stack healthy; `smoke-api.mjs` via nginx 11 steps; restart persistence verified; `docs/deployment-guide.md` |
| M8 — Portfolio preparation | ✅ complete | Final README (29 sections); diagrams, API docs, reports, screenshots, demo workflow, limitations, privacy, CV description |
| Deployment preparation (split frontend/backend) | ✅ complete (pushed to GitHub, not deployed) | M4–M8 committed locally; `vercel.json`, `apps/web/.env.example`, `COOKIE_SAME_SITE` + tests (68 API tests), `docs/deployment-guide.md` §9.1; pushed to `github.com/Sagarshrestha2301/llm_rag` (`main`) |

---

## M0 — Source audit

- [x] Inspect source project `C:\Users\sagar\Downloads\project\rag-project`
- [x] Identify ingestion, parsing, chunking, retrieval, generation, verification modules
- [x] Record global paths / global mutable state
- [x] Record how the answer cache identifies documents
- [x] Record citation-verification corpus dependency
- [x] Run the existing test suite in the destination copy (17 tests, all pass)
- [x] Write `docs/architecture/existing-rag-audit.md`
- [x] Write `docs/architecture/reuse-and-refactoring-plan.md`
- [x] Write `docs/architecture/target-architecture.md`
- [x] Write `docs/architecture/implementation-roadmap.md`
- [x] Source project untouched

**Commit**

```bash
git add TRACKER.md docs/
git commit -m "docs: audit existing RAG project and define target architecture"
```

---

## M1 — RAG engine migration

- [x] Create `services/rag-engine/` package
- [x] Migrate parsing (`app/parsing/*`) with imports rewritten
- [x] Migrate chunking (`app/chunking/*`) with imports rewritten
- [x] Migrate prompt/router/gate/condense/think
- [x] Migrate quote verifier, decoupled from global corpus
- [x] Port the applicable node/unit tests to pytest
- [x] Implement tenant `Workspace` abstraction
- [x] Implement per-workspace page store, chunk store, answer cache
- [x] FastAPI internal API with service auth
- [x] Health/ready endpoints
- [x] Remove superseded root copies of the RAG modules

**Acceptance**: engine starts; two workspaces cannot see each other's text; migrated tests pass.

**Evidence**

```
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
53 passed, 1 warning in 5.54s

uvicorn app.main:app --port 8011  →  GET /internal/health → ok: true
scripts/smoke_end_to_end.py (real Ollama qwen3.5:4b)
  status=verified, attempts=1, citation page=1 quote verified=True
```

**Commit**

```bash
git add -A
git commit -m "refactor: migrate RAG engine into a tenant-aware Python service"
```

---

## M2 — Retrieval improvements

- [x] Embedding provider abstraction (sentence-transformers / Ollama / deterministic dev)
- [x] Qdrant vector store with tenant payload filters
- [x] Dense retrieval
- [x] Reciprocal Rank Fusion of BM25 + dense
- [x] Optional cross-encoder rerank
- [x] Document-scoped filtering
- [x] Evaluation dataset + runner
- [x] Reproducible report

**Acceptance**: BM25, dense and hybrid run; cross-tenant retrieval returns nothing; report reproduces.

**Evidence**

```
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
54 passed, 1 warning in 5.88s

.venv\Scripts\python.exe evaluation/run_eval.py
→ evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.md (348.9 s)

Retrieval (37 answerable questions, 12 documents)
  bm25            recall 1.000  MRR 0.939  median   3.6 ms
  dense           recall 1.000  MRR 0.912  median  25.8 ms
  hybrid          recall 1.000  MRR 0.914  median  26.5 ms
  hybrid+rerank   recall 1.000  MRR 0.987  median 172.3 ms

Answers (40 questions, hybrid retrieval, Ollama qwen3.5:4b)
  37 verified / 3 not_found (the 3 unanswerable)
  citation accuracy 1.000  fact coverage 1.000  faithfulness 1.000
  refusal accuracy 1.000   false refusal 0.000  mean latency 7981 ms
```

The answer metrics are saturated on this dataset and are a regression baseline, not a
quality claim; `evaluation/README.md` records that, plus the q24 cross-year blending failure
that quote verification does not catch.

**Commit**

```bash
git add services/rag-engine/ evaluation/
git commit -m "feat: add embedding providers and tenant-filtered hybrid retrieval"
```

---

## M3 — Express backend

- [x] TypeScript project, Express 5, MongoDB/Mongoose
- [x] User, Document, Conversation, Message, ProcessingJob, UsageRecord models
- [x] Session auth (HTTP-only cookie), CSRF, rate limiting
- [x] Document/conversation/chat/usage/admin APIs
- [x] Storage abstraction with a local driver (R2 adapter in M4)
- [x] API docs

**Acceptance**: auth and ownership tests pass; API documented.

**Evidence**

```
cd apps/api
npm run typecheck        → clean
npm test                 → 33 passed (5 files) in 15.01s

real server on :4011 against MongoDB
  GET  /api/health            ok: true, database: connected, rag.ok: true
  POST /api/auth/register     201, HttpOnly cookie, csrf length 32
  GET  /api/documents         0 documents for the new user
  GET  /api/auth/me           200, rotates CSRF
  POST /api/auth/logout       204
  GET  /api/auth/me           401 afterwards
```

**Commit**

```bash
git add apps/api/ docs/api/
git commit -m "feat: add Express API with sessions, ownership and document management"
```

---

## M4 — Upload processing

- [x] Multipart PDF upload, magic-byte validation, size limit, SHA-256 dedupe
- [x] Local storage + R2 adapter (R2 implemented, not exercised against a live bucket)
- [x] Redis + BullMQ worker, job lifecycle
- [x] Internal RAG process/delete calls
- [x] Status endpoint + cleanup/retry-safe deletion

**Acceptance**: real PDF uploads, is processed, becomes searchable; deletion removes retrieval rows.

**Evidence**

```
cd apps/api
npm run typecheck          → clean
npm test                   → 48 passed (7 files) in 24.90s

real stack: Express :4012 + BullMQ worker + Redis 7 + FastAPI :8001 + Ollama qwen3.5:4b
  node scripts/smoke-api.mjs documind-smoke.pdf
  - health ok, rag=true
  - registered smoke-…@example.com
  - uploaded 6b22699239a0ded49a0084c6 (902 bytes)
  - status: pending → processing → ready
  - ready: 1 pages, 1 chunks
  - answer: "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970 [1]."
  - citation: p.1 exact quote, verified
  - downloaded 902 bytes
  - deleted and no longer listed
  SMOKE PASSED (11 steps)

engine after delete: GET /internal/documents/status → 404; file removed from storage
```

R2 is implemented against the S3 API but has no live-bucket evidence; recorded in ADR 0008.

**Commit**

```bash
git add .env.example apps/api/package.json apps/api/package-lock.json \
  apps/api/src/config.ts apps/api/src/routes/documents.ts \
  apps/api/src/services/documentService.ts apps/api/src/services/storage.ts \
  apps/api/src/jobs apps/api/src/queue apps/api/src/services/pdfUpload.ts apps/api/src/worker.ts \
  apps/api/scripts/smoke-api.mjs apps/api/tests/helpers.ts apps/api/tests/processor.test.ts \
  apps/api/tests/upload.test.ts \
  apps/api/vitest.config.ts \
  docs/architecture/decisions/0007-background-processing.md \
  docs/architecture/decisions/0008-document-storage.md

git commit -m "feat: add background document processing and cleanup"
```

---

## M5 — React frontend

- [x] Vite + React + TS + Tailwind + shadcn-style UI
- [x] Auth pages, dashboard, document library, upload
- [x] Chat with streaming, conversations
- [x] PDF.js citation viewer
- [x] Settings, admin
- [x] Responsive + loading/empty/error states

**Acceptance**: full user journey works against the real API.

**Evidence**

```
cd apps/web
npm run typecheck          → clean
npm test                   → 33 passed (6 files) in 6.90s
npm run build              → dist built in 1.14s (pdf.js worker emitted as asset)

cd apps/api
npm run typecheck          → clean
npm test                   → 51 passed (8 files), incl. 3 new account-deletion tests

real stack: Vite :5173 + Express :4000 + BullMQ worker + Redis + FastAPI :8001 + Ollama qwen3.5:4b
browser journey (Chrome), 9/9 steps passed:
  1 landing renders
  2 register → dashboard
  3 upload 2-page PDF → Pending → Processing → Ready (2 pages, 2 chunks)
  4 chat question → streamed answer with "Citations verified" + citation page 2
  5 citation opens PDF.js viewer on Page 2 with quote callout and rendered canvas
  6 navigation away and back reloads persisted conversation
  7 delete document with inline confirm → empty state
  8 settings profile/usage render; /admin shows admin-required message
  9 sign out → login → dashboard
```

Screenshots captured from the running app: `docs/screenshots/`.

**Commit**

```bash
git add apps/web apps/api/src/app.ts apps/api/src/routes/account.ts \
  apps/api/src/routes/usage.ts apps/api/src/services/accountService.ts \
  apps/api/src/schemas/index.ts apps/api/tests/account.test.ts \
  docs/api/rest-api.md docs/screenshots
git commit -m "feat: add React document intelligence workspace"
```

---

## M6 — Security and testing

- [x] Multi-user isolation tests (API + engine)
- [x] Prompt-injection tests
- [x] Upload validation tests
- [x] E2E smoke tests
- [x] Fix findings

**Acceptance**: 10 mandatory isolation checks pass.

**Evidence**

```
cd apps/api
npm run typecheck          → clean
npm test                   → 66 passed (9 files) in 33.28s
  tests/isolation.test.ts  → 11 tests: the 10 mandatory checks at the API boundary
                             + foreign document attach rejection
  tests/upload.test.ts     → 13 tests (4 new: traversal name, .PDF case, long name,
                             missing file field)

engine
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
  → 64 passed in 10.69s (tests/test_security.py adds 10 tests: prompt ordering,
    injected claim cannot verify, forged citation across users, no-reader refusal,
    same-name PDFs per user, foreign injected document not prompted, workspace
    document filter, per-user cache, cross-user deletion, identifier traversal)

real stack: Express :4000 + BullMQ worker + Redis + FastAPI :8001 + Ollama qwen3.5:4b
  node scripts/smoke-isolation.mjs  → ISOLATION SMOKE PASSED (17 steps)
    1 A searches PDF A (streamed, verified)      6 A cannot read/post to B's conversation
    2 B searches PDF B (verified)                 7 A cannot delete B's document/PDF
    3 A cannot retrieve PDF B                     8 same question, no shared cache
    4 B cannot retrieve PDF A                     9 deleted document disappears
    5 A gets 404 for B's PDF endpoint            10 stored citations belong to owner
  node scripts/smoke-api.mjs <2-page.pdf>  → SMOKE PASSED (10 steps)
```

**Findings fixed**

- Chat history order was non-deterministic when the user and assistant messages shared
  a millisecond timestamp (`sort({ createdAt: -1 })` only); both chat history and
  `listMessages` now break ties by `_id`, so the user turn always precedes the answer.

**Commit**

```bash
git add apps/api/tests/isolation.test.ts apps/api/scripts/smoke-isolation.mjs \
  apps/api/src/services/chatService.ts apps/api/src/services/conversationService.ts \
  services/rag-engine/tests/test_security.py
git commit -m "test: add multi-tenant isolation and security regression tests"
```

The four new upload validation tests in `apps/api/tests/upload.test.ts` are listed in
the M4 commit block, so they land with that commit.

---

## M7 — Deployment

- [x] Dockerfiles for web, api, rag, worker
- [x] compose.yaml with Mongo/Redis/Qdrant/Ollama
- [x] Health checks, volumes, env templates
- [x] CI workflow
- [x] Deployment guide
- [x] Production preparation: managed-service env template, HTTPS and backup guidance

**Acceptance**: local compose stack validated; no secrets committed.

**Evidence**

```
docker compose --env-file infrastructure/compose.env.example config -q
→ exit 0, 9 services

docker compose ... build web api worker rag
→ all four images built locally

full stack (WEB_PORT=8081, API_HOST_PORT=4100, rest default):
mongo, redis, qdrant, rag, api, web, ollama → healthy
ollama-init → pulled qwen3.5:4b, exited 0

SMOKE_API_URL=http://localhost:8081 node apps/api/scripts/smoke-api.mjs documind-smoke.pdf
- health ok, rag=true
- uploaded 902 bytes → pending → processing → ready (1 page, 1 chunk)
- answer verified, citation p.1 exact quote
- downloaded 902 bytes, deleted and no longer listed
SMOKE PASSED (11 steps)

persistence: docker compose restart mongo redis qdrant rag api worker web
→ MongoDB counts unchanged (2 users, 1 doc, 2 conversations, 2 messages)
→ uploaded PDF still in pdf_storage; health qdrant_mode=server; old user login 200

docker compose down -v  → all containers, volumes and network removed
```

**Finding fixed**

- The first upload through the compose stack returned 500 with
  `EACCES: permission denied, mkdir '/storage/...'`: the API/worker images ran as `node`
  (uid 1000) but had no `/storage` directory, so Docker created the `pdf_storage` volume
  root-owned. `api.Dockerfile` and `worker.Dockerfile` now create and chown `/storage`
  to `node`, and `rag.Dockerfile` creates `/storage` owned by uid 1000 (mode 755) so it
  cannot lock the API out if it initialises the volume first. Re-verified from a fresh
  `down -v` / `up` cycle.

**Not verified here**: GPU Ollama, TLS/HTTPS or any public cloud deployment, R2 against a
live bucket, and a live paid LLM provider. Recorded in `docs/deployment-guide.md`.

**Commit**

```bash
git add compose.yaml .dockerignore infrastructure/ .github/ docs/deployment-guide.md
git commit -m "chore: add Docker, compose and CI configuration"
```

---

## M8 — Portfolio preparation

- [x] Final README
- [x] Architecture diagrams
- [x] API documentation
- [x] Evaluation reports
- [x] Screenshots (only if app is actually running)
- [x] Limitations + CV description
- [x] Development, testing, deployment, privacy docs and demo workflow

**Acceptance**: a developer can clone and run the project by following the README; the
architecture is explainable from the diagrams/ADRs; evaluation results are reproducible;
working demonstration and honest deployment status are documented.

**Evidence**

- `README.md` covers all 29 required sections (overview, problem, features, screenshots,
  architecture diagram, stack, architecture explanation, folder structure, installation,
  env setup, MongoDB, Redis, Qdrant, Ollama, Python, Node.js, Docker, running, tests, API
  docs, RAG pipeline, hybrid retrieval, citation verification, isolation, evaluation
  methodology, deployment, security, known limitations, future improvements).
- `docs/architecture/diagrams.md` — 6 Mermaid diagrams (context, Compose deployment,
  ingestion sequence, answer/verification sequence, tenant data model, answer states);
  `target-architecture.md` corrected to match the implemented BullMQ worker and routes.
- `docs/api/rest-api.md` — endpoints, payloads, SSE events, error envelope, rate limits.
- `evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.{json,md}` and `latest.md` with
  `evaluation/README.md` methodology and honest reading.
- `docs/screenshots/` — 6 captures from the running app (landing, dashboard, ready
  documents, verified chat answer, PDF viewer, deleted state).
- `docs/demo-workflow.md` — 10–15 minute live demo script, fallback track and Q&A.
- `docs/limitations.md` — detailed limitations and ordered future improvements.
- `docs/privacy.md` — data stored, deletion verification, retention, non-goals.
- `docs/cv-description.md` — one-liner, summary, resume bullets, skills, interview
  talking points, honest scope note.
- `docs/development-guide.md`, `docs/testing-guide.md`, `docs/deployment-guide.md`.
- `.env.example` — complete annotated local environment template (no secrets).
- Final verification after M7/M8 changes: `docker compose --env-file
  infrastructure/compose.env.example config -q` exit 0; no `.env` present in the repo.

**Commit**

```bash
git add README.md TRACKER.md docs/ evaluation/
git commit -m "docs: finalize README, architecture and evaluation reports"
```

---

## Deployment preparation — split frontend/backend

Layout kept as-is (`apps/web`, `apps/api`, `services/rag-engine`, `infrastructure/`);
only the deploy configuration is separate.

- [x] M4–M8 committed locally in order on `master` (hashes below)
- [x] `vercel.json` — Vercel builds only `apps/web` (`cd apps/web && npm ci && npm run build`,
  output `apps/web/dist`) with an SPA rewrite
- [x] `apps/web/.env.example` — documents `VITE_API_BASE_URL` (API origin baked at build)
- [x] `COOKIE_SAME_SITE=lax|none` in API config (default `lax`; `none` requires
  `COOKIE_SECURE=true`) so cross-site frontend/backend deploys can authenticate
- [x] `COOKIE_SAME_SITE` added to `.env.example`, `infrastructure/compose.env.example`,
  `infrastructure/prod.env.example`
- [x] `docs/deployment-guide.md` section 9.1 — Vercel frontend + separate backend
  instructions (CORS, `PUBLIC_WEB_URL`, cookies, proxy limits, storage caveat)
- [x] README deployment/security sections updated; test counts updated (68 API / 64 engine /
  33 web = 165)
- [x] Renamed branch to `main`, authenticated GitHub (`gh`, account `Sagarshrestha2301`),
  added `origin` and pushed `main`
- [ ] Deploy frontend to Vercel and backend to a host (skipped by user request; no
  accounts, credentials or paid services used)

**Evidence**

```
cd apps/api: npm run typecheck → clean; npm test → 68 passed (10 files) in 32.69s
  (tests/config.test.ts adds 2 tests: rejects SameSite=none without Secure; accepts it with)
cd apps/web: npm run typecheck → clean; npm test → 33 passed (6 files); npm run build → built
node -e "JSON.parse(fs.readFileSync('vercel.json'))" → valid
docker compose --env-file infrastructure/compose.env.example config -q → exit 0
git push -u origin main → new branch main -> main; git ls-remote origin → 53310bd HEAD
gh repo view → defaultBranchRef main, isEmpty false, visibility PUBLIC
```

**Commit**

```bash
git add vercel.json apps/web/.env.example apps/api/src/config.ts \
  apps/api/src/middleware/auth.ts apps/api/tests/config.test.ts .env.example \
  infrastructure/compose.env.example infrastructure/prod.env.example \
  README.md TRACKER.md docs/deployment-guide.md docs/implementation-progress.md \
  docs/testing-guide.md docs/cv-description.md docs/demo-workflow.md docs/api/rest-api.md
git commit -m "chore: prepare split frontend and backend deployment"
```

---

## Blockers / external requirements

| Item | Needed for | Status |
|---|---|---|
| Redis | background worker | Redis 7 exercised locally (M4 smoke) and as a compose service in M7 |
| Qdrant | production vector store | embedded local mode tested; server mode exercised in the M7 compose stack (`qdrant_mode: server`) |
| Cloudflare R2 credentials | production storage | not provided; local adapter used; R2 adapter implemented but no live-bucket evidence |
| Hosted LLM API key | production generation | not provided; Ollama used locally and in compose; OpenAI-compatible provider unit-tested with mocks only |
| GitHub account/remote | pushing repository, running CI on GitHub | pushed to `github.com/Sagarshrestha2301/llm_rag` (public, branch `main`); `gh` authenticated as `Sagarshrestha2301` |
| Vercel / backend host credentials | split deployment | not provided; `vercel.json` and guide §9.1 prepared, nothing deployed |

> **Commit state:** M4–M8 and the deployment-preparation commit (`53310bd`) are pushed to
> `origin/main` at <https://github.com/Sagarshrestha2301/llm_rag>. Vercel project and
> backend host are still pending user credentials/approval.
