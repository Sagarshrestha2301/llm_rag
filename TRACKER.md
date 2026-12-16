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
| M4 — Upload processing | 🚧 next | |
| M5 — React frontend | ⬜ | |
| M6 — Security and testing | ⬜ | |
| M7 — Docker and deployment | ⬜ | |
| M8 — Portfolio preparation | ⬜ | |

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

- [ ] Multipart PDF upload, magic-byte validation, size limit, SHA-256 dedupe
- [ ] Local storage + R2 adapter
- [ ] Redis + RQ worker, job lifecycle
- [ ] Internal RAG process/delete calls
- [ ] Status endpoint + cleanup/retry-safe deletion

**Acceptance**: real PDF uploads, is processed, becomes searchable; deletion removes retrieval rows.

**Commit**

```bash
git add apps/api/ services/rag-engine/ infrastructure/
git commit -m "feat: add background document processing and cleanup"
```

---

## M5 — React frontend

- [ ] Vite + React + TS + Tailwind + shadcn-style UI
- [ ] Auth pages, dashboard, document library, upload
- [ ] Chat with streaming, conversations
- [ ] PDF.js citation viewer
- [ ] Settings, admin
- [ ] Responsive + loading/empty/error states

**Acceptance**: full user journey works against the real API.

**Commit**

```bash
git add apps/web/
git commit -m "feat: add React document intelligence workspace"
```

---

## M6 — Security and testing

- [ ] Multi-user isolation tests (API + engine)
- [ ] Prompt-injection tests
- [ ] Upload validation tests
- [ ] E2E smoke tests
- [ ] Fix findings

**Acceptance**: 10 mandatory isolation checks pass.

**Commit**

```bash
git add apps/ services/ evaluation/
git commit -m "test: add multi-tenant isolation and security regression tests"
```

---

## M7 — Deployment

- [ ] Dockerfiles for web, api, rag, worker
- [ ] compose.yaml with Mongo/Redis/Qdrant/Ollama
- [ ] Health checks, volumes, env templates
- [ ] CI workflow
- [ ] Deployment guide

**Acceptance**: local compose stack validated; no secrets committed.

**Commit**

```bash
git add infrastructure/ .github/ .env.example docs/deployment-guide.md
git commit -m "chore: add Docker, compose and CI configuration"
```

---

## M8 — Portfolio preparation

- [ ] Final README
- [ ] Architecture diagrams
- [ ] Evaluation reports
- [ ] Screenshots (only if app is actually running)
- [ ] Limitations + CV description

**Commit**

```bash
git add README.md docs/ evaluation/
git commit -m "docs: finalize README, architecture and evaluation reports"
```

---

## Blockers / external requirements

| Item | Needed for | Status |
|---|---|---|
| Redis | background worker | not running locally yet; Docker available |
| Qdrant | production vector store | not running locally yet; embedded mode supported |
| Cloudflare R2 credentials | production storage | not provided; local adapter used |
| Hosted LLM API key | production generation | not provided; Ollama used locally |
