"""Tenant-scoped answer cache.

The original cache was one JSON file for one corpus. That file cannot be reused: it is
shared by every user and it identifies documents by bare file name. This version stores
its entries inside the workspace (`<workspace>/cache/answers.json`) and keys them on:

    question + searched question + workspace index version + model version +
    prompt version + the selected document ids

Each entry also stores a fingerprint of every page it relied on. A hit is only returned
when the page text still matches, so an edited or re-parsed document cannot replay an
answer that quotes text the verifier would no longer find.
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from app.workspaces.store import Workspace, WorkspaceStore


def norm_question(question: str) -> str:
    text = re.sub(r"\s+", " ", (question or "").lower()).strip()
    return text.rstrip(" ?.!;:")


def cache_key(*, question: str, search_question: str, index_version: str,
              model_version: str, prompt_version: str,
              document_ids: list[str] | None) -> str:
    payload = json.dumps([
        norm_question(question),
        norm_question(search_question or question),
        index_version,
        model_version,
        prompt_version,
        sorted(document_ids or []),
    ], separators=(",", ":"))
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]


def page_fingerprint(text: str) -> str:
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()[:32]


class AnswerCache:
    def __init__(self, store: WorkspaceStore, enabled: bool = True):
        self.store = store
        self.enabled = enabled

    def _load(self, workspace: Workspace) -> dict:
        path = workspace.cache_path()
        if not path.exists():
            return {}
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        return payload if isinstance(payload, dict) else {}

    def _save(self, workspace: Workspace, entries: dict) -> None:
        path = workspace.cache_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(".json.tmp")
        temporary.write_text(json.dumps(entries, ensure_ascii=False), encoding="utf-8")
        temporary.replace(path)

    def _page_text(self, workspace: Workspace, document_id: str, page: int) -> str:
        record = self.store.load_pages(workspace, document_id)
        if not record:
            return ""
        for item in record.get("pages") or []:
            if int(item.get("pdf_page") or 0) == int(page):
                return item.get("text") or ""
        return ""

    def sources_for(self, workspace: Workspace, passages: list[dict]) -> list[dict]:
        sources, seen = [], set()
        for passage in passages:
            document_id = passage.get("document_id")
            page = passage.get("page")
            if not document_id or page is None:
                continue
            key = (document_id, int(page))
            if key in seen:
                continue
            seen.add(key)
            text = self._page_text(workspace, document_id, int(page))
            sources.append({"document_id": document_id, "page": int(page),
                            "fingerprint": page_fingerprint(text) if text.strip() else ""})
        return sources

    def get(self, workspace: Workspace, key: str) -> dict | None:
        if not self.enabled:
            return None
        entry = self._load(workspace).get(key)
        if not isinstance(entry, dict):
            return None
        sources = entry.get("sources")
        if sources is None:
            return None
        for source in sources:
            stored = source.get("fingerprint")
            if not stored:
                return None
            current = page_fingerprint(self._page_text(
                workspace, source["document_id"], int(source["page"])))
            if current != stored:
                return None
        return {field: value for field, value in entry.items() if field != "sources"}

    def put(self, workspace: Workspace, key: str, record: dict) -> None:
        if not self.enabled:
            return
        entries = self._load(workspace)
        entries[key] = {**record, "sources": self.sources_for(
            workspace, record.get("passages") or [])}
        # Bound the file: a personal workspace does not need unlimited history.
        if len(entries) > 500:
            for stale in list(entries)[: len(entries) - 500]:
                entries.pop(stale, None)
        self._save(workspace, entries)
