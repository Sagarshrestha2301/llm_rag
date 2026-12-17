# Testing guide

RAGar has three automated test suites (Python engine, Express API, React web) plus
two live smoke scripts. Unit/integration suites run offline with test doubles for external
services; the smoke scripts exercise the real stack.

## Quick reference

| Suite | Command | Last local result |
|---|---|---|
| RAG engine (pytest) | `.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q` (from repo root) or `python -m pytest -q` (in `services/rag-engine`) | 64 passed (9 files) in 20.91 s |
| Express API (vitest) | `cd apps/api && npm test` (requires MongoDB on `127.0.0.1:27017`) | 68 passed (10 files) in 45.34 s |
| React web (vitest) | `cd apps/web && npm test` | 40 passed (8 files) in 9.25 s |
| API smoke (live stack) | `node apps/api/scripts/smoke-api.mjs <sample.pdf>` | 10–11 steps passed (M4, M6, M7) |
| Isolation smoke (live stack) | `node apps/api/scripts/smoke-isolation.mjs` | 17 steps passed (M6) |

Type checking: `cd apps/api && npm run typecheck`, `cd apps/web && npm run typecheck`.
Web production build: `cd apps/web && npm run build`.

## 1. Engine tests (`services/rag-engine/tests`)

```bash
# from services/rag-engine (or use --app-dir / PYTHONPATH from the root)
python -m pytest -q
```

The suite starts no server and downloads no model. `tests/conftest.py` points settings at a
`tmp_path` workspace, uses the deterministic **hashing embedder** (not semantic; test
double for the embedding model only) and Qdrant in `memory` mode. BM25, fusion, filtering,
verification, caching and ingestion are the real implementation. LLM calls use
`tests/support.py::FakeProvider` (scripted responses), so generation logic and retry
behaviour are tested without Ollama.

| File | Covers |
|---|---|
| `test_ingestion.py` | Ingestion of minimal PDFs generated at test time, parsing metadata, chunking and workspace writes |
| `test_chunking.py` | Chunker boundaries, page ranges, metadata |
| `test_retrieval.py` | BM25, dense, hybrid RRF fusion, document filters, rerank off/on |
| `test_verification.py` | Exact-quote verifier: whitespace normalisation, page mismatch, missing quote, numeric checks |
| `test_answers.py` | Answer flow: not-found refusal, verified answer, retry then unverified, cache only verified |
| `test_workspaces.py` | Workspace identifier validation and path traversal rejection, per-user stores |
| `test_api.py` | FastAPI routes, service-token auth, request validation, health |
| `test_app.py` | App wiring / dependencies |
| `test_security.py` | 10 security regressions: prompt-injection ordering and refusal to verify injected claims, forged cross-user citation, `verify_answer` requires a page reader, same-name PDFs for two users, foreign injected document not retrieved, workspace document filter, per-user cache, cross-user deletion, identifier traversal |

Some tests write minimal PDFs into `tmp_path`; no committed corpus is required.

## 2. API tests (`apps/api/tests`)

Requirements: a local MongoDB reachable at `mongodb://127.0.0.1:27017` (the suite uses
the database `ragar_test` and drops it). `vitest.config.ts` sets all other test env
vars itself; `QUEUE_DRIVER=inline` runs jobs in-process. The RAG client is mocked per test
(`vi.mock("../src/services/ragClient.js")`); no Python service or Ollama is needed.

```bash
cd apps/api
npm test            # vitest run
npm run test:watch
```

| File | Covers |
|---|---|
| `auth.test.ts` | Register, login, logout, session cookie, CSRF rotation, validation |
| `documents.test.ts` | CRUD, ownership checks, quotas, 404 semantics |
| `upload.test.ts` | Multipart upload, magic-byte validation (real minimal PDFs), size limits, dedupe, path-like filename sanitisation, `.PDF` case, over-long names, missing file field |
| `processor.test.ts` | Processing job lifecycle, failure handling, deletion cleanup, retry-safe behaviour |
| `conversations.test.ts` | Conversation creation, listing, ownership, messages, title update, delete |
| `chat.test.ts` | Non-stream and SSE chat, history order, citation mapping, not-found/unverified handling, ownership of selected documents |
| `usage.test.ts` | Usage records and per-user reporting |
| `account.test.ts` | Account deletion cascades and session revocation |
| `isolation.test.ts` | The 10 mandatory isolation checks at the API boundary plus foreign-document attach rejection (11 tests) |
| `config.test.ts` | `COOKIE_SAME_SITE=none` is rejected without `COOKIE_SECURE=true` and accepted with it (2 tests) |

Tests run with `fileParallelism: false` and share one database; each file calls
`startDatabase()` / `clearDatabase()` from `tests/helpers.ts`.

## 3. Web tests (`apps/web`)

Requirements: Node 22, no backend. Vitest + Testing Library + jsdom. `src/test/utils.tsx`
provides a fresh QueryClient and router helpers; `src/test/setup.ts` installs jest-dom and
browser shims.

```bash
cd apps/web
npm test
```

| File | Covers |
|---|---|
| `components/layout/app-shell.test.tsx` | Workspace shell navigation, account menu and mobile layout structure |
| `pages/landing.test.tsx` | Landing narrative, feature copy and call-to-action routing |
| `features/auth/auth.test.tsx` | Login/register forms, validation errors, redirect on success |
| `features/dashboard/dashboard.test.tsx` | Dashboard stats and empty/loading states |
| `features/documents/documents.test.tsx` | Upload control, status badges, document library, delete confirmation |
| `features/chat/chat.test.tsx` | Chat composer, streaming rendering, citation cards, citation viewer trigger, conversation reload |
| `features/settings/settings-admin.test.tsx` | Profile/usage settings and admin gating |
| `lib/stream.test.ts` | SSE parser: chunk splitting, event boundaries, error events |

API calls are mocked with `vi.mock` / fetch stubs. Frontend tests prove UI behaviour, not
tenant isolation. Tenant isolation is covered by API, engine and live smoke tests.

## 4. Live smoke scripts

Both scripts need a running stack: Express API, MongoDB, the RAG engine, and a worker
(`QUEUE_DRIVER=redis` + Redis) plus Ollama and the embedding model. They use real HTTP and
real PDFs, and register throwaway users.

### `smoke-api.mjs`

```bash
SMOKE_API_URL=http://localhost:4000 node apps/api/scripts/smoke-api.mjs path/to/sample.pdf
```

Registers a user, uploads the PDF, polls until `ready`, asks "What was the 24-hour rainfall
depth at Tistung?", asserts a `verified` answer with a verified citation on the uploaded
document, downloads the PDF, deletes it and checks it disappears from the list. The sample
PDF must contain the fact (e.g. "The 24-hour rainfall depth recorded at Tistung was
540 mm.").

### `smoke-isolation.mjs`

```bash
SMOKE_API_URL=http://localhost:4000 node apps/api/scripts/smoke-isolation.mjs
```

Generates two PDFs in memory, registers Alice and Bob, and checks (17 steps):

1. Alice searches her PDF (streamed, verified citation).
2. Bob searches his PDF (verified citation).
3. Alice asking over all documents retrieves no Bob content and cannot attach Bob's
   document.
4. Bob asking over all documents retrieves no Alice content.
5. Alice gets 404 on Bob's document PDF endpoint; Bob gets 200.
6. Alice cannot read, rename, post to or delete Bob's conversation; Bob has his messages.
7. Alice cannot delete Bob's document; Bob's file stays intact.
8. Same question to both users returns only each user's citations (no shared cache).
9. Alice deletes her document, it disappears (next question returns 409 with no ready
   documents) and Bob's file stays available.
10. Stored conversation citations belong to the owner only.

The script prints `ISOLATION SMOKE PASSED (N steps)` and exits non-zero on the first
failure. Start the API with `QUEUE_DRIVER=redis` and a running worker so ingestion happens
asynchronously, exactly as in production.

## 5. Manual end-to-end checklist

With the stack running (Compose or local dev):

1. Register, land on the dashboard.
2. Upload a PDF; watch `Queued → Preparing → Ready` with page/chunk counts.
3. Ask a question answerable from the PDF; confirm a streamed answer with a
   "Quotations matched to page" badge and a page number.
4. Open the citation; PDF.js opens on the right page and highlights the quote.
5. Reload or navigate away and back; the conversation and citations persist.
6. Sign out, sign in again; data is still there.
7. Create a second account; confirm none of the first account's documents or conversations
   are visible or reachable by URL.
8. Delete a document; confirm the empty state and that conversations referencing it handle
   the missing document gracefully.

## 6. Evaluation

The retrieval/answer benchmark is separate from the test suites:

```bash
.venv\Scripts\python.exe evaluation/run_eval.py
```

See `evaluation/README.md` for the dataset, metrics and reproduction notes. Evaluation
numbers are regression baselines, not unit-test pass criteria.

## 7. CI

`.github/workflows/ci.yml` runs the engine (`pytest -q`), API (`typecheck` + `npm test`
with a MongoDB 7 service container) and web (`typecheck` + `npm test` + `build`) jobs, plus
Compose config validation and web/api/worker image builds. The live smoke scripts and
evaluation are not run in CI because they require Ollama and a downloaded model.

## 8. Conventions for new tests

- Fix the cause of a failure; never weaken an assertion to make the suite pass.
- Put isolation regressions in both `apps/api/tests/isolation.test.ts` (API boundary) and
  `services/rag-engine/tests/test_security.py` (engine boundary) when a change affects
  both.
- Never commit real user documents, model weights, `.env` files or generated indexes.
- Keep tests offline-safe: no paid APIs, no model downloads, no network.
