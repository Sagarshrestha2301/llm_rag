"""Tenant-scoped workspace: one user's derived data, with no shared state.

A workspace is the only way the rest of the service reaches a user's pages, chunks and
cache. It validates identifiers (so a request cannot escape its directory) and exposes
paths rather than global constants.
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

from app.config.settings import Settings

SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class WorkspaceError(ValueError):
    """A workspace request that is malformed or outside its tenant root."""


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def validate_identifier(value: str, name: str) -> str:
    """IDs come from Express (Mongo ObjectIds); anything else is rejected, not sanitised."""
    candidate = (value or "").strip()
    if not SAFE_ID.match(candidate):
        raise WorkspaceError(f"invalid {name}: expected 1-64 characters of [A-Za-z0-9_-]")
    return candidate


@dataclass(frozen=True)
class Workspace:
    """One user's isolated data root.

    `document_filters` limits reads to a subset of documents; it is validated and
    applied by the store, never passed through to storage paths unbounded.
    """

    user_id: str
    root: Path
    document_filters: tuple[str, ...] | None = None

    @property
    def pages_dir(self) -> Path:
        return self.root / "pages"

    @property
    def chunks_dir(self) -> Path:
        return self.root / "chunks"

    @property
    def meta_dir(self) -> Path:
        return self.root / "meta"

    @property
    def cache_dir(self) -> Path:
        return self.root / "cache"

    def ensure(self) -> "Workspace":
        for folder in (self.pages_dir, self.chunks_dir, self.meta_dir, self.cache_dir):
            folder.mkdir(parents=True, exist_ok=True)
        return self

    def page_path(self, document_id: str) -> Path:
        return self.pages_dir / f"{validate_identifier(document_id, 'document_id')}.json"

    def chunk_path(self, document_id: str) -> Path:
        return self.chunks_dir / f"{validate_identifier(document_id, 'document_id')}.jsonl"

    def meta_path(self, document_id: str) -> Path:
        return self.meta_dir / f"{validate_identifier(document_id, 'document_id')}.json"

    def allows(self, document_id: str) -> bool:
        return self.document_filters is None or document_id in self.document_filters

    def cache_path(self) -> Path:
        return self.cache_dir / "answers.json"


class WorkspaceStore:
    """Creates workspaces and reads/writes their artifacts.

    All writes are atomic (temporary file plus replace) so a killed worker cannot leave a
    half-written page file that the verifier would then trust.
    """

    def __init__(self, settings: Settings):
        self.settings = settings
        self.settings.ensure_dirs()

    def workspace(self, user_id: str, document_ids: Iterable[str] | None = None) -> Workspace:
        uid = validate_identifier(user_id, "user_id")
        filters: tuple[str, ...] | None = None
        if document_ids is not None:
            cleaned = []
            for value in document_ids:
                cleaned.append(validate_identifier(value, "document_id"))
            filters = tuple(dict.fromkeys(cleaned))
        workspace = Workspace(user_id=uid, root=self.settings.workspaces_dir / uid,
                              document_filters=filters)
        return workspace.ensure()

    # --- documents ------------------------------------------------------
    def document_ids(self, workspace: Workspace) -> list[str]:
        if not workspace.meta_dir.exists():
            return []
        ids = sorted(path.stem for path in workspace.meta_dir.glob("*.json"))
        return [doc for doc in ids if workspace.allows(doc)]

    def metadata(self, workspace: Workspace, document_id: str) -> dict | None:
        path = workspace.meta_path(document_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def save_metadata(self, workspace: Workspace, document_id: str, record: dict) -> None:
        self._write_json(workspace.meta_path(document_id), record)

    def save_pages(self, workspace: Workspace, document_id: str, payload: dict) -> None:
        self._write_json(workspace.page_path(document_id), payload)

    def load_pages(self, workspace: Workspace, document_id: str) -> dict | None:
        path = workspace.page_path(document_id)
        if not path.exists():
            return None
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return None

    def save_chunks(self, workspace: Workspace, document_id: str, chunks: list[dict]) -> None:
        path = workspace.chunk_path(document_id)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".jsonl.tmp")
        with temporary.open("w", encoding="utf-8", newline="\n") as handle:
            for chunk in chunks:
                handle.write(json.dumps(chunk, ensure_ascii=False) + "\n")
        temporary.replace(path)

    def load_chunks(self, workspace: Workspace, document_id: str) -> list[dict]:
        path = workspace.chunk_path(document_id)
        if not path.exists():
            return []
        records = []
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                try:
                    records.append(json.loads(line))
                except json.JSONDecodeError:
                    continue
        return records

    def all_chunks(self, workspace: Workspace) -> list[dict]:
        chunks: list[dict] = []
        for document_id in self.document_ids(workspace):
            chunks.extend(self.load_chunks(workspace, document_id))
        return chunks

    def delete_document(self, workspace: Workspace, document_id: str) -> dict:
        removed = []
        for path in (workspace.page_path(document_id), workspace.chunk_path(document_id),
                     workspace.meta_path(document_id)):
            if path.exists():
                path.unlink()
                removed.append(path.name)
        self.invalidate_cache(workspace)
        return {"removed": removed}

    def document_names(self, workspace: Workspace) -> dict[str, str]:
        """document_id -> original document name, for citation lookup."""
        names: dict[str, str] = {}
        for document_id in self.document_ids(workspace):
            meta = self.metadata(workspace, document_id) or {}
            name = meta.get("document_name") or document_id
            names[document_id] = name
        return names

    def find_document_id(self, workspace: Workspace, document_name: str) -> str | None:
        for document_id, name in self.document_names(workspace).items():
            if name == document_name:
                return document_id
        return None

    # --- versions and cache --------------------------------------------
    def index_version(self, workspace: Workspace) -> str:
        """Digest of the documents retrieval would read, in a stable order."""
        entries = []
        for document_id in self.document_ids(workspace):
            meta = self.metadata(workspace, document_id) or {}
            entries.append({
                "document_id": document_id,
                "sha256": meta.get("sha256"),
                "page_count": meta.get("page_count"),
                "chunk_count": meta.get("chunk_count"),
                "parser_version": meta.get("parser_version"),
                "chunker_version": meta.get("chunker_version"),
                "embedding_model": meta.get("embedding_model"),
            })
        payload = json.dumps(entries, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]

    def invalidate_cache(self, workspace: Workspace) -> None:
        path = workspace.cache_path()
        if path.exists():
            path.unlink()

    # --- helpers --------------------------------------------------------
    @staticmethod
    def _write_json(path: Path, payload: dict) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(path.suffix + ".tmp")
        temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        temporary.replace(path)

    def purge_workspace(self, user_id: str) -> bool:
        workspace = self.workspace(user_id)
        if workspace.root.exists():
            shutil.rmtree(workspace.root)
            return True
        return False
