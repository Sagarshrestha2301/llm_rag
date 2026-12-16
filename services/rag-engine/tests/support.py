"""Test helpers shared by the engine tests (not part of the runtime package)."""

from __future__ import annotations

from pathlib import Path

import pymupdf

from app.generation.provider import ChatResult


def make_pdf(path: Path, pages: list[str]) -> Path:
    """A real PDF, built by PyMuPDF, so parsing is exercised rather than mocked."""
    path.parent.mkdir(parents=True, exist_ok=True)
    document = pymupdf.open()
    for text in pages:
        page = document.new_page()
        page.insert_textbox(pymupdf.Rect(60, 60, 540, 760), text, fontsize=12)
    document.save(str(path))
    document.close()
    return path


class FakeProvider:
    """Scripted LLM. Answers are supplied by the test, never generated."""

    name = "fake"
    model = "fake-model"
    dim = 256

    def __init__(self, answers: list[str] | None = None):
        self.answers = list(answers or [])
        self.calls: list[list[dict]] = []

    def _next(self) -> str:
        if not self.answers:
            return "Not found in the indexed documents."
        return self.answers.pop(0)

    def chat(self, messages, *, temperature=None) -> ChatResult:
        self.calls.append(messages)
        return ChatResult(text=self._next(), model=self.model,
                          usage={"prompt_tokens": 10, "completion_tokens": 5})

    def stream(self, messages, on_token, *, temperature=None) -> ChatResult:
        self.calls.append(messages)
        text = self._next()
        for piece in text.split(" "):
            on_token(piece + " ")
        return ChatResult(text=text, model=self.model,
                          usage={"prompt_tokens": 10, "completion_tokens": 5})
