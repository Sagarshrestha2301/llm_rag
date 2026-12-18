# RAGar — Design Report

Status: reflects the code as of this commit. The last section lists the design changes
required for the free-tier cloud deployment; those are not yet implemented.

---

## 1. Repository design (monorepo)

| Path | Deployable | Stack |
|---|---|---|
| `apps/web` | yes (static) | React + TypeScript + Vite + Tailwind + shadcn/ui + PDF.js |
| `apps/api` | yes (web service) | Express 5 + TypeScript + Mongoose |
| `apps/api` (`dist/worker.js`) | yes (background worker) | Node BullMQ worker, same build as the API |
| `services/rag-engine` | yes (private HTTP service) | Python 3.12 + FastAPI + sentence-transformers + Qdrant client |
| `infrastructure/docker` | build support | api/worker/rag/web Dockerfiles, nginx.conf |
| `infrastructure/spaces` | build support (new) | HF Docker Space image, README metadata, publish script |
| `compose.yaml` | local/prod-like stack | web, api, worker, rag, ollama, mongo, redis, qdrant |

Decision: the repo stays a single monorepo. Each hosting platform is pointed at its
subfolder ("Root Directory"), so no frontend/backend folder split is needed.

## 2. Runtime components

```
Browser ── HTTPS, session cookie, CSRF ──► Express API (apps/api)
                                             │        │         │
                                      MongoDB │  Redis/BullMQ    │ internal HTTP + service token
                                             ▼        ▼         ▼
                                          app data   worker ──► RAG engine (FastAPI)
                                                                  │           │
                                                             Qdrant        LLM
                                                          (vectors)   (Ollama local
                                                                        or hosted API)
```

- **Express API** is the only public surface: auth (`/auth`), documents,
  conversations/messages, chat (plain + SSE stream), usage, rate limiting, quotas.
- **Worker** shares the API codebase; consumes BullMQ jobs and drives ingestion by
  calling the engine's internal endpoint.
- **RAG engine** (`services/rag-engine`) is private: parsing (PyMuPDF/pdfplumber/OCR),
  chunking, embeddings, hybrid retrieval, generation, verification. `docs_url` and
  `openapi_url` are disabled; every data route requires the shared service token.
- **Ollama** is the local default LLM; `LLM_PROVIDER=openai_compatible` switches to any
  OpenAI-shaped endpoint without code changes.

## 3. Trust boundaries and tenant model

1. **Browser → Express.** Session cookie, CSRF, Zod validation, rate limits. The browser
   never sees a user id it can change and never talks to the engine.
2. **Express → engine.** Bearer service token; Express sends authenticated `userId`,
   `documentId`, and a server-side storage path; the engine re-validates the path is
   inside `STORAGE_ROOT`.
3. **Engine → Qdrant/LLM.** Qdrant payloads always carry `user_id`; every search uses a
   `must` filter on it. Retrieved document text is framed as untrusted evidence in the
   prompt.

Tenant layout (per user): `DATA_DIR/workspaces/<user_id>/` holds page JSON, chunk JSONL,
answer cache and parse metadata; Qdrant points carry
`{user_id, document_id, page_start, page_end, chunk_id, text}`. Workspaces are passed
explicitly to every operation — no module-level index or shared cache.

## 4. Key flows

**Ingestion.** `POST /api/documents` → validate magic bytes/size/sha/quota → store PDF
(local or R2) → create Document + ProcessingJob → enqueue BullMQ job → worker calls
`POST /internal/documents/process` → engine parses → chunks → embeds → upserts Qdrant →
writes workspace files → status ready/failed. Idempotent per document; deletion removes
Qdrant rows by `user_id + document_id`, workspace files and the answer cache.

**Answer.** Chat request → ownership check → `POST /internal/chat` → workspace → cache →
hybrid retrieve → gate → prompt → LLM stream → verification (exact quotation + numbers)
→ citations mapped to document ids → SSE tokens then final event with citations/usage.

**Retrieval.** BM25 over workspace chunks + dense Qdrant search (user/document filters) →
Reciprocal Rank Fusion (`k=60`) → optional cross-encoder rerank → top-k to the prompt.
All knobs are env-driven; defaults are recorded in `.env.example`, not claimed optimal.

**Failure semantics.**

| Failure | Behaviour |
|---|---|
| No relevant evidence | `not_found`, exact refusal line, no model call below floor |
| Model unavailable | typed provider error → HTTP 503 → UI message |
| Quote not on page | one retry, then `unverified` with problems |
| Ingestion failure | document `failed`, job error stored, retry allowed |
| Deleted during processing | cancellation check before indexing; rows removed |

## 5. Configuration surface

All configuration is environment-driven (`app/config/settings.py`, `.env.example`):
service token; storage (`STORAGE_DRIVER=local|r2`, `STORAGE_ROOT`, R2 keys); queue
(`QUEUE_DRIVER=inline|redis`, Redis URL, worker concurrency); Qdrant (mode/url/key);
embeddings (provider/model/dim, local `bge-small-en-v1.5` at 384 dims); generation
(provider/model/base-url/ctx/temperature); retrieval knobs; optional rerank; answer cache.
Cookies: `COOKIE_SECURE`/`COOKIE_SAME_SITE` exist specifically for the split-domain
deployment (Vercel frontend + separate API host).

## 6. Free-tier deployment design (target)

| Piece | Host | Notes |
|---|---|---|
| `apps/web` | Vercel (static) | `vercel.json` already builds `apps/web/dist`; SPA rewrites included |
| `apps/api` | Render free web service | root dir `apps/api`; 512 MB RAM; sleeps after 15 min idle |
| worker | Render free background worker | same build, `npm run worker` |
| rag-engine | Hugging Face Docker Space | 2 vCPU / 16 GB RAM — enough for sentence-transformers on CPU |
| MongoDB | Atlas M0 (512 MB) | no card |
| Redis | Upstash free tier | BullMQ caveat below |
| Qdrant | Qdrant Cloud free 1 GB cluster | `QDRANT_MODE=server` + API key |
| PDF storage | Cloudflare R2 free tier (10 GB) | API already has the R2 driver |
| LLM | Groq free tier or OpenRouter `:free` models | `LLM_PROVIDER=openai_compatible` |
| Embeddings | local model inside the Space | no paid API needed |

New artifacts (this change):

- `infrastructure/spaces/rag-engine.Dockerfile` — standalone image for the Space: slim
  Python 3.12, CPU-only torch first, `app/` + requirements only, non-root UID 1000,
  uvicorn on port 7860, writable dirs under `/home/user`.
- `infrastructure/spaces/rag-engine.README.md` — Space front-matter (`sdk: docker`,
  `app_port: 7860`) plus the exact secret list the Space needs.
- `infrastructure/spaces/publish-rag-engine.ps1` — stages Dockerfile + README + engine
  sources into `.hf-space/` (gitignored) and force-pushes to the Space repo; the
  monorepo stays the single source of truth.
- `.gitignore` now excludes `/.hf-space/`.

Target env deltas vs `.env.example`:

- API: `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `CORS_ORIGINS=<vercel-url>`,
  `STORAGE_DRIVER=r2`, `QUEUE_DRIVER=redis`, `RAG_SERVICE_URL=https://<owner>-<space>.hf.space`.
- Engine (Space secrets): `QDRANT_MODE=server`, `QDRANT_URL/API_KEY`,
  `LLM_PROVIDER=openai_compatible`, `LLM_BASE_URL=<groq|openrouter>`,
  `RAG_DATA_DIR=/home/user/data`, `STORAGE_ROOT=/home/user/storage`.
- Web: `VITE_API_BASE_URL=<render-url>` baked at build time on Vercel.

## 7. Design changes required before this deploy works

The gaps below exist because the current design assumes API and engine share a filesystem
and a private network (true in `compose.yaml`, false across Vercel/Render/HF):

1. **Ingestion transport.** The engine resolves `pdf_path` under its local `STORAGE_ROOT`
   (`app/ingestion/pipeline.py`). With the API on Render and PDFs in R2, the worker must
   either stream the PDF bytes to `POST /internal/documents/process` (multipart) or the
   engine needs an R2/presigned-URL fetcher. Byte streaming through the worker is the
   smaller change; the engine's path-escape check then moves to a size/sha check.
2. **Workspace persistence.** Engine workspaces live on local disk; a Space restart or
   Render redeploys wipes them (`/home/user` is ephemeral). Dense search keeps working
   (Qdrant is external) but BM25 and the answer cache degrade. Options: sync workspace
   JSONL to R2 and rehydrate on boot, or rebuild BM25 from Qdrant payloads.
3. **Queue on free Redis.** BullMQ uses blocking connections, which are unreliable on
   Upstash's serverless tier. Fallback path exists (`QUEUE_DRIVER=inline`); decide per
   observed behaviour.
4. **Cold starts.** Render (15 min idle, ~1 min wake), Space (48 h idle, model redownload),
   Qdrant free cluster (suspends after ~1 week unused). Acceptable for a demo; document it.
5. **Cookie/CORS switch** listed above must actually be set on Render, or sessions break
   cross-site.

## 8. Verification checklist for the deployed stack

- Upload → R2 object appears; job reaches worker; Space logs show ingestion; Qdrant point
  count for the collection increases; document turns `ready`.
- Chat: citations render, PDF page navigation opens the cited page, refusal path returns
  the exact `not_found` line.
- Unauthenticated request to the Space URL returns 401/403 (service token enforced).
- Session survives across Vercel domain + Render domain with `none` cookies over HTTPS.
