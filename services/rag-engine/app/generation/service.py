"""Answer one question inside one workspace.

This is the migrated `generation.answer` loop with three changes:

1. every retrieval call receives a `Workspace`, so the tenant filter is structural;
2. the model is an injected provider instead of a module-level Ollama URL;
3. the page reader used by verification is built from the workspace's own extracted
   pages, never from a global corpus.

The contract is unchanged: retrieve, gate, prompt, ask, verify, retry once, never present
an unverified answer as grounded, and never cache an unverified one.
"""

from __future__ import annotations

import time

import httpx

from app.config.settings import Settings
from app.generation import condense, gate, prompt, router
from app.verification import verify
from app.generation.cache import AnswerCache, cache_key
from app.generation.provider import LLMProvider, ProviderError
from app.retrieval.hybrid import HybridRetriever
from app.retrieval.rerank import Reranker
from app.workspaces.store import Workspace, WorkspaceStore

GREETING_REPLY = (
    "Hello. Ask me about the documents you have uploaded — I will answer only from them "
    "and show the page each answer comes from."
)

RETRY_HEADROOM = 0.85


class AnswerDeps:
    """Everything an answer needs, built once per process."""

    def __init__(self, settings: Settings, store: WorkspaceStore,
                 retriever: HybridRetriever, provider: LLMProvider,
                 cache: AnswerCache, reranker: Reranker | None = None):
        self.settings = settings
        self.store = store
        self.retriever = retriever
        self.provider = provider
        self.cache = cache
        self.reranker = reranker


def model_version(provider: LLMProvider, settings: Settings) -> str:
    """Follow the weights, not just the tag, when the provider exposes a digest."""
    if provider.name == "ollama":
        try:
            with httpx.Client(timeout=5) as client:
                tags = client.get(f"{settings.llm_base_url.rstrip('/')}/api/tags").json()
            for entry in tags.get("models", []):
                name = entry.get("name", "")
                if name == provider.model or name.split(":")[0] == provider.model.split(":")[0]:
                    digest = entry.get("digest") or ""
                    return f"{provider.model}:{digest[:12]}" if digest else provider.model
        except (httpx.HTTPError, ValueError):
            pass
    return provider.model


def _page_reader(store: WorkspaceStore, workspace: Workspace):
    names = store.document_names(workspace)

    def read_page(document_name: str, page: int) -> str:
        document_id = next((doc for doc, name in names.items() if name == document_name), None)
        if document_id is None:
            return ""
        record = store.load_pages(workspace, document_id)
        if not record:
            return ""
        for item in record.get("pages") or []:
            if int(item.get("pdf_page") or 0) == int(page):
                return item.get("text") or ""
        return ""

    return read_page


def _record(question: str, settings: Settings, **fields) -> dict:
    base = {
        "question": question,
        "answer": "",
        "status": "unverified",
        "citations": [],
        "problems": [],
        "attempts": 0,
        "passages": [],
        "model": settings.llm_model,
        "prompt_version": prompt.PROMPT_VERSION,
        "usage": {},
        "timings_ms": {},
        "gate": {},
        "route": {},
        "search_question": question,
        "condensed": False,
        "cached": False,
    }
    base.update(fields)
    return base


def answer(deps: AnswerDeps, workspace: Workspace, question: str, *,
           history: list[dict] | None = None, use_cache: bool = True,
           on_token=None, on_reset=None) -> dict:
    settings = deps.settings
    started = time.perf_counter()
    marks: dict[str, float] = {}

    def stage(since: float) -> float:
        return round((time.perf_counter() - since) * 1000, 1)

    def done(fields: dict) -> dict:
        marks["total"] = stage(started)
        if "timings_ms" not in fields:
            fields["timings_ms"] = dict(marks)
        # Report the model that actually answered, not merely the configured default.
        fields.setdefault("model", deps.provider.model)
        return _record(question, settings, **fields)

    mark = time.perf_counter()
    routed = router.route(question, history)
    marks["route"] = stage(mark)

    if routed["route"] == "greeting":
        return done({"answer": GREETING_REPLY, "status": "greeting", "route": routed,
                     "gate": {"decision": "greeting", "reason": "no retrieval for a greeting"}})

    # Follow-up rewriting.
    search_question, condensed = question, False
    marks["condense"] = 0.0
    if routed["condense"]:
        mark = time.perf_counter()
        search_question, condensed = condense.condense(
            question, history,
            ask=lambda messages: deps.provider.chat(messages).text,
        )
        marks["condense"] = stage(mark)

    # Cache.
    index_version = deps.store.index_version(workspace)
    versions = {
        "index_version": index_version,
        "model_version": model_version(deps.provider, settings),
        "prompt_version": prompt.PROMPT_VERSION
        + ("+rerank" if settings.rerank_enabled else ""),
    }
    key = cache_key(question=question, search_question=search_question,
                    document_ids=list(workspace.document_filters or []),
                    **versions)
    if use_cache and settings.cache_enabled:
        mark = time.perf_counter()
        hit = deps.cache.get(workspace, key)
        marks["cache_lookup"] = stage(mark)
        if hit is not None:
            return done({**hit, "cached": True, "route": routed,
                         "search_question": search_question, "condensed": condensed})
    else:
        marks["cache_lookup"] = 0.0

    # Retrieval.
    mark = time.perf_counter()
    wanted = int(routed.get("k") or settings.retrieval_top_k)
    depth = max(wanted, settings.rerank_depth) if settings.rerank_enabled else max(
        wanted, settings.retrieval_candidates)
    retrieved = deps.retriever.search(
        workspace, search_question,
        top_k=depth,
        candidates=settings.retrieval_candidates,
        bm25_weight=settings.hybrid_bm25_weight,
        dense_weight=settings.hybrid_dense_weight,
    )
    hits = retrieved.hits
    if deps.reranker is not None:
        hits = deps.reranker.apply(hits, search_question, wanted)
    else:
        hits = hits[:wanted]
    hits = _trim_context(hits, settings.max_context_chars)
    marks["retrieval"] = stage(mark)
    marks.update({f"retrieval_{name}": value
                  for name, value in retrieved.timings_ms.items()})

    # Gate. The floor is a BM25 score, so it only applies when the lexical list produced
    # something. A dense-only hit must be judged by the model, not by a lexical zero.
    mark = time.perf_counter()
    lexical_scores = [{"score": hit.get("bm25_score", 0.0)} for hit in hits
                      if hit.get("bm25_score", 0.0) > 0]
    if lexical_scores:
        checked = gate.pre_ask(lexical_scores, floor=settings.gate_floor)
    else:
        checked = {"refused": False, "decision": "answer", "floor": settings.gate_floor,
                   "top": 0.0,
                   "reason": "no lexical hit; dense evidence is left to the model"}
    marks["gate"] = stage(mark)

    if checked["refused"]:
        record = done({"answer": prompt.NOT_FOUND_TEXT, "status": "not_found",
                       "gate": checked, "route": routed, "passages": _passages(hits),
                       "search_question": search_question, "condensed": condensed})
        if use_cache and settings.cache_enabled:
            deps.cache.put(workspace, key, _cacheable(record))
        return record

    # Prompt and model.
    mark = time.perf_counter()
    messages = [
        {"role": "system", "content": prompt.build_system(
            hits, mode=routed["prompt_mode"], list_style=bool(routed.get("list")))},
        {"role": "user", "content": search_question},
    ]
    marks["prompt_build"] = stage(mark)

    mark = time.perf_counter()
    try:
        result = (deps.provider.stream(messages, on_token)
                  if on_token is not None else deps.provider.chat(messages))
    except ProviderError:
        raise
    marks["model_wait"] = stage(mark)

    read_page = _page_reader(deps.store, workspace)
    mark = time.perf_counter()
    verdict = verify.verify_answer(
        result.text, hits, check_page=read_page,
        list_style=bool(routed.get("list")),
        asked_numbers=verify.stated_numbers(question),
    )
    marks["verify"] = stage(mark)
    attempts = 1
    retry_dropped = False

    if not verdict["ok"] and not verdict["said_not_found"] and verdict["problems"]:
        retry_messages, retry_dropped = _retry_messages(
            messages, result.text, verdict["problems"], result.usage, settings)
        mark = time.perf_counter()
        if on_reset is not None:
            on_reset()
        try:
            retry = (deps.provider.stream(retry_messages, on_token)
                     if on_token is not None else deps.provider.chat(retry_messages))
        except ProviderError:
            raise
        marks["model_wait"] = round(marks["model_wait"] + stage(mark), 1)
        result = retry
        mark = time.perf_counter()
        verdict = verify.verify_answer(
            result.text, hits, check_page=read_page,
            list_style=bool(routed.get("list")),
            asked_numbers=verify.stated_numbers(question),
        )
        marks["verify"] = round(marks["verify"] + stage(mark), 1)
        attempts = 2

    decision = gate.resolve(verdict)
    status = {"not_found": "not_found", "answer": "verified"}.get(decision["decision"],
                                                                 "unverified")

    record = done({
        "answer": result.text,
        "status": status,
        "gate": {**checked, **decision},
        "citations": _citations(verdict, hits, deps.store, workspace),
        "problems": verdict["problems"],
        "attempts": attempts,
        "retry_dropped_answer": retry_dropped,
        "route": routed,
        "search_question": search_question,
        "condensed": condensed,
        "passages": _passages(hits),
        "usage": result.usage,
    })
    if use_cache and settings.cache_enabled and status != "unverified":
        deps.cache.put(workspace, key, _cacheable(record))
    return record


def _trim_context(hits: list[dict], max_chars: int) -> list[dict]:
    kept, total = [], 0
    for hit in hits:
        size = len(hit.get("context") or "")
        if kept and total + size > max_chars:
            break
        kept.append(hit)
        total += size
    return kept


def _passages(hits: list[dict]) -> list[dict]:
    return [{
        "n": number,
        "document_id": hit.get("document_id"),
        "doc": hit.get("document_name") or hit.get("doc"),
        "page": hit.get("page"),
        "page_end": hit.get("page_end"),
        "label": hit.get("label"),
        "score": hit.get("score"),
        "bm25_score": hit.get("bm25_score"),
        "dense_score": hit.get("dense_score"),
        "snippet": hit.get("snippet"),
        "ocr": bool(hit.get("ocr")),
    } for number, hit in enumerate(hits, start=1)]


def _citations(verdict: dict, hits: list[dict], store: WorkspaceStore,
               workspace: Workspace) -> list[dict]:
    names = store.document_names(workspace)
    by_name = {name: document_id for document_id, name in names.items()}
    citations = []
    for citation in verdict.get("citations") or []:
        document_name = citation.get("file") or ""
        citations.append({
            "n": citation.get("n"),
            "document_id": by_name.get(document_name)
            or (hits[citation["n"] - 1].get("document_id")
                if 1 <= citation.get("n", 0) <= len(hits) else None),
            "document_name": document_name,
            "page": citation.get("page"),
            "quote": citation.get("quote"),
            "verified": bool(citation.get("verified")),
        })
    return citations


def _cacheable(record: dict) -> dict:
    fields = ("answer", "status", "gate", "citations", "problems", "attempts",
              "passages", "model", "prompt_version", "usage")
    return {key: record.get(key) for key in fields}


def _retry_messages(messages: list[dict], text: str, problems: list[str],
                    usage: dict, settings: Settings) -> tuple[list[dict], bool]:
    used = (usage.get("prompt_tokens") or 0) + (usage.get("completion_tokens") or 0)
    if used and used > settings.llm_num_ctx * RETRY_HEADROOM:
        return messages + [{"role": "user",
                            "content": prompt.retry_message(problems, previous_kept=False)}], True
    return messages + [
        {"role": "assistant", "content": text},
        {"role": "user", "content": prompt.retry_message(problems)},
    ], False
