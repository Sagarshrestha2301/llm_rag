---
title: RAGar Engine
emoji: 📄
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# RAGar Engine (private RAG service)

This Space hosts the RAGar retrieval/generation engine: FastAPI + sentence-transformers
embeddings + hybrid retrieval. It is **not** a user-facing app — the Express API is its
only client and authenticates with the shared `RAG_SERVICE_TOKEN`.

## Secrets to set in the Space's Settings → Variables and secrets

| Variable | Value |
|---|---|
| `RAG_SERVICE_TOKEN` | same shared token as the Express API's `RAG_SERVICE_TOKEN` |
| `QDRANT_MODE` | `server` |
| `QDRANT_URL` | Qdrant Cloud free cluster URL (`https://… cloud.qdrant.io:6333`) |
| `QDRANT_API_KEY` | cluster API key |
| `QDRANT_COLLECTION` | `ragar_chunks` |
| `RAG_DATA_DIR` | `/home/user/data` |
| `STORAGE_ROOT` | `/home/user/storage` |
| `EMBEDDING_PROVIDER` | `sentence-transformers` |
| `EMBEDDING_MODEL` | `BAAI/bge-small-en-v1.5` |
| `EMBEDDING_DIM` | `384` |
| `LLM_PROVIDER` | `openai_compatible` |
| `LLM_BASE_URL` | e.g. `https://api.groq.com/openai/v1` or `https://openrouter.ai/api/v1` |
| `LLM_API_KEY` | provider key (Groq / OpenRouter) |
| `LLM_MODEL` | provider model id |
| `RAG_SERVICE_URL` consumers | the Express API must point at `https://<owner>-<space-name>.hf.space` |

Notes:

- Model weights (~100 MB for `bge-small-en-v1.5`) download on first boot into
  `/home/user/.cache`; every cold start repeats this download (ephemeral disk).
- The Space's public URL is the engine's endpoint; the service token is the only
  thing keeping it private. Keep the token long and never log it.
