# Demonstration workflow

A repeatable 10–15 minute walkthrough for recruiters, interviews or a portfolio demo. It
uses the real stack. If Docker or a model download is not available at demo time, use the
fallback track at the end.

## Preparation (before the session)

```bash
cp infrastructure/compose.env.example .env
# replace SESSION_SECRET, RAG_SERVICE_TOKEN, MONGO_ROOT_PASSWORD (openssl rand -hex 32)
docker compose up -d --build
docker compose logs -f ollama-init        # wait for "success"; Ctrl+C
```

First run downloads images (~6 GB), the Ollama model (~3.3 GB) and the embedding model (on
first ingestion). Start this at least 15 minutes before, and confirm:

```bash
curl http://localhost:8080/api/health     # ok:true, rag.ok:true, qdrant_mode:"server"
```

Have ready: two PDFs you are allowed to use (e.g. a public report and a short note with a
different topic). Browser at `http://localhost:8080`.

## Live walkthrough

### 1. Landing and registration (1 min)

- Open `http://localhost:8080`; show the landing page and the "exact page + quote, verified
  independently of the model" story.
- Register `alice@example.com` / a strong password. Land on the empty dashboard.

### 2. Upload and processing (2 min)

- Upload a PDF in the library. Point out:
  - validation before storage (extension, `%PDF-` magic bytes, `%%EOF`, size, quota,
    SHA-256 duplicate detection);
  - status transitions `Pending → Processing → Ready` with page and chunk counts;
  - in a second terminal: `docker compose logs -f api worker rag` — a BullMQ job calls the
    private FastAPI engine, which parses/chunks/embeds into the user's workspace and Qdrant.
- Explain what happened in the architecture diagram (`docs/architecture/diagrams.md`,
  ingestion sequence).

### 3. Ask a question and inspect a citation (3 min)

- Start a chat with the document selected. Ask a question whose answer is explicitly in
  the PDF.
- While it streams, mention: the engine searches only this user's workspace (BM25 + dense
  search with `user_id` and optional `document_id` filters, RRF fusion, optional rerank),
  sends retrieved passages to Ollama marked as untrusted evidence, then verifies every
  quotation against the cited page by code.
- Show the **verified** badge and page citation. Click it: the PDF.js viewer opens on the
  cited page with the exact quote callout.
- Ask an unanswerable question: show the `Not found in the indexed documents.` refusal
  instead of a made-up answer.
- Optional: show `docker compose logs -f rag` and point out prompt version `dm-1` and the
  verification result.

### 4. Persistence and navigation (1 min)

- Navigate to the dashboard and back. Show the conversation and its citations reload from
  MongoDB.
- If you prepared it, restart services and refresh: `docker compose restart mongo rag api
  worker` — data survives in named volumes.

### 5. Multi-user isolation (3 min) — the core security demo

- Open a private/incognito window. Register `bob@example.com`. Bob sees an empty library
  and none of Alice's documents or conversations.
- Bob uploads a different PDF and asks about its fact; his answer cites only his document.
- Show/describe the automated proof instead of manually probing URLs:
  - `apps/api/tests/isolation.test.ts` — the 10 mandatory checks at the API boundary;
  - `services/rag-engine/tests/test_security.py` — forged citations, per-user cache,
    prompt-injection ordering, identifier traversal;
  - `apps/api/scripts/smoke-isolation.mjs` — live two-user HTTP run with the ten checks
    (`ISOLATION SMOKE PASSED (17 steps)`).
- Explain the design: session user id is never accepted from request bodies, workspace
  directories are per validated user id, Qdrant queries always filter on `user_id`, the
  answer cache is per workspace, ownership failures return `404`.

### 6. Delete document / account deletion (1 min)

- As Alice, delete the document with the inline confirmation; show the empty state and
  mention that its vectors, workspace files and PDF are removed and conversations stop
  using it.
- In Settings, point out the usage summary and the account-deletion control (requires
  current password; deletes documents, engine data, storage, conversations, messages,
  jobs, usage, sessions and the user row). See `docs/privacy.md`.

### 7. Engineering evidence (2 min)

Show the measured, reproducible evidence instead of asking the audience to trust claims:

```bash
# Automated suites
cd apps/api && npm test                 # 68 tests, 10 files (needs MongoDB on :27017)
cd apps/web && npm test                 # 33 tests, 6 files
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q   # 64 tests, from repo root

# Evaluation report (committed): retrieval + answer metrics, config, dataset hash
evaluation/reports/latest.md
```

Highlight the honest interpretation from `evaluation/README.md`: retrieval MRR separates
configurations (hybrid 0.914 → rerank 0.987); answer metrics saturated on the synthetic
dataset and are a regression baseline; exact-quote verification proves provenance, not
entailment (q24 example). Mention `docs/limitations.md`.

## Fallback track (no live stack at demo time)

1. Show the committed screenshots in `docs/screenshots/` (landing, dashboard, ready
   documents, verified chat answer, PDF viewer, deleted state).
2. Show the committed evaluation report `evaluation/reports/2026-12-16T10-23-33Z-dm-eval-1.md`
   and `evaluation/README.md`.
3. Run the offline test suites (engine needs only Python + `.venv`; API needs MongoDB;
   web needs only Node).
4. Walk through `docs/architecture/diagrams.md` and the ADRs in
   `docs/architecture/decisions/`.

## Likely questions and concise answers

| Question | Answer |
|---|---|
| How do you know the answer is grounded? | The model must quote text and cite page numbers; code checks the quote exists on the cited page (whitespace-normalised, numeric check) using only the authenticated user's stored pages. Failure gets one retry, then `unverified` and is never cached or shown as verified. It proves provenance, not semantic entailment — we say so. |
| How is tenant isolation enforced? | Three layers: API ownership checks (404 on foreign ids), per-user workspace directories with validated ids, Qdrant `must` filter on `user_id` plus document filter on chat scope, per-workspace cache. Tested in API tests, engine tests and a live two-user smoke. |
| Why hybrid retrieval if BM25 looked strong? | The evaluation showed BM25 strong on literal questions and rerank improving MRR clearly (0.914→0.987), while lexical-only fails paraphrases. RRF is a cheap complement and can be disabled/weighted per deployment; numbers are in `evaluation/reports/latest.md`. |
| What happens if the LLM is down? | Typed `upstream_error`/503 from the engine, API returns a clear error; documents remain indexed and the UI shows the failure. |
| How would you scale it? | Stateless API behind a load balancer, multiple BullMQ workers sharing Redis, Qdrant server/cloud, shared storage (needs engine-side R2 support), managed MongoDB/Redis, hosted LLM provider. Limitations are listed in `docs/limitations.md`. |
| Prompt injection? | Document text is framed as untrusted evidence after system rules; unquoted injected claims fail verification; a small model can still be influenced by misleading real text — residual risk documented. |
| What is not done? | Public deployment, TLS, GPU, R2 end-to-end, live hosted LLM, observability stack, Playwright CI, email/reset, multi-format ingestion. |

## Reset after the demo

```bash
docker compose down -v     # only if the data is disposable
```
