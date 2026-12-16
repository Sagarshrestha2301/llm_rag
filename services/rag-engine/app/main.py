"""FastAPI application for the private RAG engine.

The service is never exposed publicly: Express is the only client and every data endpoint
requires the shared service token. Run with:

    uvicorn app.main:app --host 0.0.0.0 --port 8001
"""

from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.routes import router
from app.config.settings import get_settings

settings = get_settings()
logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO),
                    format="%(asctime)s %(levelname)s %(name)s %(message)s")

app = FastAPI(
    title="DocuMind RAG Engine",
    version="1.0.0",
    description="Private, tenant-aware retrieval and grounded generation service.",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.include_router(router)


@app.middleware("http")
async def request_id(request: Request, call_next):
    """Attach a request id and never echo a token back."""
    import uuid
    request_id_value = request.headers.get("x-request-id") or uuid.uuid4().hex[:16]
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id_value
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(status_code=422, content={
        "error": "invalid_request",
        "details": exc.errors()[:10],
    })
