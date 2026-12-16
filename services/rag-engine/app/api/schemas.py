"""Request/response contracts for the private RAG service.

These models validate every internal call. The service token proves the caller is the
Express backend; the user id is still validated against the workspace identifier rules.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20_000)


class ProcessRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    document_id: str = Field(min_length=1, max_length=64)
    document_name: str = Field(min_length=1, max_length=512)
    pdf_path: str = Field(min_length=1, max_length=4096)
    sha256: str = Field(default="", max_length=64)
    force: bool = False


class DeleteRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    document_id: str = Field(min_length=1, max_length=64)


class StatusQuery(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    document_id: str = Field(min_length=1, max_length=64)


class ChatRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=8_000)
    history: list[HistoryMessage] = Field(default_factory=list, max_length=20)
    document_ids: list[str] = Field(default_factory=list, max_length=200)
    use_cache: bool = True

    @field_validator("document_ids")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))


class ProcessResponse(BaseModel):
    user_id: str
    document_id: str
    document_name: str
    page_count: int
    chunk_count: int
    vector_count: int
    sha256: str
    ocr_pages: int
    unreadable_pages: list[int]
    seconds: float


class Citation(BaseModel):
    n: int | None = None
    document_id: str | None = None
    document_name: str | None = None
    page: int | None = None
    quote: str | None = None
    verified: bool = False


class ChatResponse(BaseModel):
    question: str
    answer: str
    status: str
    citations: list[Citation] = Field(default_factory=list)
    problems: list[str] = Field(default_factory=list)
    passages: list[dict] = Field(default_factory=list)
    gate: dict = Field(default_factory=dict)
    route: dict = Field(default_factory=dict)
    usage: dict = Field(default_factory=dict)
    timings_ms: dict = Field(default_factory=dict)
    model: str
    prompt_version: str
    attempts: int = 0
    cached: bool = False
    search_question: str = ""
    condensed: bool = False
