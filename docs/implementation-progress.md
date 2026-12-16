# Implementation progress

Live engineering log. Updated at the end of every milestone. The checklist lives in
`TRACKER.md`.

## 2026-12-16 — M0 complete

### Completed

- Inspected the source project (read-only) and the destination copy.
- Identified all modules behind parsing, OCR, chunking, BM25, generation, verification,
  caching, PDF serving and the FastAPI UI.
- Recorded global state, absolute paths, cache identity and verification dependencies in
  `docs/architecture/existing-rag-audit.md`.
- Wrote the reuse/refactoring mapping, target architecture and roadmap.
- Ran the baseline test suite in the destination copy: **17 passed, 1 warning in 3.13s**.

### Files created

- `TRACKER.md`
- `docs/architecture/existing-rag-audit.md`
- `docs/architecture/reuse-and-refactoring-plan.md`
- `docs/architecture/target-architecture.md`
- `docs/architecture/implementation-roadmap.md`
- `docs/implementation-progress.md`

### Files modified

None. The source project was not touched.

### Tests executed

```
.venv\Scripts\python.exe -m pytest -q
17 passed, 1 warning in 3.13s
```

### Known issues

- The destination `.venv` is Python 3.14, while the source pins 3.12. The new service
  declares `>=3.12` and is exercised with both interpreters that are installed.
- Most legacy tests are script-style; only 17 pytest functions are collected. New tests
  are pytest-native.

### Required external credentials

None for M0.

### Next action

M1: create `services/rag-engine`, migrate modules, implement the workspace abstraction.

---

## 2026-12-16 — M1 complete: tenant-aware RAG engine

### What was built

`services/rag-engine` is a standalone Python package (`pyproject.toml`,
`requirements.txt`) with a private FastAPI service:

| Area | Modules |
|---|---|
| parsing | `app/parsing/{base,text,ocr,tables,parser,pdf}.py` — rich parser plus a PyMuPDF/OCR fallback |
| chunking | `app/chunking/{base,structure,text,tables,meta,build}.py` — original logic, imports rewritten |
| retrieval | `app/retrieval/{bm25,text_utils,vector,hybrid,rerank}.py` |
| generation | `app/generation/{prompt,router,gate,condense,think,provider,cache,service}.py` |
| verification | `app/verification/verify.py` — injected page reader, no global corpus |
| ingestion | `app/ingestion/pipeline.py` — validate → parse → chunk → embed → upsert → save |
| tenancy | `app/workspaces/store.py` — validated identifiers, atomic writes, per-user cache |
| API | `app/api/{schemas,deps,routes}.py`, `app/main.py` |
| embeddings | `app/embeddings/provider.py` — sentence-transformers / Ollama / hashing |
| config | `app/config/settings.py` — every path and model configurable |

### Changes required by multi-tenancy (not cosmetic)

1. **Verifier cannot fall back to a corpus.** `verify_answer` now raises unless
   `check_page` is supplied. A global reader would let one tenant's page text verify
   another tenant's citation.
2. **Cache is per workspace.** `<workspace>/cache/answers.json`, keyed on question,
   searched question, workspace index version, model version, prompt version and selected
   document IDs. Each entry stores page fingerprints; a changed page invalidates the hit.
3. **Qdrant filter is applied inside the store.** `user_id` is a `must` condition on every
   search and re-checked on each returned payload. `document_ids` narrows within a tenant.
4. **Documents are discoverable only via `meta/`** and metadata is written last, so a
   killed worker cannot expose a partial index.
5. **PDF paths are confined to `STORAGE_ROOT`** and hashes can be checked against the
   declared upload hash.
6. **The BM25 gate floor default changed from 15 to 0.** See "Finding" below.

### Tests executed

```
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
53 passed, 1 warning in 5.54s
```

Coverage of the mandatory isolation requirements already in this milestone:

- `test_workspaces.py` — separate roots, identifier traversal rejection (`../`, `/`, `\`,
  empty, 65 chars, spaces), per-workspace delete, cache unreadable by another tenant,
  page-edit invalidation.
- `test_retrieval.py` — vector search returns only the caller's points; delete is scoped;
  hybrid retrieval per workspace; document filter narrows within a workspace.
- `test_ingestion.py` — two users upload the same file name (`report.pdf`) with different
  content; chunk IDs never intersect; delete removes vectors and retrieval rows;
  re-processing replaces instead of duplicating; path escape, non-PDF header and hash
  mismatch all refused.
- `test_answers.py` — verified citation, exact refusal, fabricated quote retried then
  `unverified`, retry succeeding, cache replay, unverified answers never cached, one user's
  cached answer never replayed to another.
- `test_api.py`, `test_app.py` — service token required (401 missing, 403 wrong), body
  validation before work, health reachable, `nosniff` header.

### Real end-to-end run (not a mock)

```
.venv\Scripts\python.exe services\rag-engine\scripts\smoke_end_to_end.py
```

Result with local Ollama `qwen3.5:4b`:

```json
{"status": "verified",
 "answer": "The 24-hour rainfall depth recorded at Tistung in July 1970 was 540 mm [1].",
 "citations": [{"document_id": "smokedoc", "document_name": "flood.pdf", "page": 1,
                "quote": "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970.",
                "verified": true}],
 "attempts": 1,
 "usage": {"prompt_tokens": 558, "completion_tokens": 67, "total_ms": 18449.8}}
```

The FastAPI app was also started with uvicorn and `GET /internal/health` returned
`{"ok": true, "service": "documind-rag-engine", ...}`.

### Findings fixed during the milestone

1. **`_record` reported the configured model, not the answering one.** A test caught that a
   scripted provider's answer was labelled `qwen3.5:4b`. The record now uses the provider's
   actual model.
2. **The source's BM25 gate floor of 15 is not portable.** On a single-document workspace a
   perfect lexical match scores around 2, so the first real smoke run refused a correct
   answer without calling the model. Default changed to 0; a non-zero floor must be
   measured per deployment. Verification remains the safety net.
3. **`verify.py` marked verified citations only in the aggregate counter.** Each citation
   now carries `verified: true/false`, which the API surfaces per citation.

### Files removed

The destination's copies of `corpus.py`, `chunk/`, `ingest/`, `generation/`, `retrieval/`,
`ui/`, the old PowerShell scripts, root `requirements*.txt` and the old root `README.md`
were deleted after migration. They were duplicates of the source project, which remains
untouched at `C:\Users\sagar\Downloads\project\rag-project`. Git history keeps them. The
mapping lives in `docs/architecture/reuse-and-refactoring-plan.md`.

### Decisions recorded

- `docs/architecture/decisions/0001-monorepo.md`
- `0002-tenant-workspaces.md`
- `0003-qdrant-hybrid-retrieval.md`
- `0004-session-auth.md`
- `0005-verification-independent-of-llm.md`
- `0006-vector-store-fallback.md`

### Known limitations at this point

- The extraction quality of the rich parser is inherited; it is not re-benchmarked here.
- `app/citations/` exists as a placeholder; citation mapping currently lives in
  `app/generation/service.py` and will move when the API contract is finalised.
- The streaming endpoint uses a background thread and an in-process queue; it is correct
  for one worker but a multi-worker deployment needs Redis pub/sub or one worker per pod.
- No rate limiting yet (it belongs to Express).

### Next action

M2: finish the retrieval milestone — evaluation dataset and runner (BM25 / dense / hybrid /
reranked), report with real numbers, and the tenant-isolation assertions on the runner
itself.


## 2026-12-16 - M2 complete: tenant-filtered hybrid retrieval and a real evaluation

### What was built

- `app/embeddings/provider.py`: one interface, three implementations - sentence-transformers
  (default `BAAI/bge-small-en-v1.5`, 384 dims), Ollama HTTP, and a deterministic hashing
  provider for tests/dev. The hashing provider is explicitly non-semantic and says so.
- `app/retrieval/vector.py`: Qdrant store with `local`, `memory` and `server` modes. Every
  search carries a mandatory `user_id` filter and re-checks the payload after the query, so
  a filtered-vector index cannot leak another tenant even if the index is misconfigured.
- `app/retrieval/hybrid.py`: BM25 + dense lists fused with RRF (k=60, weights 1.0/0.7),
  document-scoped filtering, and a `mode` switch (`hybrid` / `bm25` / `dense`) so the
  evaluation runner can measure each list on its own.
- `app/retrieval/rerank.py`: optional cross-encoder rerank over the fused candidate list.
- `evaluation/dataset/corpus.json` (dm-eval-1): 12 self-authored 3-page documents, 40
  questions (37 answerable, 3 unanswerable), gold document/page/facts/quote per question.
  Six near-duplicate pairs make ranking, not recall, the discriminating signal.
- `evaluation/run_eval.py`: rebuilds the PDFs, ingests them as a real workspace, runs every
  retriever, optionally answers every question, and writes a timestamped JSON plus Markdown
  report containing the dataset SHA-256, commit, model names and machine details.
- `evaluation/README.md`: metric definitions, the measured table, and a frank reading of what
  the numbers do and do not support.

### Tests executed

```
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
54 passed, 1 warning in 5.88s
```

Added `test_retrieval_modes_are_selectable_and_unknown_modes_rejected`; the existing
isolation tests cover vector search and hybrid retrieval across two workspaces.

### Evaluation run

```
.venv\Scripts\python.exe evaluation/run_eval.py
```

348.9 s wall clock; 12 documents ingested; 40 questions answered with local Ollama
`qwen3.5:4b`; dense embeddings and reranking from local copies of `bge-small-en-v1.5`
and `ms-marco-MiniLM-L-6-v2`. Report: `evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.md`,
dataset SHA-256 `4411735f...`.

| Retriever | Recall@5 | MRR | Context precision@5 | Median | p95 |
|---|---|---|---|---|---|
| BM25 | 1.000 | 0.939 | 0.200 | 3.6 ms | 4.6 ms |
| Dense | 1.000 | 0.912 | 0.200 | 25.8 ms | 30.4 ms |
| Hybrid | 1.000 | 0.914 | 0.200 | 26.5 ms | 31.2 ms |
| Hybrid + rerank | 1.000 | 0.987 | 0.200 | 172.3 ms | 314.5 ms |

Answers: 37 `verified`, 3 `not_found` (exactly the unanswerable questions); citation
accuracy 1.000, fact coverage 1.000, faithfulness 1.000, refusal accuracy 1.000, mean
latency 7981 ms.

### What the numbers actually say

- Recall@5 is saturated on a 12-document corpus; it is a smoke check, not a result.
- BM25 is strong because the questions reuse document wording. Dense retrieval does not
  beat it on MRR, and RRF lands between the two. The reranker is the only clear ranking
  win, at about 6x retrieval latency.
- Answer metrics are all 1.0 because the dataset is easy for a 4B model with a strict
  verifier and one retry. They are a regression baseline, not a claim of general quality.
- The q24 answer blends the 1970 and 2008 flood relief efforts. Every quote verifies, so
  citation accuracy does not move - proof that exact-quote verification checks provenance,
  not correct composition. Recorded in `evaluation/README.md` rather than hidden.

### Findings fixed during the milestone

1. `HybridRetriever.search` gained an explicit `mode` parameter; an unknown mode raises
   instead of silently fusing.
2. The evaluation runner first wrote PDFs into a directory the engine correctly rejected
   as outside its storage root. It now builds them under `STORAGE_ROOT` like any caller.
3. Offline model loading: the runner prefers `models/` on disk and falls back to the HF id,
   with `HF_HUB_OFFLINE=1`, so a run does not depend on the network.

### Known limitations at this point

- The evaluation is small, synthetic and single-labeller; no confidence intervals.
- Cross-encoder reranking adds ~150 ms per query here and needs a real latency budget in
  production.
- Qdrant local mode ignores payload indexes (harmless warning); production uses server mode.
- Redis and Qdrant servers are still not running locally; only embedded/in-memory modes
  were exercised.

### Next action

M3: Express 5 + TypeScript API - sessions, CSRF, ownership-checked document/conversation
routes, usage/admin endpoints, and API documentation.

## 2026-12-16 - M3 complete: Express API

### What was built

`apps/api/` - Express 5 on Node 26, TypeScript in strict mode, Mongoose 8.

- **Models**: `User`, `Session`, `Document`, `Conversation`, `Message`, `ProcessingJob`,
  `UsageRecord`. Indexes cover owner+createdAt, owner+sha256 (unique), session expiry (TTL)
  and conversation message order.
- **Auth**: bcrypt (cost 12, 10 in tests), server-side sessions with a 256-bit random token
  whose HMAC is stored, `HttpOnly` `SameSite=Lax` cookie, `Secure` enforced in production.
  Login compares against a dummy hash for unknown emails so timing does not reveal whether
  an account exists, and returns the same message for both failures.
- **CSRF**: double-submit style token, HMAC-compared in constant time against the session
  row, required for all unsafe methods. `GET /auth/me` rotates it.
- **Authorisation**: every document, conversation and message query includes `owner`.
  Cross-tenant reads, writes, deletes and message posts return `404`, not `403`.
  Attaching a foreign document id to a conversation is a `400`, never a silent drop.
- **Routes**: auth, documents (list/read/PDF/delete), conversations (CRUD + messages),
  streaming chat, per-user usage totals, admin overview.
- **Streaming**: `POST /conversations/:id/messages/stream` proxies the engine's NDJSON
  stream as SSE. Ownership and readiness are resolved before the stream opens, so errors
  are ordinary JSON. The final turn is persisted through the same citation-scoping path as
  the non-streaming endpoint.
- **Storage**: local driver with path containment checks. The R2 adapter is deliberately
  left for M4; selecting `STORAGE_DRIVER=r2` today fails loudly instead of pretending.
- **Docs**: `docs/api/rest-api.md` - auth flow, CSRF, error envelope, every endpoint,
  streaming frames, rate limits and security notes.

### Tests executed

```
cd apps/api
npm run typecheck
→ clean

npm test
→ 5 files, 33 tests passed in 15.01s
```

The suite covers: cookie flags and no hash leakage; duplicate email 409; weak password 400;
identical 401 for wrong password and unknown account; CSRF missing/wrong/correct; forged
session cookie; listing/reading/downloading/deleting another user's document; conversation
ownership across all verbs; foreign document ids rejected; cross-tenant message post;
citation ids outside the conversation stripped and marked unverified; history passed to the
engine; refusal when nothing is ready; engine outage leaves no partial messages; SSE token
frames and persistence; SSE ownership failure before the stream opens; SSE error frame with
nothing persisted; usage isolation; non-admin denied the admin overview.

### Real server verification

Started the API on port 4011 against `mongodb://127.0.0.1:27017/documind_smoke` while the
RAG engine was running on 8001:

```
GET  /api/health          → ok: true, database: connected, rag.ok: true
POST /api/auth/register   → 201, HttpOnly cookie, csrf length 32
GET  /api/documents       → 0 documents
GET  /api/auth/me         → 200, new csrf token
POST /api/auth/logout     → 204
GET  /api/auth/me         → 401
```

### Findings fixed during the milestone

1. A foreign document id used to be filtered out of the selection, which turned an empty
   selection into "all documents" - a scope widening bug. It now fails with `400`.
2. Pino's ESM build has no default export; the app uses the named `pinoHttp` export.
3. Express 5 types `req.params.id` as `string | string[]`; route handlers narrow it.
4. Engine citations naming a document outside the conversation were stored as unverified
   but still kept the foreign `documentId`. They are now stripped.

### Known limitations at this point

- No upload route yet (M4), so documents can only be created by tests or the engine.
- The SSE relay holds a connection per in-flight answer; fine for one instance, needs
  sticky sessions or a shared broker behind a load balancer.
- Rate limits are per-process and keyed by IP; a multi-instance deployment needs a shared
  store (documented).
- R2 is not implemented; local storage only.
- `admin/stats` reads global collections; there is no admin UI yet.

### Next action

M4: multipart upload with magic-byte validation and SHA-256 dedupe, Redis + BullMQ worker
calling the engine's process/delete endpoints, status lifecycle and retry-safe cleanup.

## 2026-12-16 - M4 complete: upload processing and background worker

### What was built

- `apps/api/src/services/pdfUpload.ts`: multipart handling, `%PDF-` magic-byte and
  `%%EOF` tail validation, size limit, filename sanitisation, SHA-256 dedupe, quota checks.
- `apps/api/src/services/storage.ts`: local driver with path containment plus a Cloudflare
  R2 (S3 API) adapter; selected by `STORAGE_DRIVER`.
- `apps/api/src/queue/`: BullMQ queue/worker with Redis and an inline development driver;
  job lifecycle persisted in `ProcessingJob`.
- `apps/api/src/jobs/documentProcessor.ts`: calls the engine's process/delete endpoints,
  owns status transitions and cleanup on failure.
- Deletion removes stored files, engine workspace rows and conversation references.

### Tests executed

```
cd apps/api
npm run typecheck          → clean
npm test                   → 48 passed (7 files) in 24.90s

real stack: Express :4012 + BullMQ worker + Redis + FastAPI :8001 + Ollama qwen3.5:4b
  node scripts/smoke-api.mjs documind-smoke.pdf → SMOKE PASSED (11 steps)
```

R2 is implemented but has not been exercised against a live bucket (ADR 0008).

### Next action

M5: React frontend against the real API.

## 2026-12-16 - M5 complete: React document workspace

### What was built

`apps/web/` - Vite 8, React 19, TypeScript strict, Tailwind CSS v4, hand-written
shadcn-style primitives, React Router 7, TanStack Query 5, React Hook Form + Zod,
pdfjs-dist 6, Lucide icons.

- **Auth**: login/register forms with validation, session bootstrap via `GET /auth/me`,
  CSRF token capture and rotation from every response, protected routes, logout.
- **Dashboard**: documents/ready/processing/failed counts, storage used, recent documents
  and conversations, usage totals - all derived from API data.
- **Documents**: drag-and-drop and multi-file upload with XHR progress, client-side PDF
  filter, polling while pending/processing, status badges, error display, retry, view and
  delete with inline confirmation.
- **Chat**: conversation sidebar with delete, new conversation with document scope,
  scope editing sheet, SSE streaming via `fetch` + ReadableStream (the CSRF header rules
  out EventSource), stop generation, persisted-turn recovery after abort, copy answer,
  clear conversation, verified/unverified/not-found status badges, error states.
- **Citations**: citation cards with document name, page, quote, verification state and
  an "Open page" action; the slide-over viewer loads authenticated PDF bytes from
  `/api/documents/:id/file` and renders the cited page with PDF.js (no filesystem paths
  in the browser).
- **Settings / Admin**: profile, usage totals and recent records, password-confirmed
  account deletion, admin statistics with an explicit non-admin state.
- **API additions**: `DELETE /api/account` (password-confirmed cascade delete of engine
  data, stored PDFs, documents, conversations, messages, jobs, usage, sessions and user);
  `/api/usage` recent records mapped to a safe public shape without `owner`.

### Tests executed

```
cd apps/web
npm run typecheck          → clean
npm test                   → 33 passed (6 files) in 6.90s
npm run build              → dist built in 1.14s

cd apps/api
npm run typecheck          → clean
npm test                   → 51 passed (8 files), incl. tests/account.test.ts (3 tests)
```

Web tests cover: SSE frame parsing across chunk boundaries; login/register validation and
CSRF header use; upload progress, status polling, delete and rejections; chat history,
citation viewer open at cited page, unverified citations, streamed new conversation, error
frames and refusals; dashboard statistics and error states; settings profile/usage, account
deletion confirmation/password error; admin stats and 403 state.

### Real browser verification

Vite on :5173, Express on :4000, BullMQ worker, Redis, FastAPI engine on :8001 and Ollama
`qwen3.5:4b` were started locally. A Chrome session exercised the full journey (9/9
steps passed): landing → register → upload a 2-page PDF → Pending/Processing/Ready → ask
"How many houses were damaged by the East Rapti flood in Chitwan district?" → streamed
answer "...1,240 houses... [1]" with *Citations verified* → citation opened the PDF.js
viewer on Page 2 with the quote callout and rendered canvas → navigate away/back reloads
the persisted conversation → delete document → settings/admin states → sign out and log
back in. Screenshots are stored in `docs/screenshots/`.

### Findings fixed during the milestone

1. A streamed answer could be overwritten if the initial messages fetch resolved after the
   `done` frame; `onDone` now invalidates the messages query so the cached turn is
   confirmed against the server.
2. The account-deletion form announced its validation error twice (banner and field);
   validation and server errors are now separate.
3. `apps/web` initially failed typecheck on `PDFDocumentProxy.destroy()` which does not
   exist in pdfjs-dist 6; the viewer now destroys the loading task instead.
4. `GET /api/usage` returned raw records including `owner`; it now returns only safe
   fields.

### Known limitations at this point

- No Playwright test suite yet; the browser journey was verified interactively and the UI
  is covered by Vitest/RTL with a mocked fetch layer.
- Production bundle is a single ~975 kB JS chunk (plus the PDF.js worker asset); route
  level code-splitting is not done yet.
- PDF.js re-fetches the file once in React StrictMode dev (double effect invocation);
  production renders do not.
- Admin page is read-only statistics; there is no admin user-management UI.
- `DELETE /api/account` is best-effort on the engine side per document (failures logged).

### Next action

M6: mandatory multi-user isolation and security regression tests.

---

## M6 — Security and testing

### What was added

- **API isolation tests** (`apps/api/tests/isolation.test.ts`, 11 tests): the ten
  mandatory checks expressed at the HTTP boundary with a mocked engine client so the
  assertions are about the API's scoping, ownership and citation trust:
  1. A searches PDF A; 2. B searches PDF B; 3. A cannot retrieve PDF B (all-documents
  scope only includes Alice's docs, attaching Bob's document is rejected 400, and a
  citation naming Bob's document is stripped and marked unverified); 4. B cannot
  retrieve PDF A; 5. A gets 404 on B's document and file routes while B can still
  download; 6. A cannot read, rename, delete or post to B's conversation (messages
  unchanged); 7. A cannot delete B's document (record, file and engine call untouched);
  8. the same question from A and B is sent with each owner's id and document scope and
  A's answer never contains B's figure; 9. a deleted document makes the conversation
  refuse with 409 without calling the engine; 10. persisted citations belong to the
  owner's document. Plus foreign document ids attached to a conversation are rejected.
- **Engine security tests** (`services/rag-engine/tests/test_security.py`, 10 tests):
  prompt ordering (document text appears before the rules that declare it untrusted,
  the user message is only the question); an injected claim that is not quoted from the
  page fails verification after retry and stays unverified; a passage containing a
  forged citation line cannot verify another user's document; verification without an
  injected workspace page reader raises; two users with the same file name only ever
  see their own pages and a borrowed quote cannot verify; another user's injected
  document is never retrieved or placed in the prompt; workspace document filters exclude
  other documents of the same user; the answer cache is scoped per user for the same
  question; deleting one user's document leaves the other user's vectors, retrieval and
  answers intact; workspace identifiers reject traversal and over-long values.
- **Upload validation tests** (`apps/api/tests/upload.test.ts`, 4 new tests): path-like
  file names are reduced to a base name and stored under the owner's directory;
  upper-case `.PDF` is accepted; over-long names are rejected; a multipart body with no
  file field is rejected without creating a document or queueing a job.
- **Live E2E isolation smoke** (`apps/api/scripts/smoke-isolation.mjs`): builds two
  distinct real PDFs in memory, registers two users and walks all ten checks against a
  running API, worker, Redis, FastAPI engine and Ollama, including the SSE streaming
  path and stored-message citation checks.

### Tests executed

```
cd apps/api
npm run typecheck          → clean
npm test                   → 66 passed (9 files) in 33.28s

.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
→ 64 passed, 1 warning in 10.69s
```

### Live verification

With the M5 stack still running on :4000/:8001 plus the BullMQ worker and Ollama
`qwen3.5:4b`:

```
node scripts/smoke-isolation.mjs  → ISOLATION SMOKE PASSED (17 steps)
node scripts/smoke-api.mjs <pdf>  → SMOKE PASSED (10 steps)
```

The isolation smoke printed each of the ten checks (A/B own search, cross-user
retrieval, PDF endpoint, conversation access, delete protection, cache independence,
stored citations, deletion disappearance) and passed. The model's refusal to Alice's
cross-topic probe echoed the question's words ("does not mention rice yields or
fertiliser subsidies. Not found in the indexed documents.") with status `not_found`
and no citations; the check now looks for a fact that only appears in Bob's PDF rather
than a phrase from the question.

### Finding fixed

- **Non-deterministic chat history order**: `prepareChat` sorted messages only by
  `createdAt: -1`. When a user message and its answer share the same millisecond, Mongo
  returned them in an arbitrary order, which the test caught as assistant-before-user.
  `chatService.ts` now sorts `{ createdAt: -1, _id: -1 }` and `conversationService.listMessages`
  sorts `{ createdAt: 1, _id: 1 }`, using the monotonic ObjectId as a tie-breaker.

### Honest limits of verification

- Exact-quote verification proves the quotation exists on the cited page; it is not an
  entailment check. A model that follows an injected directive inside a passage and
  copies a real sentence from that same passage can still produce a verified answer that
  misstates it. The engine tests therefore assert prompt isolation, citation scoping
  and rejection of unquoted injected claims, not that a small local model never obeys
  text inside a passage.
- The cross-user retrieval checks in the live smoke assert that no foreign document is
  cited and no foreign-only fact appears; a hallucinated claim attached to the user's
  own document is outside tenant isolation (covered by the quote check for quotations).

### Next action

M7: Dockerfiles for web/api/rag/worker, compose stack with MongoDB/Redis/Qdrant/Ollama,
health checks, volumes, env templates, CI workflow and deployment guide.

---

## M7 — Deployment

### What was built

- **Dockerfiles** (`infrastructure/docker/`): multi-stage `api.Dockerfile` (Express build +
  runtime with `node` user), `worker.Dockerfile` (same build, worker entrypoint),
  `rag.Dockerfile` (python:3.12-slim, CPU-only torch installed first, non-root uid 10001),
  `web.Dockerfile` (Vite build served by nginx).
- **`infrastructure/docker/nginx.conf`**: serves the SPA with fallback and proxies `/api/`
  to `api:4000` with proxy buffering disabled for SSE, 30 MB body limit and security headers.
- **`compose.yaml`** (root): `mongo` (7, root auth), `redis` (7-alpine, AOF), `qdrant`
  (v1.15.1), `ollama` + one-shot `ollama-init` (pulls `LLM_MODEL`), `rag`, `api`, `worker`,
  `web`; health checks on every long-running service; named volumes for Mongo, Redis,
  Qdrant, Ollama models, RAG data, PDF storage and the Hugging Face cache. Only `web` and
  a loopback-bound API port are published. Missing required secrets fail fast via
  `${VAR:?}`.
- **Env templates**: `infrastructure/compose.env.example` (Compose) and
  `infrastructure/prod.env.example` (managed services: Atlas, Qdrant Cloud, R2, hosted
  OpenAI-compatible LLM, shared storage caveat).
- **CI** (`.github/workflows/ci.yml`): engine pytest on Python 3.12 with CPU torch;
  API typecheck + tests with a MongoDB 7 service container; web typecheck + tests + build;
  compose config validation and web/api/worker image builds.
- **Docs**: `docs/deployment-guide.md` (topology, quick start, configuration, backups,
  operations, HTTPS/production guidance, troubleshooting, verification record).
- `.dockerignore` at the repository root keeps models, `.venv`, data, storage and
  `node_modules` out of build contexts.

### Verification executed

```
docker compose --env-file infrastructure/compose.env.example config -q   → valid, 9 services
docker compose ... build web api worker rag                              → all images built

full stack up with WEB_PORT=8081 / API_HOST_PORT=4100 overrides:
  mongo, redis, qdrant, rag, api, web, ollama → healthy
  ollama-init → pulled qwen3.5:4b, exited 0
  GET http://localhost:8081/api/health → ok, database connected, rag.ok true
    (qdrant_mode=server, embedding_provider=sentence-transformers, llm_provider=ollama)

SMOKE_API_URL=http://localhost:8081 node apps/api/scripts/smoke-api.mjs documind-smoke.pdf
  SMOKE PASSED (11 steps): register → upload → pending → processing → ready (1 page,
  1 chunk) → verified answer → p.1 citation → download → delete

restart persistence:
  docker compose restart mongo redis qdrant rag api worker web
  MongoDB counts unchanged; PDF still under /storage in pdf_storage volume;
  health ok; existing account logged in (200, CSRF token returned)

docker compose down -v → containers, network and volumes removed
```

### Finding fixed

- The first upload through the compose stack returned HTTP 500 with
  `EACCES: permission denied, mkdir '/storage/<userId>'` in `savePdf`. The API and worker
  images ran as `node` (uid 1000) but did not create `/storage`, so Docker initialised the
  empty `pdf_storage` volume as root. Both Dockerfiles now `mkdir -p /storage && chown -R
  node:node /storage`; the RAG image also creates `/storage` owned by uid 1000 (mode 755)
  so it stays readable to uid 10001 and writable by the API even if the engine starts
  first. Re-verified from a clean `down -v` / `up` cycle.

### Honest limits

- GPU Ollama was not tested; the full-stack run used CPU inference.
- No public/cloud deployment, TLS termination, Atlas, Qdrant Cloud, R2 bucket or hosted
  LLM provider was exercised. `prod.env.example` and the deployment guide are configuration
  guidance; they are not a tested cloud runbook.
- The RAG engine ingests PDFs from a local `STORAGE_ROOT`; `STORAGE_DRIVER=r2` in the API
  is not yet paired with an engine-side R2 fetcher.
- CI workflow syntax was authored but not run on GitHub (no remote push authorized).

---

## M8 — Portfolio preparation

### What was built

- **`README.md`** rewritten with all 29 required sections (overview, problem, features,
  screenshots, architecture diagram, stack, architecture explanation, folder structure,
  installation, environment, MongoDB, Redis, Qdrant, Ollama, Python, Node.js, Docker, running,
  tests, API docs, RAG pipeline, hybrid retrieval, citation verification, isolation,
  evaluation, deployment, security, limitations, future improvements) plus a documentation map.
- **`docs/architecture/diagrams.md`**: six Mermaid diagrams (system context, Compose topology,
  ingestion sequence, chat/verification sequence, tenant model, answer state machine).
- **Corrected `docs/architecture/target-architecture.md`**: header note that the implemented
  architecture differs (BullMQ Node worker rather than Python RQ; message route is
  `/api/conversations/:id/messages`; local storage is what the engine reads) and fixes to the
  diagrams and ADR list.
- **New guides**: `docs/development-guide.md`, `docs/testing-guide.md`,
  `docs/deployment-guide.md` (M7), `docs/privacy.md`, `docs/limitations.md`,
  `docs/demo-workflow.md`, `docs/cv-description.md`; refreshed `docs/api/rest-api.md` and
  `docs/architecture/target-architecture.md`; `.env.example` completed.
- Screenshots in `docs/screenshots/` (landing, dashboard, documents, chat answer, PDF viewer,
  deleted document); evaluation report under `evaluation/reports/`.
- `TRACKER.md` updated to all milestones complete with per-milestone commit blocks.

### Verification executed

```
README heading check: 29 numbered sections present (1–29) plus Documentation map and License
docs claims checked against source: cache key/fingerprints (cache.py), index cache key
  (hybrid.py), usage record fields (models/index.ts), account deletion cascade
  (accountService.ts), storage-owner fix (Dockerfiles)
docker compose --env-file infrastructure/compose.env.example config -q  → exit 0
no .env file present in the repository; env templates contain CHANGE_ME placeholders
```

### Honest limits

- Documentation describes the local verification recorded in M4–M7; it is not a report of a
  cloud deployment, GPU run, live R2 bucket, hosted LLM call or a CI run on GitHub.
- `docs/privacy.md` and `docs/limitations.md` describe what the code currently does; they are
  not a compliance certification.

### Next action

None — milestones M0–M8 are complete locally. Remaining work is external: credentials for R2 /
hosted LLM, a public deployment with TLS, optional GPU verification, and pushing to a remote
so CI can run.

---

## Deployment preparation — split frontend/backend

The repository stays a monorepo (`apps/web`, `apps/api`, `services/rag-engine`,
`infrastructure/`); only the deploy configuration is separated.

### What was added

- `vercel.json` (repo root): Vercel installs and builds only `apps/web`
  (`cd apps/web && npm ci`, `cd apps/web && npm run build`), publishes `apps/web/dist` and
  rewrites `/(.*)` to `/index.html` for client-side routes.
- `apps/web/.env.example`: documents `VITE_API_BASE_URL` for local development, a separate
  Vercel deployment and same-origin/empty for the nginx Compose setup. The frontend already
  read `VITE_API_BASE_URL` in `src/lib/api.ts`; no frontend source change was needed.
- API `COOKIE_SAME_SITE=lax|none` (default `lax`) used by the session cookie. `none` is
  rejected unless `COOKIE_SECURE=true`, because browsers drop non-secure cross-site
  cookies. This lets a Vercel frontend authenticate against an API on another site.
- `COOKIE_SAME_SITE` documented in `.env.example`, `infrastructure/compose.env.example`
  and `infrastructure/prod.env.example`.
- `docs/deployment-guide.md` section 9.1: Vercel project steps and backend settings table
  (`VITE_API_BASE_URL`, `PUBLIC_WEB_URL`, `CORS_ORIGINS`, `COOKIE_SECURE`,
  `COOKIE_SAME_SITE`, shared `STORAGE_ROOT`), proxy/SSE/body-size notes and a troubleshooting
  row for cross-site login. README deployment/security sections and `docs/api/rest-api.md`
  updated for the same.
- `apps/api/tests/config.test.ts` (2 tests) covers the cookie-safety validation.
- M4–M8 were committed locally on `master` in order; nothing was pushed or deployed.

### Verification executed

```
cd apps/api   → npm run typecheck clean; npm test → 68 passed (10 files) in 32.69s
cd apps/web   → npm run typecheck clean; npm test → 33 passed (6 files); npm run build → built
vercel.json   → JSON.parse valid
docker compose --env-file infrastructure/compose.env.example config -q → exit 0
git push -u origin main → main -> main; git ls-remote origin → 53310bd HEAD
```

### Honest limits

- No Vercel project was created, no backend host was provisioned and nothing was deployed;
  the repo itself is pushed to GitHub (`github.com/Sagarshrestha2301/llm_rag`, `main`).
- `vercel.json`, the cookie option and the guide are prepared from the tested code paths;
  a real Vercel → remote API login flow has not been exercised.
- The branch was renamed from `master` to `main` before pushing so CI triggers match.


