"""PDF validation, text extraction and serialisation.

The rich parser (pymupdf4llm blocks + pdfplumber tables + RapidOCR) is reused from the
original project. A plain PyMuPDF extraction is kept as a fallback so a document with a
malformed table layer still becomes searchable instead of failing the whole job.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from app.parsing import ocr as ocr_module
from app.parsing import parser as rich_parser
from app.parsing.base import PageResult, Table

MIN_PAGE_CHARS = 40
MAX_PAGE_CHARS = 12_000


class PdfError(ValueError):
    """A file that is not an acceptable PDF for ingestion."""


@dataclass
class ParsedDocument:
    document_name: str
    sha256: str
    page_count: int
    pages: list[PageResult]
    unreadable_pages: list[int] = field(default_factory=list)
    ocr_pages: int = 0
    parser: str = "pymupdf4llm"
    fallback_reason: str = ""

    @property
    def page_texts(self) -> dict[int, str]:
        return {page.pdf_page: page.text for page in self.pages}

    def to_record(self) -> dict:
        return {
            "document_name": self.document_name,
            "sha256": self.sha256,
            "page_count": self.page_count,
            "unreadable_pages": self.unreadable_pages,
            "ocr_pages": self.ocr_pages,
            "parser": self.parser,
            "fallback_reason": self.fallback_reason,
            "pages": [page.as_dict() for page in self.pages],
        }

    @classmethod
    def from_record(cls, record: dict) -> "ParsedDocument":
        pages = [_page_from_dict(item) for item in record.get("pages") or []]
        return cls(
            document_name=record.get("document_name", ""),
            sha256=record.get("sha256", ""),
            page_count=int(record.get("page_count") or len(pages)),
            pages=pages,
            unreadable_pages=list(record.get("unreadable_pages") or []),
            ocr_pages=int(record.get("ocr_pages") or 0),
            parser=record.get("parser", "pymupdf4llm"),
            fallback_reason=record.get("fallback_reason", ""),
        )


def _page_from_dict(record: dict) -> PageResult:
    tables = [
        Table(rows=item.get("rows") or [],
              bbox=tuple(item.get("bbox") or (0.0, 0.0, 0.0, 0.0)),
              parser=item.get("parser", "unknown"),
              headers_from=item.get("headers_from", "cells"),
              notes=list(item.get("notes") or []))
        for item in record.get("tables") or []
    ]
    return PageResult(
        doc=record.get("doc", ""),
        pdf_page=int(record.get("pdf_page") or 1),
        text=record.get("text") or "",
        parser=record.get("parser", "unknown"),
        chars=int(record.get("chars") or len(record.get("text") or "")),
        ocr=bool(record.get("ocr")),
        printed_label=record.get("printed_label") or "",
        blocks=list(record.get("blocks") or []),
        block_rects=[tuple(rect) for rect in record.get("block_rects") or []],
        tables=tables,
        notes=list(record.get("notes") or []),
    )


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def validate_pdf(path: Path, max_bytes: int = 25 * 1024 * 1024) -> dict:
    """Check real PDF content, not the file extension.

    The caller has already stored the upload; this is the second gate before any parsing
    work is spent. Returns `{sha256, size, page_count}`.
    """
    if not path.exists() or not path.is_file():
        raise PdfError("file does not exist")
    size = path.stat().st_size
    if size == 0:
        raise PdfError("file is empty")
    if size > max_bytes:
        raise PdfError(f"file is larger than the {max_bytes} byte limit")
    with path.open("rb") as handle:
        header = handle.read(5)
    if header != b"%PDF-":
        raise PdfError("file does not start with a PDF header")
    try:
        with pymupdf.open(path) as document:
            page_count = document.page_count
            encrypted = document.is_encrypted and not document.authenticate("")
    except Exception as exc:  # noqa: BLE001 - any parser failure means "not a PDF"
        raise PdfError(f"PDF could not be opened: {exc.__class__.__name__}") from exc
    if page_count <= 0:
        raise PdfError("PDF contains no pages")
    if encrypted:
        raise PdfError("password-protected PDFs are not supported")
    return {"sha256": sha256_file(path), "size": size, "page_count": page_count}


def _simple_parse(path: Path, document_name: str, sha: str) -> ParsedDocument:
    """Fallback extraction: PyMuPDF text plus OCR for pages with no text layer."""
    with pymupdf.open(path) as document:
        texts = [re.sub(r"\s+", " ", page.get_text()).strip() for page in document]
        page_count = document.page_count
        blocks = [[re.sub(r"\s+", " ", block[4]).strip()
                   for block in page.get_text("blocks")
                   if len(block) > 4 and str(block[4]).strip()]
                  for page in document]
        rects = [[tuple(float(v) for v in block[:4])
                  for block in page.get_text("blocks")
                  if len(block) > 4 and str(block[4]).strip()]
                 for page in document]

    needs_ocr = any(len(text) < MIN_PAGE_CHARS for text in texts)
    ocr_text = ocr_module.ocr_pages(path) if needs_ocr else {}
    pages: list[PageResult] = []
    unreadable: list[int] = []
    ocr_count = 0
    for number, text in enumerate(texts, start=1):
        parser = "pymupdf"
        used_ocr = False
        if len(text) < MIN_PAGE_CHARS and ocr_text.get(number):
            text = ocr_text[number]
            parser = "rapidocr"
            used_ocr = True
            ocr_count += 1
        if len(text) < MIN_PAGE_CHARS:
            unreadable.append(number)
        pages.append(PageResult(
            doc=document_name,
            pdf_page=number,
            text=text[:MAX_PAGE_CHARS],
            parser=parser,
            ocr=used_ocr,
            blocks=[] if used_ocr else blocks[number - 1],
            block_rects=[] if used_ocr else rects[number - 1],
        ))
    return ParsedDocument(document_name=document_name, sha256=sha,
                          page_count=page_count, pages=pages,
                          unreadable_pages=unreadable, ocr_pages=ocr_count,
                          parser="pymupdf", fallback_reason="rich parser unavailable")


def parse_pdf(path: Path, document_name: str, sha256: str = "") -> ParsedDocument:
    """Extract every page with the richest parser available, then verify the result."""
    sha = sha256 or sha256_file(path)
    try:
        pages, summary = rich_parser.parse_document(path)
    except Exception as exc:  # noqa: BLE001 - fallback is a documented degradation
        fallback = _simple_parse(path, document_name, sha)
        fallback.fallback_reason = f"{exc.__class__.__name__}: {exc}"
        return fallback

    if not pages:
        fallback = _simple_parse(path, document_name, sha)
        fallback.fallback_reason = "rich parser returned no pages"
        return fallback

    # `parse_document` uses the file name as `doc`; the product uses the original upload
    # name. Rewrite it so citations and prompts carry the user-facing name.
    for page in pages:
        page.doc = document_name
    unreadable = [page.pdf_page for page in pages if len(page.text.strip()) < MIN_PAGE_CHARS]
    return ParsedDocument(
        document_name=document_name,
        sha256=sha,
        page_count=len(pages),
        pages=pages,
        unreadable_pages=unreadable,
        ocr_pages=sum(1 for page in pages if page.ocr),
        parser=summary.get("parser_pages") and "pymupdf4llm" or "pymupdf4llm",
    )
