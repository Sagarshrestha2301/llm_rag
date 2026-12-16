# Reuse and refactoring plan

This document maps every original module to its destination and states the change made.
The goal is to keep the working RAG logic and change only what multi-tenancy, storage and
the service boundary require.

## Migration mapping

| Original | Destination | Action | Reason |
|---|---|---|---|
| `ingest/base.py` | `services/rag-engine/app/parsing/base.py` | copy + import rewrite | `PageResult`/`Table` shapes are used by the chunker |
| `ingest/text.py` | `app/parsing/text.py` | copy + import rewrite | pymupdf4llm page parsing works |
| `ingest/ocr.py` | `app/parsing/ocr.py` | copy + import rewrite | RapidOCR fallback works |
| `ingest/tables.py` | `app/parsing/tables.py` | copy + import rewrite | table detection works |
| `ingest/manifest.py` | `app/parsing/parser.py` | refactor | keep `parse_document`, drop corpus-wide `build()` and global imports |
| `ingest/cli.py`, `drive.py`, `bibliography.py`, `verify.py` | not migrated | excluded | not needed by the product; bibliography depends on an LLM call per document and the old corpus; `verify` checks table cells at ingestion time |
| `chunk/base.py` | `app/chunking/base.py` | copy + import rewrite | `Chunk` carries page ranges and metadata |
| `chunk/structure.py` | `app/chunking/structure.py` | copy + import rewrite | heading/section logic is the reusable core |
| `chunk/text.py` | `app/chunking/text.py` | copy + import rewrite | 1000/1500-char section-bounded packing |
| `chunk/tables.py` | `app/chunking/tables.py` | copy + import rewrite | one-table-one-chunk |
| `chunk/meta.py` | `app/chunking/meta.py` | copy + import rewrite | path-derived metadata |
| `chunk/build.py` | `app/chunking/build.py` | copy + import rewrite | combines text and table chunks |
| `chunk/cli.py`, `dense.py`, `review.py`, `doc_context.py` | not migrated | excluded | CLI, LanceDB writer, review UI; replaced by the ingestion service and Qdrant |
| `corpus.py` (BM25, tokens, context, labels) | `app/retrieval/bm25.py`, `app/retrieval/text_utils.py` | refactor | remove globals, keep scoring and passage shaping |
| `corpus.py` (parse/OCR/page_text) | `app/parsing/pdf.py`, `app/citations/reader.py` | refactor | page reading is per workspace |
| `retrieval/hybrid.py` | `app/retrieval/hybrid.py` | rewrite, keep RRF | LanceDB + global chunk list replaced by Qdrant + workspace chunks |
| `retrieval/rerank.py` | `app/retrieval/rerank.py` | adapt | cross-encoder behind a flag, model path configurable |
| `retrieval/tables.py` | not migrated | excluded | table-route experiments were rejected in the source; the evaluation set will decide if they return |
| `generation/prompt.py` | `app/generation/prompt.py` | copy | prompt contract preserved (version unchanged semantics, new `PROMPT_VERSION`) |
| `generation/router.py` | `app/generation/router.py` | copy | deterministic routes |
| `generation/gate.py` | `app/generation/gate.py` | copy + floor in config | floor must be configurable per deployment |
| `generation/condense.py` | `app/generation/condense.py` | copy | follow-up rewriting |
| `generation/think.py` | `app/generation/think.py` | copy | stream filter |
| `generation/verify.py` | `app/verification/verify.py` | adapt | remove `corpus` imports; page reader injected |
| `generation/cache.py` | `app/generation/cache.py` | rewrite | tenant namespace + document IDs + page fingerprints |
| `generation/answer.py` | `app/generation/service.py` | refactor | keep the loop, replace IO with workspace + provider |
| `ui/server.py` | `app/api/routes.py` | replace | internal service API, not a public UI |
| `ui/pipeline.py` | `app/generation/streaming.py` | adapt | streaming events + citation mapping |
| `ui/static/*` | `apps/web/` | replace | React application |

## Behaviour that must not regress

1. Every answer sentence carries a passage marker; every citation has file, page and a
   quotation.
2. A quotation is accepted only if it occurs on the cited page after whitespace and quote
   normalisation (plus one first-character case flip).
3. Every number stated in a sentence must be printed on a page that sentence cites.
4. A refusal uses the exact `NOT_FOUND_TEXT` line.
5. One retry after a failed verification; a second failure is returned `unverified` and is
   never cached or presented as grounded.
6. Chunks keep `page_start`/`page_end`; citations point at the page holding the evidence.

## Deliberate removals (with justification)

- **LanceDB** — replaced by Qdrant with tenant payload filters. The original hybrid module
  documented that its fusion did not beat the page baseline on the old corpus; the new
  evaluation will measure BM25, dense and hybrid on the new dataset rather than inheriting
  that conclusion.
- **Global page index** — replaced by per-workspace chunk and page stores.
- **Global answer cache** — replaced by a per-workspace cache directory. The original file
  contained plain page text fingerprints for a single corpus; it must never be shared.
- **Bibliography extraction** — one LLM call per document for display metadata; not
  required for the product's correctness and too costly for public multi-user ingestion.
  Document display names come from the upload instead.
- **Old eval scripts** — they reference the 97-document Nepal corpus and stored runs that
  are not part of this repository. A new dataset and runner live in `evaluation/`.

## Preserved tests

Tests that exercise pure logic are ported to `services/rag-engine/tests/` and run with
pytest. Tests that depend on the old corpus, the vanilla UI or LanceDB are replaced by
workspace-level integration tests. The mapping is recorded in
`docs/implementation-progress.md`.
