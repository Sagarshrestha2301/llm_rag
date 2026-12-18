# RAGar engine

Private FastAPI service that parses PDFs, builds tenant-scoped indexes, retrieves evidence
with BM25 + dense search, asks an LLM, and verifies every citation in code before an answer
is returned.

It is **never exposed publicly**. The Express API is the only client and every data
endpoint requires `Authorization: Bearer <RAG_SERVICE_TOKEN>`.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/internal/health` | service token | liveness + configuration summary (no secrets) |
| GET | `/internal/ready` | service token | storage, vector store and embedding model checks |
| POST | `/internal/documents/process` | bearer | parse, chunk, embed and index one PDF |
| POST | `/internal/documents/delete` | bearer | remove a document's vectors and files |
| GET | `/internal/documents/status` | bearer | indexed metadata for one document |
| POST | `/internal/chat` | bearer | answer one question, verified |
| POST | `/internal/chat/stream` | bearer | same, as NDJSON token events |

Request and response shapes are in `app/api/schemas.py`. The engine trusts the caller for
`user_id` only because the caller is the authenticated Express process; it still validates
the identifier and every storage path.

## Layout

```
app/
  api/          FastAPI routes, schemas, dependency container, service-token auth
  chunking/     structure-aware chunker (page ranges, sections, tables)
  citations/    (reserved for citation presentation helpers)
  config/       environment settings
  embeddings/   sentence-transformers | ollama | deterministic hashing provider
  generation/   prompt, router, gate, condense, think filter, LLM providers, cache, service
  ingestion/    per-document pipeline and deletion
  parsing/      pymupdf4llm/pdfplumber/RapidOCR parsing with a PyMuPDF fallback
  retrieval/    BM25, Qdrant vector store, hybrid RRF fusion, optional reranker
  verification/ exact-quotation, number and list-shape verifier
  workspaces/   tenant directory abstraction and artifact storage
scripts/
  smoke_end_to_end.py
tests/
```

## Run locally

```powershell
# from the repository root, with the shared virtual environment
$env:PYTHONPATH="services/rag-engine"
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine
```

`RAG_DATA_DIR` holds derived artifacts (`workspaces/<user_id>/…`) and the embedded Qdrant
database when `QDRANT_MODE=local`.

## Test

```powershell
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
```

The tests are offline: they use the deterministic hashing embedder and in-memory Qdrant.
The retrieval, fusion, filtering, verification and ingestion code under test is the real
code, not a mock.

## Guarantees

- Every Qdrant search is filtered on `user_id` inside the store; a caller cannot forget it.
- Documents become visible only after their metadata file is written, so a partial index is
  never retrieved.
- A quotation is accepted only if it occurs on the cited page after whitespace and quote
  normalisation. The LLM never verifies itself.
- An unverified answer is returned as `unverified` with problems, and is never cached.
- The answer cache lives inside one workspace and is invalidated when a cited page changes.
