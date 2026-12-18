"""Private API routes. Every data endpoint requires the service token."""

from __future__ import annotations

import json
import queue
import threading

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse

from app.api.deps import ServiceContainer, get_container, require_service_token
from app.api.schemas import (
    ChatRequest,
    ChatResponse,
    DeleteRequest,
    ProcessRequest,
    ProcessResponse,
)
from app.generation.provider import ProviderError
from app.generation.service import answer as answer_question
from app.ingestion.pipeline import IngestionError, delete_document, document_status
from app.workspaces.store import WorkspaceError

router = APIRouter(prefix="/internal", tags=["internal"])


@router.get("/health", dependencies=[Depends(require_service_token)])
def health(container: ServiceContainer = Depends(get_container)) -> dict:
    return {
        "ok": True,
        "service": "ragar-rag-engine",
        "environment": container.settings.environment,
        "llm_provider": container.settings.llm_provider,
        "llm_model": container.settings.llm_model,
        "embedding_provider": container.settings.embedding_provider,
        "embedding_model": container.settings.embedding_model,
        "qdrant_mode": container.settings.qdrant_mode,
        "prompt_version": __import__("app.generation.prompt", fromlist=["PROMPT_VERSION"]).PROMPT_VERSION,
    }


@router.get("/ready", dependencies=[Depends(require_service_token)])
def ready(container: ServiceContainer = Depends(get_container)) -> dict:
    """Readiness: storage writable, vector store reachable, embedding model loadable.

    The LLM is reported but not treated as fatal for readiness: the API can still serve
    document status and ingestion while a model is being pulled, and the chat endpoint
    returns a typed 503 in that case.
    """
    checks: dict[str, dict] = {}
    try:
        container.settings.workspaces_dir.mkdir(parents=True, exist_ok=True)
        checks["storage"] = {"ok": True, "root": str(container.settings.workspaces_dir)}
    except OSError as exc:
        checks["storage"] = {"ok": False, "error": exc.__class__.__name__}

    try:
        checks["vector_store"] = container.vectors.health()
    except Exception as exc:  # noqa: BLE001
        checks["vector_store"] = {"ok": False, "error": exc.__class__.__name__}

    try:
        embedder = container.embedder
        checks["embeddings"] = {"ok": True, "provider": embedder.name,
                                "model": embedder.model, "dim": embedder.dim}
    except Exception as exc:  # noqa: BLE001
        checks["embeddings"] = {"ok": False, "error": f"{exc.__class__.__name__}: {exc}"}

    checks["llm"] = {"ok": True, "provider": container.provider.name,
                     "model": container.provider.model}
    ok = all(check.get("ok") for check in checks.values())
    return {"ok": ok, "checks": checks}


@router.post("/documents/process", response_model=ProcessResponse,
             dependencies=[Depends(require_service_token)])
def process_document(payload: ProcessRequest,
                     container: ServiceContainer = Depends(get_container)) -> dict:
    try:
        return container.ingestion.process(
            user_id=payload.user_id,
            document_id=payload.document_id,
            document_name=payload.document_name,
            pdf_path=payload.pdf_path,
            expected_sha256=payload.sha256,
        )
    except (IngestionError, WorkspaceError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=str(exc)) from exc


@router.post("/documents/delete", dependencies=[Depends(require_service_token)])
def remove_document(payload: DeleteRequest,
                    container: ServiceContainer = Depends(get_container)) -> dict:
    try:
        return delete_document(container.settings, container.store, container.vectors,
                               user_id=payload.user_id, document_id=payload.document_id)
    except WorkspaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/documents/status", dependencies=[Depends(require_service_token)])
def get_status(user_id: str = Query(min_length=1, max_length=64),
               document_id: str = Query(min_length=1, max_length=64),
               container: ServiceContainer = Depends(get_container)) -> dict:
    try:
        record = document_status(container.store, user_id=user_id, document_id=document_id)
    except WorkspaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if record is None:
        raise HTTPException(status_code=404, detail="document is not indexed")
    return record


@router.post("/chat", response_model=ChatResponse,
             dependencies=[Depends(require_service_token)])
def chat(payload: ChatRequest, container: ServiceContainer = Depends(get_container)) -> dict:
    workspace = container.store.workspace(
        payload.user_id, payload.document_ids or None)
    try:
        return answer_question(
            container.answer_deps, workspace, payload.question,
            history=[message.model_dump() for message in payload.history],
            use_cache=payload.use_cache,
        )
    except ProviderError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                            detail=str(exc)) from exc
    except WorkspaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/chat/stream", dependencies=[Depends(require_service_token)])
def chat_stream(payload: ChatRequest,
                container: ServiceContainer = Depends(get_container)) -> StreamingResponse:
    try:
        workspace = container.store.workspace(payload.user_id,
                                              payload.document_ids or None)
    except WorkspaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    events: queue.Queue = queue.Queue()

    def on_token(text: str) -> None:
        events.put(("token", text))

    def on_reset() -> None:
        events.put(("reset", None))

    def work() -> None:
        try:
            record = answer_question(
                container.answer_deps, workspace, payload.question,
                history=[message.model_dump() for message in payload.history],
                use_cache=payload.use_cache,
                on_token=on_token,
                on_reset=on_reset,
            )
            events.put(("done", record))
        except Exception as exc:  # noqa: BLE001 - the client must see the failure
            events.put(("error", f"{exc.__class__.__name__}: {exc}"))
        finally:
            events.put(("end", None))

    worker = threading.Thread(target=work, daemon=True)
    worker.start()

    def relay():
        yield json.dumps({"event": "start", "conversation_id": None}) + "\n"
        while True:
            kind, value = events.get()
            if kind == "end":
                break
            if kind == "token":
                yield json.dumps({"event": "token", "text": value}) + "\n"
            elif kind == "reset":
                yield json.dumps({"event": "reset"}) + "\n"
            elif kind == "done":
                yield json.dumps({"event": "done", "payload": value}) + "\n"
            else:
                yield json.dumps({"event": "error", "message": value}) + "\n"

    return StreamingResponse(relay(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store",
                                      "X-Accel-Buffering": "no"})
