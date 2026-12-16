"""The quotation verifier, migrated and decoupled from the global corpus."""

from __future__ import annotations

import pytest

from app.generation.prompt import NOT_FOUND_TEXT
from app.verification import verify

PAGE = ("The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970. "
        "Of the 139 households surveyed, 71 were growers.")
PASSAGES = [{"doc": "study.pdf", "page": 2}]


def reader(name: str, page: int) -> str:
    return PAGE if (name, page) == ("study.pdf", 2) else ""


def answer(quote: str, *, number: int = 1, page: int = 2, doc: str = "study.pdf") -> str:
    return (f"The 24-hour rainfall depth was 540 mm [{number}].\n\n"
            f'[{number}] {doc}, p. {page}: "{quote}"')


def test_exact_quote_passes_and_is_marked_verified():
    result = verify.verify_answer(
        answer("The 24-hour rainfall depth of 540 mm at Tistung"), PASSAGES,
        check_page=reader)
    assert result["ok"] is True
    assert result["verified_quotes"] == 1
    assert result["citations"][0]["verified"] is True


def test_fabricated_quote_is_rejected():
    result = verify.verify_answer(
        answer("Rainfall reached 999 mm at Tistung in July"), PASSAGES, check_page=reader)
    assert result["ok"] is False
    assert any("not on" in problem for problem in result["problems"])
    assert result["citations"][0]["verified"] is False


def test_wrong_page_is_rejected():
    result = verify.verify_answer(
        answer("The 24-hour rainfall depth of 540 mm at Tistung", page=7),
        PASSAGES, check_page=reader)
    assert result["ok"] is False
    assert any("cites page 7" in problem for problem in result["problems"])


def test_number_must_appear_on_the_cited_page():
    text = ('The 24-hour rainfall depth was 900 mm [1].\n\n'
            '[1] study.pdf, p. 2: "The 24-hour rainfall depth of 540 mm at Tistung"')
    result = verify.verify_answer(text, PASSAGES, check_page=reader)
    assert result["ok"] is False
    assert any("states 900" in problem for problem in result["problems"])


def test_exact_refusal_line_is_accepted():
    result = verify.verify_answer(NOT_FOUND_TEXT, PASSAGES, check_page=reader)
    assert result["said_not_found"] is True
    assert result["ok"] is True


def test_paraphrased_refusal_is_not_accepted():
    result = verify.verify_answer("The documents do not mention this.", PASSAGES,
                                  check_page=reader)
    assert result["said_not_found"] is False
    assert result["ok"] is False


def test_verifier_refuses_to_fall_back_to_a_global_corpus():
    with pytest.raises(RuntimeError, match="check_page"):
        verify.verify_answer(answer("The 24-hour rainfall depth of 540 mm at Tistung"),
                             PASSAGES)


def test_ellipsis_join_is_rejected():
    text = ('Rainfall was measured [1].\n\n'
            '[1] study.pdf, p. 2: "The 24-hour rainfall ... 71 were growers"')
    result = verify.verify_answer(text, PASSAGES, check_page=reader)
    assert result["ok"] is False
    assert any("..." in problem for problem in result["problems"])
