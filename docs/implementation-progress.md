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
