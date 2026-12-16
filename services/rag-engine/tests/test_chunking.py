"""Migrated chunking logic: headings, sections, page ranges, prefixes."""

from __future__ import annotations

from app.chunking import structure, text
from app.chunking.base import Block, DocMeta


def test_heading_shapes_are_recognised():
    one_line = Block(pdf_page=1, text="2. DATA AND METHODS", index=0)
    two_line = Block(pdf_page=3, text="3.5\nSpatial distribution of rain", index=1)
    decimal_cell = Block(pdf_page=9, text="21.84\n31.67", index=2)
    affiliation = Block(pdf_page=1, text="1 SAARC Centre (SMRC), Dhaka, Bangladesh", index=3)

    assert structure.parse_heading(one_line) == ("2", "DATA AND METHODS")
    assert structure.parse_heading(two_line) == ("3.5", "Spatial distribution of rain")
    assert structure.parse_heading(decimal_cell) is None
    assert structure.parse_heading(affiliation, first_page=1) is None


class FakePage:
    def __init__(self, number, blocks, text=""):
        self.pdf_page = number
        self.blocks = blocks
        self.text = text or "\n".join(blocks)


def test_sections_never_cross_a_heading_and_keep_pages():
    pages = [
        FakePage(1, ["1. INTRODUCTION", "First paragraph about rainfall."]),
        FakePage(2, ["2. METHODS", "We measured 540 mm at Tistung."]),
    ]
    sections = structure.split_sections(pages)
    assert [section.path for section in sections] == [["1. INTRODUCTION"], ["2. METHODS"]]
    assert sections[1].page_start == 2


def test_chunks_carry_page_range_and_section_prefix():
    pages = [
        FakePage(1, ["1. INTRODUCTION", "Rainfall in the valley was measured carefully."]),
        FakePage(2, ["2. RESULTS", "The 24-hour depth reached 540 mm at Tistung in 1970."]),
    ]
    meta = DocMeta(file="study.pdf", year=1970, publisher="ICIMOD", doc_type="report")
    chunks = text.chunks_for_document(pages, meta)
    assert chunks
    for chunk in chunks:
        assert chunk.page_start >= 1
        assert chunk.page_end >= chunk.page_start
        assert chunk.section_path
        expected = (f"p{chunk.page_start}" if chunk.page_start == chunk.page_end
                    else f"p{chunk.page_start}-{chunk.page_end}")
        assert expected in chunk.text
    assert any("540 mm" in chunk.text for chunk in chunks)


def test_metadata_never_invents_a_year():
    from app.chunking.meta import to_meta

    known = to_meta("1970_Das_Beliefs_W1999918290.pdf")
    unknown = to_meta("nd_unknown_report.pdf")
    assert known.year == 1970
    assert unknown.year is None
