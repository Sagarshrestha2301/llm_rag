# CV / portfolio description

Copy-ready descriptions for a resume, GitHub profile, LinkedIn or portfolio page. Adjust
links and dates to your own details. Numbers come from the recorded runs in `TRACKER.md`
and `evaluation/reports/`; do not inflate them.

## One-line summary

**DocuMind AI** — multi-user PDF intelligence platform with hybrid retrieval and
page-level citations verified independently of the LLM (React, Express, FastAPI, MongoDB,
Qdrant, Redis/BullMQ, Ollama).

## Short paragraph (portfolio / GitHub)

Built a full-stack, multi-tenant RAG document assistant where every answer cites an exact
quote and page and the quote is verified by code against the user's own stored pages, not
trusted from the model. The monorepo contains a React/TypeScript frontend with PDF.js
citation viewer and streaming chat, an Express 5 + BullMQ API with cookie sessions, CSRF
protection and document processing, and a private FastAPI engine that handles PDF parsing
(including OCR fallback), structure-aware chunking, BM25 + dense hybrid retrieval with
optional cross-encoder reranking, grounded generation with retry-on-failed-verification,
per-user workspaces and Qdrant tenant filtering. Verified with 68 API tests, 64 engine
tests, 33 web tests, live two-user isolation smokes, a reproducible retrieval/answer
evaluation, and a Docker Compose stack exercised end to end.

## Resume bullets

### Full-stack / AI engineer (detailed)

- Architected a multi-tenant RAG platform (React 19 + Vite + TypeScript frontend, Express 5
  + TypeScript API, FastAPI/Python RAG engine, MongoDB, Redis/BullMQ, Qdrant, Ollama) with
  per-user workspaces, Qdrant `user_id` filters and per-workspace answer caching.
- Implemented citation verification independent of the LLM: exact-quote matching against
  the cited page with whitespace normalisation and numeric checks, one retry on failure,
  `unverified` answers never cached or presented as grounded.
- Built document ingestion: magic-byte/size/quota validation, SHA-256 dedupe, local/R2
  storage abstraction, asynchronous BullMQ worker calling a private engine that parses PDFs
  (PyMuPDF/pdfplumber with OCR fallback), chunks, embeds (`bge-small-en-v1.5`) and indexes
  into Qdrant.
- Implemented hybrid retrieval: BM25 over workspace chunks with dense search, Reciprocal
  Rank Fusion, optional cross-encoder reranking, and a measured evaluation runner over a
  self-authored 40-question dataset (MRR 0.914 → 0.987 with rerank; answer metrics
  saturated and reported honestly as a regression baseline).
- Hardened sessions and isolation: server-side sessions with HMAC-hashed tokens in
  HttpOnly cookies, CSRF rotation, Zod validation, rate limits, path-traversal guards,
  ownership returning 404, prompt-injection framing; verified with 165 automated tests and
  live two-user isolation smokes.
- Built the frontend: auth flows, dashboard, upload with progress and status polling,
  streaming chat via SSE, conversation history, PDF.js citation viewer, settings/account
  deletion and admin gating; 33 Vitest/Testing Library tests and a browser-verified
  9-step user journey.
- Containerized the stack (multi-stage Dockerfiles for web/api/worker/rag, nginx reverse
  proxy with SSE-safe proxying, Compose with MongoDB/Redis/Qdrant/Ollama and health checks,
  named volumes) and validated a real upload → ingest → verified answer → delete flow
  through nginx with restart persistence; added a GitHub Actions CI workflow.

### Compact (3 bullets)

- **DocuMind AI — multi-user RAG document assistant** (React, Express/TS, FastAPI, MongoDB,
  Qdrant, Redis/BullMQ, Docker): designed tenant-isolated workspaces and hybrid
  BM25+dense retrieval with RRF and optional reranking.
- Implemented code-based citation verification (exact quote + page + numeric checks) with
  retry and refusal semantics, so answers are only marked verified when the quote exists
  on the cited page.
- Delivered tested, containerized stack: 165 automated tests (68 API, 64 engine, 33 web),
  live isolation smokes, reproducible evaluation reports, Compose stack with health checks
  and CI.

## Skills demonstrated

TypeScript, React 19, Vite, TanStack Query, Tailwind CSS, PDF.js; Node.js, Express 5,
Mongoose, Zod, BullMQ, Redis, Pino; Python 3.12, FastAPI, Pydantic, PyMuPDF/pdfplumber,
sentence-transformers, Qdrant, BM25/RRF/reranking, Ollama/LLM prompting; MongoDB, Docker,
Docker Compose, nginx, GitHub Actions, pytest, Vitest, Testing Library, Supertest; RAG
engineering, citation verification, multi-tenant security, prompt-injection defenses,
retrieval evaluation.

## Interview talking points (STAR-style)

1. **Verification, not vibes.** Problem: LLMs hallucinate citations. Action: forced quoted
   citations and wrote a verifier that checks the quote against the cited page from the
   user's own workspace; added retry-then-refuse and documented that provenance is not
   entailment (known q24 blend case). Result: 1.000 citation accuracy on the eval dataset
   and a clear failure mode instead of silent hallucination.
2. **Isolation as an invariant.** Problem: a global corpus/cache from the prototype leaked
   across users. Action: per-user workspace directories with validated ids, Qdrant `must`
   filters, per-workspace cache, API ownership as 404; proved with API tests, engine
   security tests and a live two-user smoke. Result: 10 mandatory isolation checks pass at
   three layers.
3. **Measured retrieval instead of assuming hybrid wins.** Problem: "hybrid is better" is
   often unverified. Action: built a reproducible evaluation with a hashed dataset, four
   retrieval configs and answer metrics with explicit caveats. Result: rerank clearly
   improves MRR (0.987 vs 0.914); BM25 surprisingly strong on literal questions; answer
   metrics saturated and labelled as a regression baseline, not a quality claim.
4. **Debugging under real deployment.** Problem: Compose upload failed with `EACCES` on
   `/storage`. Action: traced container UID vs named-volume ownership, fixed all three
   images consistently (node uid 1000 owns `/storage`; engine uid 10001 reads it) and
   re-verified from a clean volume cycle, including restart persistence.

## Suggested repository description

"Multi-tenant RAG for PDFs with verified page-level citations: React + Express + FastAPI +
Qdrant + Ollama, fully tested and Dockerized."

## Honest scope note (for interviews)

Local-only verification: no public cloud deployment, no GPU run, no live Cloudflare R2 or
paid LLM provider test, and CI authored but not run on GitHub. See `docs/limitations.md`
for the full list.
