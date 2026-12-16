# Deployment guide

This guide covers running DocuMind AI as a self-contained Docker Compose stack. The same
stack is used for local production-like testing and as the reference for a single-host
deployment.

## 1. What runs

```
                       host browser
                            │  http://localhost:8080 (WEB_PORT)
                            ▼
                 ┌────────────────────┐
                 │  web (nginx)       │  serves the React build,
                 │  SPA + /api proxy  │  reverse-proxies /api/* (SSE buffering off)
                 └─────────┬──────────┘
                           │ /api
                           ▼
                 ┌────────────────────┐        ┌──────────────┐
                 │  api (Express)     │───────▶│ mongo        │
                 │  sessions, uploads │        └──────────────┘
                 └───────┬────┬───────┘
             enqueue     │    │ internal HTTP (service token)
                         ▼    ▼
                 ┌──────────┐ ┌────────────────┐      ┌──────────────┐
                 │ redis    │ │ rag (FastAPI)  │─────▶│ qdrant       │
                 │ (BullMQ) │ │ ingest + query │      └──────────────┘
                 └────┬─────┘ └───────┬────────┘
                      │ consume       │ LLM calls
                      ▼               ▼
                 ┌──────────┐ ┌────────────────┐
                 │ worker   │ │ ollama         │  + ollama-init pulls LLM_MODEL once
                 └──────────┘ └────────────────┘
```

| Service | Image / Dockerfile | Published to host | Stateful volume | Notes |
|---|---|---|---|---|
| `web` | `infrastructure/docker/web.Dockerfile` | `${WEB_PORT:-8080}:80` | – | nginx serves `apps/web/dist` and proxies `/api/` to `api:4000` |
| `api` | `infrastructure/docker/api.Dockerfile` | `127.0.0.1:${API_HOST_PORT:-4000}:4000` | `pdf_storage:/storage` | Express API, runs as `node` (uid 1000) |
| `worker` | `infrastructure/docker/worker.Dockerfile` | – | `pdf_storage:/storage` | BullMQ consumer (`node dist/worker.js`) |
| `rag` | `infrastructure/docker/rag.Dockerfile` | – | `rag_data:/data`, `pdf_storage:/storage`, `hf_cache:/cache/huggingface` | FastAPI engine, runs as uid 10001, reads PDFs only |
| `mongo` | `mongo:7` | – | `mongo_data:/data/db` | root auth enabled (`MONGO_ROOT_USERNAME/PASSWORD`) |
| `redis` | `redis:7-alpine` | – | `redis_data:/data` | AOF persistence for the job queue |
| `qdrant` | `qdrant/qdrant:v1.15.1` | – | `qdrant_data:/qdrant/storage` | server mode (`QDRANT_URL=http://qdrant:6333`) |
| `ollama` | `ollama/ollama:latest` | – | `ollama_models:/root/.ollama` | local LLM server |
| `ollama-init` | `ollama/ollama:latest` | – | – | one-shot job: waits for `ollama`, runs `ollama pull $LLM_MODEL`, then exits |

Only `web` (and the loopback-only API port for debugging) are reachable from the host.
All other services talk over the private Compose network.

## 2. Prerequisites

- Docker Engine / Docker Desktop with Compose v2 (`docker compose version`).
- Roughly 12 GB of free disk: build images (~2 GB), Ollama image (~3.5 GB), LLM model
  (`qwen3.5:4b` is ~3.3 GB), embedding model (~130 MB) and data.
- 8 GB RAM recommended. The stack runs on CPU; expect LLM answers to take tens of seconds
  on first load (model load + generation). A GPU is optional (see [GPU](#8-gpu-optional)).

## 3. Quick start

```bash
cp infrastructure/compose.env.example .env
# Generate two independent secrets:
openssl rand -hex 32    # -> SESSION_SECRET
openssl rand -hex 32    # -> RAG_SERVICE_TOKEN
# Edit .env and replace every CHANGE_ME value (SESSION_SECRET, RAG_SERVICE_TOKEN,
# MONGO_ROOT_PASSWORD).
docker compose up -d --build
```

The order is handled by health checks: `mongo`, `redis`, `qdrant` → `rag` → `api` →
`worker` / `web`. `ollama` runs independently and `ollama-init` pulls the chat model as
soon as `ollama` is healthy.

Wait for everything to report healthy / the init job to finish:

```bash
docker compose ps
docker compose logs -f ollama-init     # ends after the model is pulled
curl http://localhost:8080/api/health  # -> {"ok":true,...,"rag":{"ok":true}}
```

Open `http://localhost:8080`, register an account, upload a PDF, wait for the status to
turn `Ready`, then ask a question. For a scripted check against the running stack:

```bash
SMOKE_API_URL=http://localhost:8080 node apps/api/scripts/smoke-api.mjs path/to/sample.pdf
```

The `smoke-api.mjs` script goes through nginx, registers a throwaway user, uploads,
waits for ingestion, asks a question, verifies the citation, downloads the PDF and
deletes it. `apps/api/scripts/smoke-isolation.mjs` does a two-user isolation run against
a base URL (default `http://127.0.0.1:4012`).

Stop the stack:

```bash
docker compose down            # keeps volumes
docker compose down -v         # also deletes databases, vectors, uploads and models
```

## 4. Configuration

Copy `infrastructure/compose.env.example` to `.env` in the repository root (already in
`.gitignore`). The important variables:

| Variable | Default | Purpose |
|---|---|---|
| `SESSION_SECRET` | **required** | HMAC key for session cookies. API refuses to boot in production if missing or development-like. |
| `RAG_SERVICE_TOKEN` | **required** | Shared bearer token between API/worker and the RAG service. |
| `MONGO_ROOT_USERNAME` / `MONGO_ROOT_PASSWORD` | `documind` / **required** | MongoDB root credentials created on first boot. |
| `MONGO_DATABASE` | `documind` | Database name. |
| `COOKIE_SECURE` | `true` | Session cookie `Secure` flag. Keep `true` in production behind HTTPS. Set to `false` only for a plain-HTTP demo on a non-localhost host. |
| `PUBLIC_WEB_URL` | `http://localhost:8080` | Public origin used for link generation. |
| `CORS_ORIGINS` | `http://localhost:8080` | Comma-separated allowed browser origins. When the UI is served through nginx on the same origin, the browser only calls that origin, so this must match `PUBLIC_WEB_URL`. |
| `WEB_PORT` | `8080` | Host port for nginx. |
| `API_HOST_PORT` | `4000` | Host loopback port for the API (debugging only). |
| `VITE_API_BASE_URL` | empty | Build-time API base for the web bundle. Empty means "same origin, `/api`", which nginx proxies. Set only when the API is on a different origin. Changing it requires rebuilding the `web` image (`docker compose build web`). |
| `LLM_PROVIDER` / `LLM_MODEL` | `ollama` / `qwen3.5:4b` | Generation backend. `ollama` talks to the `ollama` service (`LLM_BASE_URL=http://ollama:11434`). `openai_compatible` works with `LLM_BASE_URL`/`LLM_API_KEY`. `ollama-init` pulls `LLM_MODEL`, so keep the two in sync. |
| `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` / `EMBEDDING_DIM` | `sentence-transformers` / `BAAI/bge-small-en-v1.5` / `384` | Embeddings used for indexing and retrieval. The model is downloaded to the `hf_cache` volume on first ingestion (the container needs outbound network once). `EMBEDDING_MODEL_PATH` points at a local directory if you mount the model instead; `hashing` is for tests only. |
| `QDRANT_COLLECTION` | `documind_chunks` | Collection name inside Qdrant. |
| `RERANK_ENABLED` | `false` | Cross-encoder rerank; leave off unless you have measured a gain. |
| `RAG_CACHE_ENABLED` | `true` | Per-workspace answer cache (verified answers only). |
| `UPLOAD_MAX_BYTES` / `DOCUMENT_QUOTA` / `STORAGE_QUOTA_BYTES` | 25 MiB / 100 / 500 MiB | Per-user upload and storage limits. |
| `WORKER_CONCURRENCY` | `2` | Jobs processed concurrently per worker container. |
| `NODE_ENV` | `production` | Enables the API's strict production config validation. |

The Compose file refuses to start if `SESSION_SECRET`, `MONGO_ROOT_PASSWORD` or
`RAG_SERVICE_TOKEN` is unset (`${VAR:?message}`). Never commit `.env`.

### Changing the model or config

```bash
# edit .env, then recreate only what needs it
docker compose up -d --force-recreate rag
docker compose up -d --force-recreate api worker
```

If you change `LLM_MODEL`, recreate `ollama-init` so the new model is pulled:
`docker compose up -d --force-recreate ollama-init`.

## 5. Data, backups and restores

| Volume | Contents | Backup |
|---|---|---|
| `documind_mongo_data` | users, sessions, documents metadata, conversations, messages, usage | `docker compose exec mongo mongodump --username documind --password "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin --db documind --archive=/data/db/backup.archive` then copy the archive out |
| `documind_pdf_storage` | original PDFs keyed by `<userId>/<documentId>.pdf` | copy from a helper container or `docker cp` |
| `documind_rag_data` | per-user workspace page/chunk JSON and the answer cache | copy |
| `documind_qdrant_data` | vector collection | copy the volume directory or take a Qdrant snapshot |
| `documind_redis_data` | BullMQ jobs (AOF) | optional; unfinished jobs are re-queued by the API on demand |
| `documind_ollama_models` | LLM weights | optional; re-pulled by `ollama-init` |
| `documind_hf_cache` | embedding model cache | optional; re-downloaded on first ingest |

The original PDFs, MongoDB metadata, workspace files and Qdrant vectors must be backed
up together; restoring only some of them leaves documents pointing at missing pages or
vectors.

## 6. Operations

```bash
docker compose logs -f api worker rag web
docker compose restart api worker
docker compose ps
```

- **More throughput:** `docker compose up -d --scale worker=2` (the worker is stateless
  apart from the shared `pdf_storage` volume and Redis queue).
- **Upgrade:** `git pull`, `docker compose build --pull`, `docker compose up -d`.
- **Rotation of secrets:** change `SESSION_SECRET` (invalidates all sessions),
  `RAG_SERVICE_TOKEN` (recreate `rag`, `api`, `worker` together) or
  `MONGO_ROOT_PASSWORD` (change it in MongoDB first, then recreate the services).
- **Non-root execution:** `api`, `worker` and `rag` run as non-root users. `/storage`
  is owned by uid 1000 in the images so the API can create per-user upload directories
  and the engine (uid 10001) can read them.

## 7. Security notes for a real deployment

The Compose file is a production-like single-host setup, not a hardener. Before exposing
it to the internet:

1. Terminate TLS in front of `web` (or add TLS to nginx) and keep `COOKIE_SECURE=true`.
2. Do not publish the API port publicly; even here it is bound to `127.0.0.1`.
3. Set `PUBLIC_WEB_URL` and `CORS_ORIGINS` to the real HTTPS origin.
4. Use strong, unique secrets and a dedicated MongoDB password; do not reuse `.env`.
5. Put a firewall/authentication layer around the admin UI (`/admin`) or restrict
   accounts with `role=admin` in MongoDB.
6. Back up the volumes on a schedule and test restores.
7. Consider pinning `ollama/ollama:latest` to a digest and monitoring disk growth of
   `ollama_models`, `hf_cache`, `pdf_storage`, `qdrant_data` and `logs`.
8. If you need object storage instead of the shared volume, the API supports
   `STORAGE_DRIVER=r2` (Cloudflare R2, S3-compatible) with `R2_*` variables; the engine
   still expects local files under `STORAGE_ROOT`, so R2 is not wired into Compose.

## 8. GPU (optional)

`compose.yaml` contains a commented reservation for the `ollama` service:

```yaml
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: all
              capabilities: [gpu]
```

Uncomment it on a host with the NVIDIA Container Toolkit and recreate `ollama`.

## 9. Production deployment with managed services

The Compose stack is intended for a single host. For a real multi-host deployment, use
`infrastructure/prod.env.example` as the checklist for environment variables (it is a
template, not read by Compose). Recommended mapping:

| Component | Managed / hosting option | Notes |
|---|---|---|
| React frontend | Any static host/CDN (Cloudflare Pages, Netlify, S3+CDN) or the `web` nginx image | Build with `VITE_API_BASE_URL=https://api.<domain>` (no trailing slash). Set `PUBLIC_WEB_URL` and `CORS_ORIGINS` to the frontend origin so session cookies and CORS line up. |
| Express API | Container host (Render, Railway, Fly.io, ECS, VM) behind HTTPS | Set `NODE_ENV=production`, `COOKIE_SECURE=true`, strong `SESSION_SECRET`, `RAG_SERVICE_TOKEN`, `MONGODB_URI` and `REDIS_URL`. The API validates these at boot and refuses to start with development defaults. |
| Background worker | Same image as the API, command `node dist/worker.js` | Must share `STORAGE_ROOT` with the API and RAG hosts (see storage note below) and reach the same MongoDB, Redis and RAG service. Scale horizontally by adding replicas. |
| RAG engine | Container host with CPU (or GPU) and a private URL | Only reachable by the API/worker; authenticated by `RAG_SERVICE_TOKEN`. Set `QDRANT_MODE=server`, `QDRANT_URL`, `QDRANT_API_KEY` and persistent `RAG_DATA_DIR`. |
| MongoDB | MongoDB Atlas | Use a dedicated database user, IP access list/VPC peering and TLS (`mongodb+srv://...`). Enable backups. |
| Qdrant | Qdrant Cloud or a self-hosted server with API key | Engine-only access; never expose the dashboard publicly. |
| Redis | Managed Redis with TLS/auth (`rediss://`) | Required for the durable BullMQ queue (`QUEUE_DRIVER=redis`). |
| Storage | Shared block/file volume (recommended today) or Cloudflare R2 (API only) | The engine ingests PDFs from `STORAGE_ROOT` on its own filesystem, so the API, worker and engine must see the same files. `STORAGE_DRIVER=r2` writes uploads to R2 from the API, but the RAG engine has no R2/S3 fetcher yet — see Known limitations. |
| LLM | Hosted OpenAI-compatible endpoint (`LLM_PROVIDER=openai_compatible`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) or your own Ollama/vLLM server on a private address | The OpenAI-compatible provider is implemented and unit-tested with mocked HTTP; it has not been exercised against a live paid provider in this repository. |
| Embeddings | Local `sentence-transformers` model on the RAG host | Download once, or bake/mount the model and set `EMBEDDING_MODEL_PATH` for offline hosts. |

HTTPS guidance:

- Terminate TLS at the load balancer/host (managed certificate) or extend the nginx config
  with a certificate. Redirect HTTP to HTTPS.
- Keep `COOKIE_SECURE=true`; the session cookie is `HttpOnly` and `SameSite` is
  configurable via `COOKIE_SAME_SITE` (`lax` default; `none` for cross-site split deploys,
  which the API only accepts together with `COOKIE_SECURE=true`).
- Serve the frontend and API on the same site (`app.example.com` → `api.example.com`) or
  allow the exact frontend origin in `CORS_ORIGINS`. Credentials are enabled, so `*` is
  not supported.
- Set `PUBLIC_WEB_URL` to the HTTPS frontend origin.

Backup guidance (managed):

- MongoDB Atlas: enable continuous backups / scheduled snapshots.
- Qdrant Cloud: enable snapshots; for self-hosted Qdrant, schedule snapshot API calls.
- `RAG_DATA_DIR` (workspace pages/chunks/cache) and `STORAGE_ROOT` (original PDFs) must
  be backed up together with MongoDB and Qdrant — citations reference page numbers stored
  in the workspace files, and vectors reference chunk ids stored there too.
- Keep at least one restore drill; see [Data, backups and restores](#5-data-backups-and-restores)
  for the Compose volume mapping.

### 9.1 Split deployment: React frontend on Vercel + backend elsewhere

The frontend is a static Vite build and can be hosted independently of the API, worker,
RAG engine and databases. The repository keeps its monorepo layout; only the deploy jobs
are separate.

**Frontend (Vercel)**

A root `vercel.json` is checked in for a zero-config import of this repository:

- `installCommand`: `cd apps/web && npm ci`
- `buildCommand`: `cd apps/web && npm run build`
- `outputDirectory`: `apps/web/dist`
- rewrite `/(.*)` → `/index.html` for client-side routes

Steps (not executed from this repository; no Vercel account, token or CLI login was used):

1. Import the GitHub repository in Vercel and keep the project **Root Directory** at the
   repository root so `vercel.json` is picked up. If you instead set Root Directory to
   `apps/web`, Vercel detects Vite automatically, but add the same `/(.*)` → `/index.html`
   rewrite (`apps/web/vercel.json`) so deep links work.
2. Add the environment variable `VITE_API_BASE_URL` set to the public HTTPS origin of the
   API (e.g. `https://api.example.com`, no trailing slash). If it is missing, the build
   falls back to `http://localhost:4000`. Leave it empty only when the API is served on
   the same origin under `/api` (the nginx Compose setup).
3. Deploy. Only `apps/web` is built; the API, worker, RAG engine and databases are not
   part of the Vercel project. From a machine with the Vercel CLI you can instead run
   `npx vercel --prod` from the repository root after setting the variable.

**Backend (API + worker + RAG engine)**

Deploy the backend using the mapping table above. The API must be reachable over HTTPS at
the origin used for `VITE_API_BASE_URL`, and these settings must line up:

| Setting | Where | Value for a split deploy |
|---|---|---|
| `VITE_API_BASE_URL` | Vercel build env | `https://api.example.com` |
| `PUBLIC_WEB_URL` | API env | `https://<vercel-project>.vercel.app` (or custom domain) |
| `CORS_ORIGINS` | API env | exact frontend origin, e.g. `https://<vercel-project>.vercel.app` (comma-separated, no `*`) |
| `COOKIE_SECURE` | API env | `true` (HTTPS only) |
| `COOKIE_SAME_SITE` | API env | `none` when frontend and API are on **different sites** (e.g. `*.vercel.app` + `*.onrender.com`); `lax` when they share a registrable domain (`app.example.com` + `api.example.com`) |
| `STORAGE_ROOT` | API, worker, RAG | shared filesystem view of the same uploads (see storage row above) |

Notes:

- Cross-site session cookies require `COOKIE_SAME_SITE=none` together with
  `COOKIE_SECURE=true`; the API refuses `none` without a secure cookie. The frontend
  already sends credentials and the CSRF header on every request.
- The frontend streams answers with `fetch` and uploads with `XMLHttpRequest`. If the API
  sits behind your own reverse proxy, disable response buffering for
  `/api/conversations/*/messages/stream` and allow request bodies up to
  `UPLOAD_MAX_BYTES` (26 MB default). Platform proxies (Render, Railway, Fly.io) handle TLS
  themselves; check their body-size limit and timeout (default `RAG_TIMEOUT_MS` is 300 s).
- Keep secrets (`SESSION_SECRET`, `RAG_SERVICE_TOKEN`, database URLs, LLM keys) in the
  hosting dashboard or secret manager, not in Vercel or committed files.

No public deployment has been performed or verified from this repository; no cloud
credentials were provided, and the instructions above are configuration guidance rather
than a tested cloud runbook.

## 10. Local development without Docker

Docker Compose is not required for development:

```bash
# 1. Engine (Python 3.12)
cd services/rag-engine && pip install -r requirements.txt
uvicorn app.main:app --port 8001

# 2. API (Node 22) + worker
cd apps/api && npm ci
npm run dev          # API on :4000
npm run worker       # separate terminal, QUEUE_DRIVER=redis

# 3. Web
cd apps/web && npm ci && npm run dev   # Vite on :5173
```

Use `.env.example` for local variables (`QUEUE_DRIVER=inline` runs jobs in-process for
tests; `COOKIE_SECURE=false` allows HTTP on localhost). See `README.md` for the full
development setup.

## 11. Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and pull requests:

| Job | What it does |
|---|---|
| `engine` | Python 3.12, CPU-only PyTorch, `pip install -r requirements.txt`, `pytest -q` in `services/rag-engine` |
| `api` | MongoDB 7 service container, `npm ci`, `npm run typecheck`, `npm test` in `apps/api` |
| `web` | `npm ci`, `npm run typecheck`, `npm test`, `npm run build` in `apps/web` |
| `docker` | `docker compose --env-file infrastructure/compose.env.example config -q` and `docker compose ... build web api worker` |

The RAG image is not built in CI (the dependency install dominates runtime); build it
locally with `docker compose build rag`.

## 12. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `EACCES: permission denied, mkdir '/storage/...'` in API logs | The `pdf_storage` volume was created by an old image without a writable `/storage`. Rebuild the images and recreate the volume (`docker compose down -v` destroys data) or `docker compose exec -u root api chown -R node:node /storage` on an existing volume. |
| `/api/health` shows `rag.ok: false` | `rag` is still starting or failed; check `docker compose logs rag`. The API's health returns 503 until MongoDB and the engine are reachable. |
| First upload stays `Processing` for a long time | The RAG container is downloading the embedding model into `hf_cache`, or the model host is unreachable. Check `docker compose logs -f rag` and allow outbound HTTPS. |
| Chat returns `upstream_error: Ollama unreachable` | `ollama` is not up yet or `LLM_BASE_URL` is wrong. Check `docker compose ps`, `docker compose logs ollama` and wait for `ollama-init` to finish pulling. |
| Chat returns `upstream_error` with model-not-found | `LLM_MODEL` differs from the model `ollama-init` pulled. Recreate `ollama-init` after fixing `.env`. |
| Login succeeds but the browser drops the cookie over `http://<lan-ip>:8080` | Browsers require `Secure` cookies to be HTTPS (localhost is exempt). For a plain-HTTP LAN demo only, set `COOKIE_SECURE=false` and `PUBLIC_WEB_URL`/`CORS_ORIGINS` to that origin. |
| CORS errors in the browser | `CORS_ORIGINS` does not include the origin you opened. With nginx same-origin mode this should equal `http://localhost:${WEB_PORT}` (or your domain). |
| Login succeeds but later requests are unauthenticated on a split deployment | Frontend and API are on different sites and the cookie is `SameSite=Lax`. Set `COOKIE_SAME_SITE=none` with `COOKIE_SECURE=true` and list the exact frontend origin in `CORS_ORIGINS`. |
| Port already in use | Set `WEB_PORT` / `API_HOST_PORT` in `.env` (or pass them as environment variables) and restart. |
| Upload fails with 413 | Raise `UPLOAD_MAX_BYTES` (and remember nginx allows up to 30 MB in `infrastructure/docker/nginx.conf`). |
| Out of disk | Prune old images (`docker image prune`), or reduce data; the LLM model and embedding cache are the largest consumers. |

## 13. Verification record

The Compose configuration in this repository was validated on a Windows 11 host with
Docker Desktop (Docker 29.10.1, Compose v5.8.1, linux/x86_64 containers):

- `docker compose --env-file infrastructure/compose.env.example config -q` — valid, 9
  services.
- Builds: `web`, `api`, `worker` and `rag` images all built locally.
- Full stack `docker compose up -d --build` (with `WEB_PORT=8081`, `API_HOST_PORT=4100`
  and matching CORS/public URL overrides for the test) — `mongo`, `redis`, `qdrant`,
  `rag`, `api`, `web`, `ollama` healthy; `ollama-init` pulled `qwen3.5:4b` and exited 0.
- `smoke-api.mjs` via nginx (`http://localhost:8081`) — `SMOKE PASSED (11 steps)`: upload
  → worker → RAG ingestion with sentence-transformers embeddings → Qdrant server →
  Ollama answer with verified citation → PDF download → delete.
- Persistence: after `docker compose restart mongo redis qdrant rag api worker web`, the
  MongoDB document counts were unchanged, the uploaded PDF was still present in the
  `pdf_storage` volume, health reported `qdrant_mode: server`, and an account created
  before the restart could log in and receive a CSRF token.
- The first run exposed the `/storage` volume ownership bug fixed in the Dockerfiles
  (see Troubleshooting); it was re-verified from a fresh `down -v` / `up` cycle.

What has **not** been exercised here:

- A GPU host (no GPU available; the Ollama container ran on CPU).
- TLS termination, external DNS and a real cloud deployment. The stack was verified
  through `http://localhost`; `COOKIE_SECURE=true` works on localhost in browsers, but
  HTTPS is required for any non-localhost origin.
- Cloudflare R2 (`STORAGE_DRIVER=r2`) — no bucket credentials were available; the
  Compose stack uses local storage on the `pdf_storage` volume.
- Multi-host orchestration (Kubernetes/Swarm) or backup/restore drills.
- Split frontend (Vercel) / backend deployment: `vercel.json` is checked in and validated as
  JSON, the frontend builds locally, and `COOKIE_SAME_SITE` is covered by API config tests.
  The monorepo is pushed to GitHub (`Sagarshrestha2301/llm_rag`, `main`), but no Vercel
  project or remote API host was created and no cloud deployment was performed.
