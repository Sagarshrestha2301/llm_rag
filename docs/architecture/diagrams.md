# Architecture diagrams

Diagrams use Mermaid (rendered by GitHub/GitLab and most Markdown viewers). They describe
the system as implemented; file paths and endpoints match the code.

## 1. System context

```mermaid
flowchart LR
    user["User (browser)"]
    web["React SPA<br/>apps/web<br/>Vite · React 19 · TanStack Query · PDF.js"]
    api["Express API<br/>apps/api<br/>sessions · CSRF · Zod · rate limits"]
    worker["BullMQ worker<br/>apps/api dist/worker.js"]
    rag["RAG engine (private)<br/>services/rag-engine<br/>FastAPI"]
    mongo[("MongoDB 7")]
    redis[("Redis 7")]
    qdrant[("Qdrant")]
    llm["Ollama / OpenAI-compatible LLM"]
    storage[("PDF storage<br/>local volume or R2")]

    user -->|HTTPS · ragar_session cookie · X-CSRF-Token| web
    web -->|"/api/* same origin (nginx) or CORS"| api
    api --> mongo
    api -->|enqueue job| redis
    api -->|store / read PDF| storage
    api -->|"Bearer RAG_SERVICE_TOKEN<br/>user_id · document_id · storage_key"| rag
    worker -->|consume job| redis
    worker -->|process / delete| rag
    worker --> mongo
    worker -->|store / read PDF| storage
    rag -->|"read pages from STORAGE_ROOT"| storage
    rag -->|"user_id-filtered search / upsert"| qdrant
    rag -->|retrieved passages + question| llm
    rag -->|"workspaces/<user_id>/<br/>pages · chunks · cache · meta"| rag
```

Trust boundaries:

1. **Browser → Express**: the only public API. Authorization always derives the user from
   the session cookie; ids in bodies are never trusted.
2. **Express/worker → RAG engine**: private network only, authenticated with
   `Authorization: Bearer <RAG_SERVICE_TOKEN>`. The engine re-validates storage paths.
3. **RAG engine → Qdrant/LLM**: every vector operation is filtered by `user_id`;
   document text is passed to the LLM as untrusted evidence.

## 2. Container and deployment topology (Compose)

```mermaid
flowchart TB
    browser["Browser"]
    subgraph host["Single host (docker compose)"]
        subgraph public["Published ports"]
            web["web :80 → host ${WEB_PORT:-8080}<br/>nginx SPA + /api reverse proxy"]
            apiport["api :4000 → 127.0.0.1:${API_HOST_PORT:-4000}"]
        end
        subgraph private["Private network (not published)"]
            api["api"]
            worker["worker"]
            rag["rag :8001"]
            mongo[("mongo :27017<br/>mongo_data")]
            redis[("redis :6379<br/>redis_data")]
            qdrant[("qdrant :6333<br/>qdrant_data")]
            ollama["ollama :11434<br/>ollama_models"]
            init["ollama-init<br/>(one-shot pull)"]
        end
        pdfvol[("pdf_storage")]
        ragdata[("rag_data")]
        hfcache[("hf_cache")]
    end

    browser -->|HTTP :8080| web
    web -->|"/api proxy_pass"| api
    api --> mongo
    api --> redis
    api --> rag
    api --> pdfvol
    worker --> redis
    worker --> rag
    worker --> mongo
    worker --> pdfvol
    rag --> storage_check["/data (rag_data)<br/>/storage (pdf_storage)"]
    rag --> qdrant
    rag --> ollama
    rag --> hfcache
    init -->|ollama pull $LLM_MODEL| ollama
```

Only `web` and a loopback-bound API port are reachable from outside the Compose network.
See `docs/deployment-guide.md` for the managed-service (multi-host) mapping.

## 3. Ingestion flow

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as Express API
    participant M as MongoDB
    participant R as Redis (BullMQ)
    participant W as Worker
    participant E as RAG engine
    participant Q as Qdrant
    participant F as PDF storage

    B->>A: POST /api/documents (multipart PDF + CSRF)
    A->>A: extension, %PDF- magic bytes, %%EOF, size, quota, SHA-256
    A->>F: store <userId>/<documentId>.pdf
    A->>M: Document(pending) + ProcessingJob(queued)
    A->>R: enqueue job
    A-->>B: 202 {document, jobId}
    W->>R: consume job
    W->>E: POST /internal/documents/process (service token)
    E->>F: read PDF (validated inside STORAGE_ROOT)
    E->>E: parse pages (PyMuPDF/pdfplumber, OCR fallback) → chunk
    E->>E: embed chunks → write pages/chunks/meta in workspace
    E->>Q: upsert vectors (payload user_id, document_id, page range)
    E-->>W: page count, chunk count
    W->>M: Document(ready or failed), ProcessingJob(done or failed)
    B->>A: GET /api/documents/:id (poll)
    A-->>B: status ready
```

Deletion reverses this: API calls `DELETE` on the engine (falls back to delete-by-document
on failures), removes workspace files, Qdrant points for `(user_id, document_id)`, cache
entries, the PDF and MongoDB rows.

## 4. Question answering and citation verification

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant A as Express API
    participant E as RAG engine
    participant W as User workspace
    participant Q as Qdrant
    participant L as LLM
    participant M as MongoDB

    B->>A: POST /api/conversations/:id/messages[/stream] + CSRF
    A->>M: verify conversation + selected documents ownership
    A->>E: POST /internal/chat {user_id, question, history, document_ids}
    E->>W: load pages/chunks for user; check answer cache
    alt cached verified answer
        E-->>A: cached answer (no LLM call)
    else cache miss
        E->>E: BM25 over workspace chunks (document filter)
        E->>Q: dense search filtered by user_id (+ document_ids)
        E->>E: RRF fusion → optional rerank → top-k passages
        E->>L: stream prompt (passages marked untrusted)
        L-->>E: answer with [n] citation markers + quotes
        E->>E: verify_answer: each quote must exist on cited page + numbers match
        alt verification failed
            E->>L: one retry with failure feedback
            E->>E: still failing → status unverified (never cached)
        else verified
            E->>W: cache answer per workspace
        end
        E-->>A: tokens..., final {status, citations, usage, timings}
    end
    A->>A: drop citations outside selected/owned documents
    A->>M: persist user + assistant messages, update usage
    A-->>B: SSE token events + done (or JSON 201)
```

Citation verification is independent of the model: `verification/verify.py` checks the
quoted text against the cited page after whitespace normalisation, using a page reader
injected for the authenticated workspace — never a global corpus.

## 5. Tenant model

```mermaid
flowchart TB
    subgraph mongo["MongoDB (every row has owner)"]
        U["User"]
        D["Document"]
        C["Conversation"]
        MSG["Message + citations"]
        J["ProcessingJob"]
        US["UsageRecord"]
    end
    subgraph fs["RAG_DATA_DIR/workspaces/<user_id>/"]
        P["pages/<document_id>.json"]
        CH["chunks/<document_id>.jsonl"]
        ME["meta/<document_id>.json"]
        CA["cache/answers.json"]
    end
    subgraph qdrant["Qdrant points"]
        V["payload: user_id, document_id,<br/>document_name, page_start,<br/>page_end, chunk_id, text"]
    end
    U --> D
    U --> C
    C --> MSG
    U --> J
    U --> US
    U --> P
    U --> CH
    U --> ME
    U --> CA
    U --> V
```

`user_id` is validated against `^[A-Za-z0-9_-]{1,64}$` before any path is built; every
route, query, workspace file path, vector filter and cache lookup is scoped by the
session user.

## 6. Answer status state machine

```mermaid
stateDiagram-v2
    [*] --> retrieve
    retrieve --> not_found: no passages / below gate floor
    retrieve --> generate: passages found
    generate --> verify: model answer
    verify --> verified: all quotes on cited pages, numbers match
    verify --> retry: verification failed
    retry --> verify: second attempt
    retry --> unverified: still failing (not cached)
    verified --> [*]: cache stored per workspace
    not_found --> [*]: exact refusal text
```
