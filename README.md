# DocuMind AI

A multi-user document intelligence platform: upload PDFs, ask questions, and get answers
that cite the exact page and quote — each quotation checked against the page by code, not
by the model.

> **Status: in progress.** The RAG engine (M1) is built, tested and runs end to end against
> a local LLM. The Express API, React app, background workers, Docker stack and evaluation
> report are not built yet. See `TRACKER.md` for the live checklist; this README will be
> completed in M8, and every claim in it will be backed by a command that was run.

## What exists today

```
services/rag-engine/     private FastAPI service: parsing, chunking, hybrid retrieval,
                         grounded generation, exact-quote verification, tenant workspaces
docs/architecture/       audit of the source project, reuse plan, target architecture,
                         decisions (ADRs)
TRACKER.md               milestone status and acceptance evidence
```

## Quick start (RAG engine only)

Requires Python 3.12+, Ollama running locally with a chat model.

```powershell
# from the repository root
$env:PYTHONPATH="services/rag-engine"
$env:EMBEDDING_PROVIDER="hashing"     # offline development fallback; non-semantic
.venv\Scripts\python.exe -m pytest services/rag-engine/tests -q
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8001 --app-dir services/rag-engine
```

Health: `GET http://127.0.0.1:8001/internal/health`.

A real end-to-end run (build a PDF, ingest it, ask Ollama, verify the citation):

```powershell
.venv\Scripts\python.exe services\rag-engine\scripts\smoke_end_to_end.py
```

Configuration is documented in `.env.example`; every value has a safe local default and no
real secret is committed.

## Design commitments

- **Tenant isolation is structural.** Each user has a workspace directory; every vector
  search is filtered on `user_id` inside the store; the answer cache is per workspace.
- **Citations are verified independently.** A quotation must occur on the cited page after
  whitespace normalisation. A failed check is returned as `unverified` and is never
  presented as grounded or cached.
- **No invented benchmarks.** Retrieval and answer quality will be measured by the
  evaluation runner on this repository's dataset, with model names and configuration
  recorded in the report.

## Documentation

- `docs/architecture/existing-rag-audit.md` — what the source project did, and its globals
- `docs/architecture/reuse-and-refactoring-plan.md` — module-by-module migration mapping
- `docs/architecture/target-architecture.md` — the system this is becoming
- `docs/architecture/implementation-roadmap.md` — milestones and acceptance criteria
- `docs/architecture/decisions/` — ADRs
- `docs/implementation-progress.md` — engineering log with executed test output

## License

Not yet decided. Do not redistribute until a licence is added.
