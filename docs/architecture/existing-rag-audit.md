# Existing RAG project — audit

Source inspected: `C:\Users\sagar\Downloads\project\rag-project` (read-only).
Destination copy inspected: repository root at the start of this work
(`corpus.py`, `ingest/`, `chunk/`, `generation/`, `retrieval/`, `ui/`).

Nothing in the source project was modified. The destination contained a code-only copy
(one initial commit, `222c875`); data, indexes and models are gitignored.

---

## 1. Folder structure (source, code only)

```
rag-project/
  corpus.py                 page index, extraction, OCR fallback, BM25, context windows
  ingest/
    base.py                 PageResult / Table / parser registry
    text.py                 pymupdf4llm page parser (text + blocks)
    ocr.py                  RapidOCR through pymupdf4llm, per document
    tables.py               PyMuPDF + pdfplumber table detection
    manifest.py             per-document page/table parsing
    pipeline.py             resumable ingestion (SQLite manifest, shards, scan/parse/assemble/chunk/embed)
    bibliography.py         LLM-proposed, page-verified bibliographic record
    drive.py                hardlink/copy corpus staging
    verify.py               table-cell verification against page words
    cli.py                  ingestion CLI
  chunk/
    base.py                 Block / Section / DocMeta / Chunk dataclasses
    structure.py            heading detection, section splitting
    text.py                 section-bounded, 1000-char target text chunks, 15% overlap
    tables.py               one-table-one-chunk, caption/units/footnotes recovery
    meta.py                 year/publisher/doc-type from path and page 1
    build.py                text + table chunks in reading order
    dense.py                bge-small embeddings -> LanceDB
    review.py, doc_context.py, cli.py
  retrieval/
    hybrid.py               page BM25 + chunk BM25 + chunk dense, RRF
    rerank.py               cross-encoder reranking behind CHAT_RERANK
    tables.py               table-focused retrieval behind flags
  generation/
    answer.py               route -> cache -> retrieve -> gate -> prompt -> model -> verify -> retry
    prompt.py               prompt s6-11 and NOT_FOUND_TEXT
    router.py               rule-based route selection (greeting/followup/summary/table/normal)
    gate.py                 retrieval floor + verdict resolution
    verify.py               exact quotation, number and list-shape verification
    cache.py                JSON answer cache with page fingerprints
    condense.py             follow-up rewriting
    think.py                streaming  thinking tag filter
  ui/
    server.py               FastAPI: NDJSON chat stream, PDF route, static files
    pipeline.py             streaming wrapper + debug payload
    static/                 vanilla JS UI, PDF.js viewer
```

Other top-level material in the source is process documentation (`STATUS.md`,
`DECISIONS.md`, `EVAL.md`, `TRACKER.md`, reports, benchmarks) and generated artefacts
(`index/`, `data/`, `models/`, `backups/`, `logs/`, `tools/`). None of it is application
code and none of it is copied into the new project.

---

## 2. Python dependencies (source `requirements.txt`)

| Area | Package | Version |
|---|---|---|
| Parsing | `pymupdf4llm`, `pymupdf` | 2.1 / 2.1 |
| Tables | `pdfplumber` | 0.11.10 |
| Vector store | `lancedb` | 0.41.0 |
| Numerics | `numpy`, `pyarrow`, `scipy`, `Pillow` | 2.5.4 / 26.0.1 / 1.18.1 / 13.0.0 |
| Embeddings / rerank | `sentence-transformers`, `torch` | 6.3.0 / 2.15.0 |
| Web | `fastapi`, `uvicorn`, `httpx` | 0.162.5 / 0.54.0 / 0.28.1 |
| OCR | `rapidocr` | 3.10.0 |

Python 3.12.10, project-local interpreter originally at `tools\python312\`.

---

## 3. Pipeline as implemented

### 3.1 PDF ingestion and extraction

- `corpus.files(root)` recursively lists PDFs, refusing duplicate file names.
- `corpus.parse_document(pdf)` opens with PyMuPDF, extracts `page.get_text()`, and if any
  page has fewer than `MIN_PAGE_CHARS = 40` characters, OCRs the whole document with
  `pymupdf4llm.to_markdown(use_ocr=True, ocr_dpi=200)` (RapidOCR).
- Pages are truncated to `MAX_PAGE_CHARS = 6000` and stored as
  `{doc, page, label, text, source}`.
- `ingest.manifest.parse_document` is the richer path: `pymupdf4llm` markdown text plus
  block geometry, tables through PyMuPDF + pdfplumber, OCR fallback per page.
- `ingest.pipeline` orchestrates scan (SHA-256, duplicates), parse (isolated child process
  per document, resumable shards), assemble (`index/pages.json`,
  `index/parsed/pages.jsonl`), chunk, embed (LanceDB).

### 3.2 Chunking

- `chunk.structure` detects numbered headings (two shapes), rejects decimal cells and
  affiliation lines, groups blocks into sections, and falls back to one section per page
  when a document has no headings.
- `chunk.text.TextChunker` packs section paragraphs into ~1000-character chunks with a
  1500-character cap and 15% sentence overlap; never crosses a heading; prefixes every
  chunk with `{year} {publisher} | {doc_type} | {section path} | p{start}-{end}`.
- `chunk.tables` emits one chunk per table with caption, units and footnotes; text
  blocks inside a table bbox are skipped by the text chunker.
- Page ranges (`page_start`, `page_end`) are preserved on every chunk.

### 3.3 Retrieval

- `corpus.BM25` — standard BM25 (`k1=1.5`, `b=0.75`) over page token lists, with an IDF
  map and per-document term counts. One global `_CACHE_BM25` avoids rebuilding.
- `corpus.search` ranks pages, filters `score <= 0`, and builds a prompt context
  (`context_for`: 700-character page head plus a 1200-character best-term window;
  optional numeric window for table pages).
- `retrieval.hybrid` fuses page BM25, chunk BM25 and chunk dense (LanceDB, bge-small) with
  RRF (`k=60`, weights page 1.0 / chunk 1.0 / dense 0.7). Its own module docstring records
  the measured result: **it did not beat the page-level baseline** and the UI does not use
  it (25/26 baseline vs best fused 23/26, MRR 0.885 vs 0.500).
- `retrieval.rerank` adds a CPU cross-encoder (`ms-marco-MiniLM-L-6-v2`) behind
  `CHAT_RERANK`; measured and **not kept**.

### 3.4 LLM integration and generation

- `generation.answer.answer()` is the orchestrator.
- Ollama `/api/chat` via `httpx`; non-streamed for evaluation, streamed (`stream: true`)
  when an `on_token` callback is supplied.
- Model, `num_ctx`, seed 0, temperature 0.0, `keep_alive` and think-mode are environment
  driven (`CHAT_MODEL`, `CHAT_NUM_CTX`, `CHAT_KEEP_ALIVE`, `CHAT_THINK`).
- One retry after a failed verification, unless 85% of the context was already used.
- Streaming filter strips ` thinking` blocks (`generation.think`).

### 3.5 Prompt construction

`generation.prompt.build_system` numbers every passage and prints its file name and page
three times (heading, footer, rules example). The rules require a `[n]` marker after every
factual sentence and a trailing citation block:

```
[1] <file name>, p. <page>: "<quotation copied character for character>"
```

`NOT_FOUND_TEXT = "Not found in the indexed documents."` is the only accepted refusal.
`PROMPT_VERSION = "s6-11"` participates in the cache key.

### 3.6 Citation verification

`generation.verify.verify_answer` is pure code, independent of the LLM:

1. Parses citation lines (strict shape and a passage-heading shape).
2. Checks the cited file name and page against the numbered passage.
3. Checks every quotation is an exact substring of the cited page after whitespace and
   typographic-quote normalisation (plus a single first-character case flip).
4. Rejects `...` inside quotations.
5. Checks every number a sentence states appears on a page that sentence cites.
6. Checks list-shape rules for list questions.
7. Returns `ok`, `problems`, `citations`, `verified_quotes`, refusal form.

The verifier reads page text through `corpus.page_text(doc, page)`, which resolves the
file under `data/corpus` and falls back to `index/pages.json` OCR text.

### 3.7 Answer cache

`generation.cache` stores JSON at `index/answer-cache.json`. The key is
`sha256(question, search_question, index_version, model_version, prompt_version)` where:

- `index_version` is a digest of `[name, size, mtime_ns]` for every corpus PDF,
- `model_version` is `name:digest` from Ollama where available,
- `prompt_version` is `PROMPT_VERSION` plus the rerank suffix.

Each entry stores a SHA-256 fingerprint of every cited page's text; a hit is rejected if
any fingerprint changed or the index is stale. Entries are cached only for verified
answers and refusals, never unverified ones.

### 3.8 PDF serving and UI

`ui/server.py` serves `GET /pdf/{name}` from the corpus after a name-only path check, and
`POST /api/chat` streams `start` / `token` / `done` / `error` NDJSON events. The browser
opens `#page=N` for citations.

### 3.9 Tests

Existing test scripts (mostly standalone runners with `main()`, 17 collected by pytest):

- `chunk/test_structure.py`, `test_text.py`, `test_tables.py`, `test_meta.py`,
  `test_cli.py`, `test_review.py`
- `generation/test_prompt.py`, `test_router.py`, `test_gate.py`, `test_condense.py`,
  `test_think.py`, `test_verify.py`, `test_cache.py`, `test_answer.py`
- `ingest/test_pipeline.py`, `test_bibliography.py`
- `retrieval/test_rerank.py`, `test_tables.py`
- `ui/test_pipeline.py`, `test_server.py`

Verified baseline in the destination copy before any change:

```
17 passed, 1 warning in 3.13s
```

(The count is 17 because most files are script-style and only the pytest-style functions
are collected; the scripts' own checks are not part of that number.)

### 3.10 Environment variables

`OLLAMA_URL`, `CHAT_MODEL`, `CHAT_NUM_CTX`, `CHAT_KEEP_ALIVE`, `CHAT_THINK`, `CHAT_SEED`,
`CHAT_RERANK`, `CHAT_RERANK_DEPTH`, `CHAT_TABLE_RETRIEVAL`, `CHAT_TABLE_CONTENT`,
`CHAT_TABLE_NUMBERS`, `UI_PORT`.

---

## 4. Global state and path dependencies

| Location | Global / absolute dependency | Consequence for multi-tenant use |
|---|---|---|
| `corpus.ROOT` / `CORPUS` / `INDEX_CACHE` | absolute paths from `__file__` | one corpus for the whole process |
| `corpus._CACHE_BM25` / `_CACHE_KEY` | process-global BM25 cache keyed on `id(index)` | two tenants would share scorer state |
| `generation.answer._INDEX` | process-global page index | all users search the same pages |
| `generation.cache.CACHE_PATH` | `index/answer-cache.json` | **one shared answer cache** |
| `retrieval.hybrid.CHUNKS/DB/MODELS` | absolute paths | one chunk table, one vector DB |
| `ingest.pipeline.DEFAULT_CORPUS/INDEX` | absolute defaults | ingestion of one corpus only |
| `ui.pipeline.bibliography` | `index/bibliography.json` | one metadata file |
| `ui.pipeline.pdf_path` | resolves inside `corpus.CORPUS` | no per-user document storage |
| `retrieval.rerank` | `models/ms-marco-...` under root | shared, read-only (acceptable) |
| `ingest.pipeline` manifest | `index/manifest.sqlite` | one manifest |

### Does citation verification depend on the original corpus location?

**Yes.** `verify.verify_answer` calls `corpus.page_text(doc, page)` by default, which
resolves the name under `corpus.CORPUS` (`<root>/data/corpus`) and falls back to
`index/pages.json`. Without both the PDF and the OCR index at those locations, quotation
checks fail. The function already accepts a `check_page` override, which is the seam the
new engine uses.

### How does the cache identify documents?

By **bare file name plus page number** (`(doc, page)`), not by a document ID. The page
fingerprint is the SHA-256 of the indexed page text. The cache key uses a digest of the
whole corpus signature (name, size, mtime). In a multi-user system a name collision across
tenants is possible and the cache is a single file, so the cache cannot be reused as-is.

### Does ingestion support configurable corpus and index locations?

Partially. `ingest.pipeline.build(root, index_dir, ...)` and
`corpus.files(root)`/`corpus.path_for(root)` accept parameters, and the CLI exposes
`--corpus`/`--index`. But `corpus.build()` defaults to the global paths, the parser child
process is spawned with hard-coded `ROOT`, and `chunk.dense`/`hybrid` hard-code
`index/` and `models/`. So the functions can be pointed elsewhere; the application
cannot run two corpora side by side.

---

## 5. What is reusable, what needs work, what is missing

### Reusable with minimal change

- `ingest/base.py`, `ingest/text.py`, `ingest/ocr.py`, `ingest/tables.py`,
  `ingest/manifest.py` — parsing and OCR.
- `chunk/base.py`, `chunk/structure.py`, `chunk/text.py`, `chunk/tables.py`,
  `chunk/meta.py`, `chunk/build.py` — chunking with page ranges.
- `generation/prompt.py`, `router.py`, `gate.py`, `condense.py`, `think.py` — prompt,
  routing, retrieval floor, follow-up rewriting, stream filtering.
- `generation/verify.py` — exact quotation, numeric and list verification (needs an
  injected page reader).
- `corpus.BM25` and tokenizer — BM25 scoring.

### Requires refactoring

- `corpus.py` — split into page reading, BM25, context windows; remove globals; make
  every path a parameter.
- `generation/answer.py` — replace global index and Ollama-only call with workspace
  context and provider abstraction; keep the retry/verify loop.
- `generation/cache.py` — tenant-scoped cache, document-ID-based fingerprints.
- `retrieval/hybrid.py` — replace LanceDB with Qdrant, add tenant filters, keep RRF.
- `ui/server.py` / `ui/pipeline.py` — become an internal FastAPI service, not a public UI.
- `ingest/pipeline.py` — becomes a per-document, per-tenant job.

### Replace

- LanceDB (single embedded table) → Qdrant with payload filtering.
- The relative/global corpus layout → per-user workspace layout.
- The vanilla-JS UI → React application.
- Direct browser → Ollama calls (none today, but the UI is the only client) → Express
  backend with sessions.

### Missing entirely

- Users, authentication, authorization, sessions.
- Tenant isolation in storage, retrieval, cache and citations.
- Document IDs, ownership, quotas, dedup by hash at the API layer.
- Background job queue and status reporting.
- Conversation persistence and multi-conversation UI.
- Upload validation, size limits, R2 storage.
- Rate limiting, CSRF, security headers at the app layer.
- API documentation, OpenAPI for the Node API.
- RAG evaluation harness suitable for regression comparisons (the source has eval scripts
  and stored runs, but they are tied to the old corpus and are not copied).
- Docker/compose, CI, deployment configuration.

---

## 6. Verified defects / risks found during the audit

1. `corpus.build()` writes to a global `index/pages.json`; concurrent tenants would
   overwrite each other.
2. `generation.cache` is a single JSON file with no tenant dimension — the clearest
   cross-user data-leak risk if reused unchanged.
3. `verify.verify_answer` defaults to the global corpus; an injected reader is mandatory.
4. `ui.pipeline.pdf_path` rejects path separators but resolves any name under the corpus;
   in a multi-user product the PDF route must be ownership-checked by the Node API.
5. `ingest.pipeline` spawns parse children with `cwd=ROOT`; a service deployment must pass
   explicit workspace paths.
6. `retrieval.hybrid` and `chunk.dense` hard-code `models/` and `index/`.
7. The destination's `.venv` is Python 3.14 while the source pins 3.12; the new service
   declares its own interpreter requirement and is tested with both interpreters where
   installed.

---

## 7. Audit conclusion

The valuable, hard-won parts of the source project are the **parsing/OCR tiers, the
structure-aware chunker, the prompt contract, and the exact-quotation verifier**. Those are
kept. The corpus-wide page index, the shared answer cache, LanceDB and the local UI are
replaced with tenant-aware equivalents. The measured negative results (hybrid worse than
page BM25 on that corpus, reranker not kept) are preserved as documentation and will be
re-measured on the new evaluation set instead of being assumed.
