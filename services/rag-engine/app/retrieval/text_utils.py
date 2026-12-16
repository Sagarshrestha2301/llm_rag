"""Tokenisation, passage shaping and quotation helpers reused from the original engine.

These functions were spread through `corpus.py`. They are pure and path-free, so they
moved without behaviour changes.
"""

from __future__ import annotations

import re

HEAD_CHARS = 700
WINDOW_CHARS = 1200


def tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def label_for(filename: str) -> str:
    """'1970_Das_Beliefs_...pdf' -> 'Das 1970'."""
    match = re.match(r"^(\d{4}|0)_([A-Za-z]+)", filename or "")
    if match:
        year, author = match.group(1), match.group(2)
        return author if year in ("0", "") else f"{author} {year}"
    stem = re.sub(r"\.pdf$", "", filename or "", flags=re.IGNORECASE)
    return stem[:32] or "Document"


def best_window(text: str, terms: list[str], width: int = WINDOW_CHARS) -> tuple[int, str]:
    """The window of `width` characters containing the most distinct query terms."""
    low = (text or "").lower()
    positions = sorted({at for term in terms if (at := low.find(term)) >= 0})
    if not positions:
        return 0, (text or "")[:width]
    best_start, best_count = 0, -1
    for at in positions:
        start = max(0, at - 200)
        window = low[start:start + width]
        count = sum(1 for term in terms if term in window)
        if count > best_count:
            best_start, best_count = start, count
    return best_start, (text or "")[best_start:best_start + width]


def context_for(text: str, terms: list[str]) -> str:
    """Page opening plus the passage most likely to answer the question."""
    text = text or ""
    start, window = best_window(text, terms)
    if start <= HEAD_CHARS:
        return text[: max(HEAD_CHARS, start + WINDOW_CHARS)]
    return text[:HEAD_CHARS] + "\n…\n" + window


def snippet(text: str, query: list[str], width: int = 220) -> str:
    """A readable window around the first query term that appears."""
    low = (text or "").lower()
    at = -1
    for term in query:
        found = low.find(term)
        if found >= 0 and (at < 0 or found < at):
            at = found
    if at < 0:
        return (text or "")[:width] + ("…" if len(text or "") > width else "")
    start = max(0, at - width // 3)
    piece = text[start:start + width].strip()
    return ("…" if start else "") + piece + ("…" if start + width < len(text) else "")


def quote_case_variant(text: str) -> str | None:
    """The text with its first character's case flipped (the only case tolerance allowed)."""
    if not text:
        return None
    first = text[0]
    if not (first.isascii() and first.isalpha()):
        return None
    return first.swapcase() + text[1:]
