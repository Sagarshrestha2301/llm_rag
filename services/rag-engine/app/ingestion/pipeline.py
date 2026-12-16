"""Per-document ingestion into one tenant's workspace.

Order matters: vectors and page/chunk files are written first, the metadata file last.
Retrieval discovers documents through `meta/`, so a document becomes visible only after it
is completely indexed. A failure leaves no metadata file, and the job is marked failed by
the caller.
"""

from __future__ import annotations

import time
from pathlib import Path

from app.chunking import build as chunk_builder
from app.chunking.base import DocMeta
from app.chunking.meta import to_meta
from app.config.settings import Settings
from app.embeddings.provider import EmbeddingProvider, provider_signature
from app.parsing.pdf import ParsedDocument, PdfError, parse_pdf, sha256_file, validate_pdf
from app.retrieval.hybrid import clear_index_cache
from app.retrieval.vector import QdrantVectorStore
from app.workspaces.store import Workspace, WorkspaceStore, validate_identifier


class IngestionError(RuntimeError):
    """A document that could not be ingested, with a user-safe message."""


def resolve_pdf_path(settings: Settings, pdf_path: str) -> Path:
    """Resolve an upload path and refuse anything outside the configured storage root.

    Express passes a server-side path; this check makes a compromised or buggy caller
    unable to read arbitrary files through the ingestion pipeline.
    """
    candidate = Path(pdf_path)
    if not candidate.is_absolute():
        candidate = settings.storage_root / candidate
    resolved = candidate.expanduser().resolve()
    root = settings.storage_root.resolve()
    if resolved != root and root not in resolved.parents:
        raise IngestionError("pdf path is outside the configured storage root")
    return resolved


class IngestionPipeline:
    def __init__(self, settings: Settings, store: WorkspaceStore,
                 vectors: QdrantVectorStore, embedder: EmbeddingProvider):
        self.settings = settings
        self.store = store
        self.vectors = vectors
        self.embedder = embedder

    def process(self, *, user_id: str, document_id: str, document_name: str,
                pdf_path: str, expected_sha256: str = "",
                progress=None) -> dict:
        user_id = validate_identifier(user_id, "user_id")
        document_id = validate_identifier(document_id, "document_id")
        started = time.perf_counter()
        workspace = self.store.workspace(user_id)

        def report(percent: int, stage: str) -> None:
            if progress is not None:
                progress(percent, stage)

        report(5, "validating")
        path = resolve_pdf_path(self.settings, pdf_path)
        try:
            info = validate_pdf(path, self.settings.max_upload_bytes)
        except PdfError as exc:
            raise IngestionError(str(exc)) from exc
        sha = info["sha256"]
        if expected_sha256 and expected_sha256.lower() != sha.lower():
            raise IngestionError("uploaded file hash does not match the declared hash")

        report(15, "parsing")
        parsed = parse_pdf(path, document_name, sha)

        report(45, "chunking")
        chunks = self._chunks(parsed, document_id, document_name)

        report(60, "embedding")
        vectors = self._embed(chunks)

        report(80, "indexing")
        # Idempotent re-processing: remove this document's old points first.
        self.vectors.delete_document(user_id=user_id, document_id=document_id)
        written = self.vectors.upsert(
            user_id=user_id, document_id=document_id, document_name=document_name,
            chunks=chunks, vectors=vectors,
        )

        report(92, "saving")
        self.store.save_pages(workspace, document_id, parsed.to_record())
        self.store.save_chunks(workspace, document_id, chunks)
        signature = provider_signature(self.embedder)
        self.store.save_metadata(workspace, document_id, {
            "document_id": document_id,
            "document_name": document_name,
            "sha256": sha,
            "page_count": parsed.page_count,
            "chunk_count": len(chunks),
            "unreadable_pages": parsed.unreadable_pages,
            "ocr_pages": parsed.ocr_pages,
            "parser": parsed.parser,
            "parser_version": self.settings.parser_version,
            "chunker_version": self.settings.chunker_version,
            "embedding_model": signature["model"],
            "embedding_provider": signature["provider"],
            "embedding_dim": signature["dim"],
            "vector_count": written,
            "fallback_reason": parsed.fallback_reason,
            "indexed_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "seconds": round(time.perf_counter() - started, 2),
        })
        self.store.invalidate_cache(workspace)
        clear_index_cache()
        report(100, "ready")

        return {
            "user_id": user_id,
            "document_id": document_id,
            "document_name": document_name,
            "page_count": parsed.page_count,
            "chunk_count": len(chunks),
            "vector_count": written,
            "sha256": sha,
            "ocr_pages": parsed.ocr_pages,
            "unreadable_pages": parsed.unreadable_pages,
            "seconds": round(time.perf_counter() - started, 2),
        }

    def _chunks(self, parsed: ParsedDocument, document_id: str,
                document_name: str) -> list[dict]:
        meta: DocMeta = to_meta(document_name)
        meta.file = document_name
        built = chunk_builder.chunks_for_document(parsed.pages, meta)
        records = []
        for chunk in built:
            record = chunk.as_dict()
            record["chunk_id"] = f"{document_id}:{chunk.chunk_id}"
            record["document_id"] = document_id
            record["document_name"] = document_name
            record["embedding_model"] = self.embedder.model
            record["text"] = self._bounded(record["text"])
            if record["text"]:
                records.append(record)
        if not records:
            raise IngestionError("no readable text was found in this PDF")
        return records

    @staticmethod
    def _bounded(text: str) -> str:
        # Embedding models have a token limit; 4000 characters is well inside bge-small's
        # 512 tokens for ordinary prose and keeps a pathological table from overflowing.
        return (text or "").strip()[:4000]

    def _embed(self, chunks: list[dict]) -> list[list[float]]:
        vectors: list[list[float]] = []
        batch = max(1, self.settings.embedding_batch_size)
        for start in range(0, len(chunks), batch):
            texts = [chunk["text"] for chunk in chunks[start:start + batch]]
            vectors.extend(self.embedder.embed_documents(texts))
        return vectors


def delete_document(settings: Settings, store: WorkspaceStore,
                    vectors: QdrantVectorStore, *, user_id: str,
                    document_id: str) -> dict:
    user_id = validate_identifier(user_id, "user_id")
    document_id = validate_identifier(document_id, "document_id")
    workspace = store.workspace(user_id)
    vectors.delete_document(user_id=user_id, document_id=document_id)
    removed = store.delete_document(workspace, document_id)
    clear_index_cache()
    return {"user_id": user_id, "document_id": document_id,
            "vectors_removed": True, **removed}


def document_status(store: WorkspaceStore, *, user_id: str, document_id: str) -> dict | None:
    workspace = store.workspace(user_id)
    meta = store.metadata(workspace, document_id)
    if meta is None:
        return None
    return meta
