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

