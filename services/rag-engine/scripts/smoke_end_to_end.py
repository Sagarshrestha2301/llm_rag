"""One real end-to-end run: PDF -> ingest -> retrieve -> Ollama -> verify.

Not a test (it needs a live model); it is a manual smoke script whose output is recorded in
`docs/implementation-progress.md`.

Usage:
    .venv\\Scripts\\python.exe services/rag-engine/scripts/smoke_end_to_end.py
"""

from __future__ import annotations

import json
import os
import pathlib
import sys
import tempfile

import pymupdf

SERVICE_ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_ROOT))

root = pathlib.Path(tempfile.mkdtemp(prefix="documind-smoke-"))
os.environ.setdefault("RAG_DATA_DIR", str(root / "data"))
os.environ.setdefault("STORAGE_ROOT", str(root / "storage"))
os.environ.setdefault("EMBEDDING_PROVIDER", "hashing")
os.environ.setdefault("QDRANT_MODE", "memory")
os.environ.setdefault("QDRANT_COLLECTION", "smoke_chunks")
os.environ.setdefault("EMBEDDING_DIM", "256")
os.environ.setdefault("LLM_MODEL", os.environ.get("LLM_MODEL", "qwen3.5:4b"))

from app.api.deps import ServiceContainer  # noqa: E402
from app.config.settings import get_settings, reset_settings_cache  # noqa: E402
from app.generation.service import answer  # noqa: E402

EXAMPLE_TEXT = (
    "Flood damage in the East-Rapti basin.\n"
    "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970. "
    "Of the 139 households surveyed in the lower catchment, 71 were growers. "
    "Damage was estimated at 12,000 rupees."
)


def main() -> int:
    reset_settings_cache()
    container_settings = get_settings()
    container = ServiceContainer(container_settings)
    storage = pathlib.Path(container_settings.storage_root) / "smoke"
    storage.mkdir(parents=True, exist_ok=True)
    pdf_path = storage / "flood.pdf"
    document = pymupdf.open()
    page = document.new_page()
    page.insert_textbox(pymupdf.Rect(60, 60, 540, 760), EXAMPLE_TEXT, fontsize=12)
    document.save(str(pdf_path))
    document.close()

    processed = container.ingestion.process(
        user_id="smokeuser", document_id="smokedoc", document_name="flood.pdf",
        pdf_path=str(pdf_path))
    print("ingest:", json.dumps(processed, indent=2))

    workspace = container.store.workspace("smokeuser")
    record = answer(container.answer_deps, workspace,
                    "What was the 24-hour rainfall depth at Tistung in 1970?")
    summary = {
        "status": record["status"],
        "answer": record["answer"],
        "citations": record["citations"],
        "problems": record["problems"],
        "attempts": record["attempts"],
        "model": record["model"],
        "usage": record["usage"],
        "timings_ms": record["timings_ms"],
    }
    print("answer:", json.dumps(summary, indent=2))
    return 0 if record["status"] in ("verified", "not_found") else 1


if __name__ == "__main__":
    raise SystemExit(main())
