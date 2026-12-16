# Local RAG chat

A local question-answering app over your own PDF set. It runs fully on your machine:
FastAPI serves the web UI, retrieval finds pages, Ollama runs the local LLM, and a quote
verifier checks every cited quotation word for word against the cited page. If a quote
is not on that page, the answer is marked unverified or refused.

## Requirements

- Windows 11 (the PowerShell helper scripts are Windows-only).
- Python 3.12.
- Ollama with a local model. The code defaults to `qwen3.5:4b`.
- No internet is needed at runtime, once Python packages and the model are installed.

```powershell
ollama pull qwen3.5:4b
```

Package versions are pinned in `requirements.txt`. The exact transitive versions are in
`requirements.lock.txt`.

## Quick start

Run these commands from the project root:

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

1. Put your PDF files in `data\corpus\`. Use unique file names.
2. Build the index:

```powershell
.venv\Scripts\python.exe -m ingest.pipeline build
```

If no embedding model is in `models\`, build without the embed stage:

```powershell
.venv\Scripts\python.exe -m ingest.pipeline build --stages scan,parse,assemble,chunk
```

3. Start the model server:

```powershell
.\scripts\launch-llm.ps1
```

4. Start the UI:

```powershell
.\scripts\open-chat.ps1 -Start
```

Then open http://127.0.0.1:8000.

## Build index

The default command runs five stages:

```text
scan,parse,assemble,chunk,embed
```

- `scan`, `parse`, `assemble`: read every PDF, extract page text, and write the page
  index used by the UI (`index\pages.json` and `index\ui-pages.json`).
- `chunk`: split text and tables into chunks.
- `embed`: build the dense vector table. It needs an embedding model.

Live retrieval uses page-level BM25 over the parsed pages. Embeddings are only for the
optional dense table, so the app works with `--stages scan,parse,assemble,chunk` when no
embedding model is present. To enable embeddings, copy the old project's
`models\bge-small-en-v1.5` folder into this project's `models\` folder, or let
`sentence-transformers` download it while you are online.

Check the index status:

```powershell
.venv\Scripts\python.exe -m ingest.pipeline status --report
```

Each run resumes: unchanged documents are skipped, and only changed or new files are
processed.

## Run

| Task | Command |
|---|---|
| Start Ollama with the model | `.\scripts\launch-llm.ps1` |
| Start the UI in the console | `.\scripts\open-chat.ps1 -Start` |
| Print the UI link only | `.\scripts\open-chat.ps1` |
| Check model, UI and index | `.\scripts\health.ps1` |
| Run the server directly | `.venv\Scripts\python.exe -m ui.server` |

`ui\server.py` binds to `127.0.0.1` only. The port is `UI_PORT`, default `8000`.
`scripts\open-chat.ps1` checks for Windows-reserved ports and picks a free port in
8300-8599 if needed. It also accepts `-Port` and `-NoBrowser`.

Health check example:

```powershell
.\scripts\health.ps1 -UiPort 8000 -Model qwen3.5:4b
```

## Configuration

All variables are read from the environment when the process starts.

| Variable | Default | Meaning |
|---|---|---|
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama API address |
| `CHAT_MODEL` | `qwen3.5:4b` | Chat model name |
| `CHAT_NUM_CTX` | `4096` | Model context window |
| `CHAT_KEEP_ALIVE` | `30m` | How long Ollama keeps the model loaded |
| `CHAT_SEED` | `0` | Sampling seed |
| `CHAT_THINK` | `0` | Set to `1` to enable model thinking |
| `UI_PORT` | `8000` | UI server port |
| `BIB_MODEL` | `qwen3.5:4b` | Model for the optional bibliography stage |
| `CHAT_RERANK` | off | Set to `1` to enable the cross-encoder reranker |
| `CHAT_RERANK_DEPTH` | `10` | Pages read before reranking |
| `CHAT_RERANK_ANCHOR` | `0` | Top BM25 pages kept in front, untouched |
| `CHAT_TABLE_CONTENT` | off | Set to `1` to add table rows to passages |
| `CHAT_TABLE_NUMBERS` | `1` | Set to `0` to disable the table number pass |

Second example:

```powershell
$env:CHAT_MODEL = "mistral:7b"
$env:UI_PORT = "8001"
.\scripts\open-chat.ps1 -Start
```

## Folder map

| Path | What it does |
|---|---|
| `corpus.py` | Reads PDFs, caches page text, and runs page BM25 search |
| `data\corpus\` | Your PDF files (gitignored) |
| `models\` | Optional local embedding/reranker model files |
| `ingest\` | Ingestion pipeline, PDF parsing, OCR, manifest, index build |
| `chunk\` | Text and table chunking, metadata, review helpers |
| `retrieval\` | Hybrid search, reranker, table retrieval |
| `generation\` | Router, cache, gate, prompt, answer, quote verifier |
| `ui\` | FastAPI server, event pipeline, static UI files |
| `scripts\` | Windows start, health and offline-check helpers |
| `index\` | Generated index, cache and manifest (gitignored) |
| `logs\` | Local health logs (gitignored) |

## Tests

The copied test files are plain Python scripts. Run one at a time:

```powershell
.venv\Scripts\python.exe generation\test_verify.py
```

Model-free tests:

```text
generation\test_prompt.py
generation\test_verify.py
generation\test_router.py
generation\test_condense.py
generation\test_gate.py
generation\test_think.py
chunk\test_structure.py
chunk\test_text.py
retrieval\test_tables.py
ui\test_server.py
ui\test_pipeline.py
```

Do not run tests that need a live Ollama model or a real corpus.

## Add or replace documents

1. Put PDFs in `data\corpus\` with unique names. Subfolders are allowed.
2. Run the build command again.
3. Restart the UI, or let it pick up the changed index on the next request.

Pages with no text layer use OCR automatically through `pymupdf4llm` and RapidOCR. OCR
failures are counted and reported in the index status.

## Deploy and host

Read these limits first:

- The UI binds `127.0.0.1` only. There is no login and no HTTPS.
- Keep Ollama on `127.0.0.1:11434`. Never expose port `11434` to a network.
- To share the app, put a reverse proxy (Caddy or nginx) in front, add authentication,
  and serve HTTPS. Change the bind address only inside a controlled network.
- Keep `data\corpus\` and `index\` on persistent storage.
- The PowerShell scripts are Windows-only. On Linux run `ollama serve` and
  `.venv/bin/uvicorn ui.server:app --host 127.0.0.1 --port 8000`.

## Known limits

- Answer quality and speed depend on the model and the hardware.
- Every cited quote must be found on its page, or the answer is refused or marked
  unverified.
- Unreadable scanned pages are counted and shown.
- The answer cache is tied to the corpus and settings. A change to documents or model
  settings can cause a fresh answer.
