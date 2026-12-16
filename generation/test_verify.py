"""Prove the quote verifier: it passes a real quotation and refuses everything else.

The last group runs against a real corpus PDF, because a checker that only passes its
own fixtures has not met the thing it will actually read.

Usage:
    .venv\\Scripts\\python.exe generation\\test_verify.py
"""

from __future__ import annotations

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import pymupdf                                  # noqa: E402

from corpus import CORPUS as CORPUS_ROOT          # noqa: E402
from generation import prompt, verify           # noqa: E402

FAILURES: list[str] = []
TOTAL = 0

PAGE = ("Table 2: Flood damage in the East-Rapti basin. The 24-hour rainfall depth of "
        "540 mm at Tistung was recorded in July 1970, and 139 households were surveyed "
        "in the lower catchment. Of these, 71 were growers.")
OTHER = "Annual report of the department, 1988. Nothing about rainfall appears here."
THIRD = "Flood damage reached 12,000 rupees in 1993 across the district."
THIRD_PASSAGE = [{"doc": "1972_Third_Paper_W3.pdf", "page": 4, "label": "Third 1972"}]
QUOTE = "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970"

PASSAGES = [
    {"doc": "1970_Test_Paper_W1.pdf", "page": 2, "label": "Test 1970"},
    {"doc": "1971_Other_Paper_W2.pdf", "page": 7, "label": "Other 1971"},
]


def fake_page(doc: str, page: int) -> str:
    """Stand-in for a corpus: two pages, both known here."""
    if doc == "1970_Test_Paper_W1.pdf" and page == 2:
        return PAGE
    if doc == "1971_Other_Paper_W2.pdf" and page == 7:
        return OTHER
    if doc == "1972_Third_Paper_W3.pdf" and page == 4:
        return THIRD
    return ""


def answer_with(quote: str = QUOTE, *, n: int = 1, page: int = 2,
                doc: str = "1970_Test_Paper_W1.pdf", quoted: bool = True) -> str:
    text = f'"{quote}"' if quoted else quote
    return f"540 mm fell in 24 hours at Tistung [{n}].\n\n[{n}] {doc}, p. {page}: {text}"


def run(answer: str, passages: list[dict] | None = None) -> dict:
    return verify.verify_answer(answer, passages or PASSAGES, check_page=fake_page)


def expect_ok(name: str, answer: str, passages: list[dict] | None = None) -> None:
    result = run(answer, passages)
    if not result["ok"]:
        raise AssertionError(f"expected a pass, got {result['problems']}")


def expect_fail(name: str, answer: str, needle: str = "",
                passages: list[dict] | None = None) -> None:
    result = run(answer, passages)
    if result["ok"]:
        raise AssertionError("expected a refusal, got a pass")
    if needle and not any(needle in problem for problem in result["problems"]):
        raise AssertionError(f"no problem mentions {needle!r}: {result['problems']}")


# ---------------------------------------------------------------- list shape (Step 17)
LIST_OK = (f"- 540 mm [1]\n- 139 households [1]\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "
           f'"{QUOTE}"')


def run_list(answer: str) -> dict:
    return verify.verify_answer(answer, PASSAGES, check_page=fake_page, list_style=True)


def prose_is_not_a_list_answer() -> None:
    """Measured twice (D-092, D-093): the model writes prose whatever the prompt asks."""
    result = run_list(answer_with())
    assert not result["ok"], result
    assert any('must be written as "- " lines' in p for p in result["problems"]), \
        result["problems"]


def a_dash_list_passes_its_shape_check() -> None:
    result = run_list(LIST_OK)
    assert result["ok"], result["problems"]
    assert "540 mm" in LIST_OK and "[1]" in LIST_OK


def one_closing_sentence_is_allowed() -> None:
    """`LIST_RULES` permits one sentence after the list, for a unit or a range."""
    allowed = run_list(LIST_OK.replace("\n\n", "\nThe survey covered the lower catchment.\n\n", 1))
    assert allowed["ok"], allowed["problems"]
    two = run_list(LIST_OK.replace("\n\n", "\nOne sentence.\nAnd a second one.\n\n", 1))
    assert not two["ok"], "two closing sentences are outside the rule"
    assert any("at most one sentence may follow" in p for p in two["problems"]), two["problems"]


def a_sentence_before_the_list_fails() -> None:
    result = run_list("The page reports the following.\n" + LIST_OK)
    assert not result["ok"], result
    assert any("before the list" in p for p in result["problems"]), result["problems"]


def a_refusal_is_never_a_shape_failure() -> None:
    result = run_list(prompt.NOT_FOUND_TEXT)
    assert result["ok"], result["problems"]
    assert result["said_not_found"] is True


def a_non_list_question_is_not_shape_checked() -> None:
    """The default must be byte-for-byte today's behaviour: prose passes when not a list."""
    assert verify.verify_answer(answer_with(), PASSAGES, check_page=fake_page)["ok"]
    assert not run_list(answer_with())["ok"]


# --------------------------------------------------- heading citation line (Step 22)
# The prompt prints `PASSAGE [2] - Das 1970, page 2, file <name>`; the step-21 run shows the
# model copying that heading into its citation line. The file name is read only from the
# `file ` keyword, and the usual file, page and quote checks still apply.
HEADING_ANSWER = (
    "139 households in the Terai believe in taboos [1].\n\n"
    "[1] Das 1970, page 2, file 1970_Test_Paper_W1.pdf, p. 2: "
    '"The 24-hour rainfall depth of 540 mm at Tistung"'
)


def heading_line_verifies() -> None:
    result = run(HEADING_ANSWER)
    assert result["ok"], result["problems"]
    assert [(c["n"], c["file"], c["page"]) for c in result["citations"]] == [
        (1, "1970_Test_Paper_W1.pdf", 2)]
    assert verify.inline_numbers(HEADING_ANSWER) == [1]


def heading_line_on_the_wrong_page_fails() -> None:
    answer = HEADING_ANSWER.replace("p. 2:", "p. 9:")
    expect_fail("bad", answer, "cites page 9")


def heading_line_without_the_file_keyword_does_not_parse() -> None:
    """A label before `p. N` names no file, so the line is not a citation."""
    answer = ('139 households [1].\n\n'
              '[1] Das 1970, page 2, p. 2: "139 households were surveyed"')
    expect_fail("bad", answer, "no citation line found")


def heading_line_naming_another_file_fails() -> None:
    answer = HEADING_ANSWER.replace("file 1970_Test_Paper_W1.pdf",
                                    "file 1972_Third_Paper_W3.pdf")
    expect_fail("bad", answer, "but passage [1] is 1970_Test_Paper_W1.pdf")


def heading_line_year_is_not_a_prose_number() -> None:
    """The file name carries 1970; a stripped citation line must not state it."""
    citations = verify.parse_citations(HEADING_ANSWER)
    assert not verify.prose_number_problems(HEADING_ANSWER, citations, fake_page)


LABEL_ANSWER = (
    "Flood damage reached 12,000 rupees [1]. This is stated in Third 1972 [1].\n\n"
    '[1] 1972_Third_Paper_W3.pdf, p. 4: "Flood damage reached 12,000 rupees in 1993"'
)


def label_year_of_the_cited_document_passes() -> None:
    """Step 27, q042's shape: `Third 1972` cites the 1972 document, whose page has no 1972."""
    result = verify.verify_answer(LABEL_ANSWER, THIRD_PASSAGE, check_page=fake_page)
    assert result["ok"], result["problems"]


def label_year_of_another_document_still_fails() -> None:
    """`1972` is not in the cited file's name here, so the number needs its page."""
    answer = ("540 mm fell in 24 hours at Tistung [1]. This is stated in Third 1972 [1].\n\n"
              '[1] 1970_Test_Paper_W1.pdf, p. 2: "The 24-hour rainfall depth of 540 mm at '
              'Tistung"')
    expect_fail("bad", answer, "states 1972")


def a_wrong_year_on_the_label_document_still_fails() -> None:
    answer = LABEL_ANSWER.replace("Third 1972", "Third 1975")
    expect_fail("bad", answer, "states 1975")


def file_name_hash_digits_never_become_labels() -> None:
    """The real q042 name: only `1970` is a label, the `W1999918290` tail is not."""
    name = "1970_Das_Beliefs_superstitions_and_taboos_associated_with_bamboos_in_W1999918290.pdf"
    assert verify.stated_numbers(name) == ["1970"]


def strict_form_still_parses_the_same() -> None:
    parsed = verify.parse_citations('[1] 1970_Test_Paper_W1.pdf, p. 2: "x"')[0]
    assert (parsed["file"], parsed["page"], parsed["quote"]) == (
        "1970_Test_Paper_W1.pdf", 2, "x")


def check(name: str, fn) -> None:
    global TOTAL
    TOTAL += 1
    try:
        fn()
        print(f"  PASS  {name}")
    except AssertionError as exc:
        FAILURES.append(name)
        print(f"  FAIL  {name}: {exc}")


# --------------------------------------------------------------------- the cases
def good_quote_passes() -> None:
    expect_ok("good", answer_with())


def unquoted_quote_passes() -> None:
    expect_ok("good", answer_with(quoted=False))


def dashed_citations_parse() -> None:
    """Every dash a model types before the quotation must still parse."""
    for dash in (":", "-", "–", "—"):
        expect_ok(dash, f'540 mm [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2 {dash} "{QUOTE}"')


def invented_quote_fails() -> None:
    expect_fail("bad", answer_with("the rainfall depth of 999 mm at Tistung in July 1970"),
                "not on")


def real_quote_from_another_page_fails() -> None:
    """The words are genuinely in the corpus, just not on the page that was cited."""
    expect_fail("bad", answer_with("Nothing about rainfall appears here"), "not on")


def quote_from_other_passage_fails() -> None:
    expect_fail("bad", answer_with(n=2, page=7, doc="1971_Other_Paper_W2.pdf"), "not on")


def case_change_fails() -> None:
    expect_fail("bad", answer_with(QUOTE.lower()), "not on")


def first_letter_case_flip_passes() -> None:
    """q052: the page prints "Bamboo clumps …" and the model quoted "bamboo clumps …"."""
    flipped = QUOTE[0].swapcase() + QUOTE[1:]
    assert flipped != QUOTE
    expect_ok("q052 first letter", answer_with(flipped))


def a_second_case_change_still_fails() -> None:
    """One character is the whole tolerance: flipping a second one is a paraphrase."""
    twice = QUOTE[0].swapcase() + QUOTE[1:].replace("Tistung", "tistung")
    expect_fail("bad", answer_with(twice), "not on")


def a_case_change_inside_the_quote_fails() -> None:
    expect_fail("bad", answer_with(QUOTE.replace("Tistung", "tistung")), "not on")


def joined_quote_fails() -> None:
    expect_fail("bad", answer_with("The 24-hour rainfall depth of 540 mm ... 139 households"),
                "...")


def wrong_file_fails() -> None:
    expect_fail("bad", answer_with(doc="1971_Other_Paper_W2.pdf"), "cites")


def wrong_page_number_fails() -> None:
    expect_fail("bad", answer_with(page=3), "page")


def missing_number_fails() -> None:
    expect_fail("bad", answer_with(n=7), "does not exist")


def no_citation_line_fails() -> None:
    expect_fail("bad", "540 mm fell at Tistung in 1970.", "no citation line")


def empty_answer_fails() -> None:
    expect_fail("bad", "   ", "empty")


def refusal_passes() -> None:
    result = run(prompt.NOT_FOUND_TEXT)
    assert result["ok"] and result["said_not_found"], result


def refusal_line_with_prose_passes() -> None:
    """Step 15: the exact line plus prose is a refusal when nothing is cited."""
    result = run(prompt.NOT_FOUND_TEXT + "\nThe documents do not cover this.")
    assert result["ok"] and result["said_not_found"], result
    assert result["refusal_form"] == "exact_line_with_prose", result


def a_refusal_that_then_cites_is_still_a_problem() -> None:
    """The line followed by a citation is an answer attempt, so it is not normalised."""
    result = run(prompt.NOT_FOUND_TEXT +
                 '\n[1] 1970_Test_Paper_W1.pdf, p. 2: "Hydrological data"')
    assert result["said_not_found"] and not result["ok"], result


def prose_refusal_is_not_a_refusal() -> None:
    """q020's shape. Measured 2026-11-20: accepting it fixed 3 and lost 2 (D-060)."""
    answer = ("The provided passages do not state the total population living in the "
              "Bagmati catchment. They mention that data collection started in the "
              'sixties [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "Hydrological data"')
    result = run(answer)
    assert not result["said_not_found"], result


def refusal_on_the_second_line_is_a_refusal() -> None:
    """q021's shape: prose, then the exact line, nothing cited (Step 15)."""
    answer = ("The provided passages do not state the total economic loss caused by the "
              "July 1993 floods.\n" + prompt.NOT_FOUND_TEXT)
    result = run(answer)
    assert result["said_not_found"] and result["ok"], result
    assert result["refusal_form"] == "exact_line_with_prose", result


def a_disclaimer_that_cites_is_not_a_refusal() -> None:
    """q026's shape: the disclaimer points at a page, so the model did answer."""
    answer = ("The provided passages do not contain Table 2 [1].\n" + prompt.NOT_FOUND_TEXT)
    result = run(answer)
    assert not result["said_not_found"], result


def a_quoted_refusal_line_is_not_a_refusal() -> None:
    """The line inside a quotation is page text the model is reporting, not a refusal."""
    answer = ('The report says "Not found in the indexed documents." [1]\n\n'
              '[1] 1970_Test_Paper_W1.pdf, p. 2: "Hydrological data"')
    result = run(answer)
    assert not result["said_not_found"], result


def an_answer_then_the_exact_line_is_not_a_refusal() -> None:
    """q028's shape: the first sentence asserts a fact, so the trailing line proves nothing."""
    answer = ("The provided text states that there were no households in the Terai [1].\n"
              + prompt.NOT_FOUND_TEXT)
    result = run(answer)
    assert not result["said_not_found"], result


def one_list_item_then_the_line_is_a_refusal() -> None:
    """Step 29, D-095 case L5: the retry wrote one item, then the exact line."""
    answer = "- 14 districts [1]\n" + prompt.NOT_FOUND_TEXT
    result = run(answer)
    assert result["said_not_found"] and result["ok"], result
    assert result["refusal_form"] == "list_then_line", result


def two_list_items_then_the_line_is_not_a_refusal() -> None:
    """Two items are a list answer, so the trailing line does not make it a refusal."""
    answer = "- 14 districts [1]\n- 22 districts [1]\n" + prompt.NOT_FOUND_TEXT
    result = run(answer)
    assert not result["said_not_found"], result


def a_marker_outside_the_one_item_is_not_a_refusal() -> None:
    """The marker must sit in the single item; a citing sentence is still an answer."""
    answer = ("The survey covered 14 districts [1].\n- 14 districts\n"
              + prompt.NOT_FOUND_TEXT)
    result = run(answer)
    assert not result["said_not_found"], result


def the_refusal_line_must_be_last_for_the_list_form() -> None:
    """A list item after the line is not the L5 shape: it is a strict refusal plus text."""
    answer = prompt.NOT_FOUND_TEXT + "\n- 14 districts [1]"
    result = run(answer)
    assert result["refusal_form"] is None and not result["ok"], result
    assert any("more text follows" in problem for problem in result["problems"]), result


def a_list_that_drops_the_question_s_number_fails() -> None:
    """Step 30, q050: five crops listed, the `11-15 m` of the question only in the quote."""
    answer = ('- Ginger [1]\n- Turmeric [1]\n\n'
              '[1] 1970_Test_Paper_W1.pdf, p. 3: "' + QUOTE + ' 11-15 m from the row."')
    result = verify.verify_answer(answer, [{"doc": "1970_Test_Paper_W1.pdf", "page": 3}],
                                  check_page=lambda name, page: QUOTE + " 11-15 m from the row.",
                                  list_style=True, asked_numbers=["11", "15"])
    assert not result["ok"], result
    assert any("the question asks about 11, 15" in problem for problem in result["problems"]), result


def a_list_that_states_the_number_passes() -> None:
    """The one closing sentence is enough, and a number in an item counts too."""
    page = QUOTE + " 11-15 m from the row."
    answer = ('- Ginger [1]\n- Turmeric [1]\nAll up to 11-15 m from the row.\n\n'
              '[1] 1970_Test_Paper_W1.pdf, p. 3: "' + page + '"')
    result = verify.verify_answer(answer, [{"doc": "1970_Test_Paper_W1.pdf", "page": 3}],
                                  check_page=lambda name, page_text: page,
                                  list_style=True, asked_numbers=["11", "15"])
    assert result["ok"], result


def a_question_without_numbers_asks_for_none() -> None:
    """q036 states 1964 and 1981 and its body lists them, so the rule is silent."""
    page = "Floods of 1964, 1981 and 1984 are listed."
    answer = ('- 1964 [1]\n- 1981 [1]\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "' + page + '"')
    result = verify.verify_answer(answer, [{"doc": "1970_Test_Paper_W1.pdf", "page": 2}],
                                  check_page=lambda name, page_text: page,
                                  list_style=True, asked_numbers=["1964", "1981"])
    assert result["ok"], result


def number_not_on_cited_page_fails() -> None:
    """A genuine quotation does not excuse a number the page never states."""
    expect_fail("bad", 'The depth is 54 mm [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "' + QUOTE + '"',
                "states 54")


def number_on_cited_page_passes() -> None:
    expect_ok("good", 'It rained 540 mm in 24 hours [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "' + QUOTE + '"')


def thousands_separators_are_the_same_number() -> None:
    """'12000' in the prose is the page's '12,000'."""
    expect_ok("good", 'Damage reached 12000 rupees in 1993 [1].\n\n[1] 1972_Third_Paper_W3.pdf, p. 4: '
              '"Flood damage reached 12,000 rupees in 1993"', THIRD_PASSAGE)


def digits_glued_to_letters_are_not_numbers() -> None:
    """P0, m3 and h-1 are names, not quantities to look up on a page."""
    expect_ok("good", 'P0 is defined there [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "' + QUOTE + '"')


def markers_are_not_numbers() -> None:
    """[1] is a pointer; only the digits outside the brackets are looked for."""
    expect_ok("good", 'The depth was 540 mm [1].\n\n[1] 1970_Test_Paper_W1.pdf, p. 2: "' + QUOTE + '"')


def number_without_a_marker_is_another_rules_business() -> None:
    """A sentence with no [n] has nothing to check the number against; the marker rule speaks."""
    expect_ok("good", '540 mm fell in 24 hours. The report records it [1].\n\n[1] '
              '1970_Test_Paper_W1.pdf, p. 2: "' + QUOTE + '"')


def first_readable_page() -> tuple[str, int, str]:
    """Name, page and text of the first corpus page with at least 400 characters."""
    for path in sorted(CORPUS_ROOT.rglob("*.pdf")):
        with pymupdf.open(path) as pdf:
            for number, page in enumerate(pdf, start=1):
                text = verify.norm(page.get_text())
                if len(text) >= 400:
                    return path.name, number, text
    raise AssertionError("no readable corpus page found")


def real_quote_verifies() -> None:
    name, page, text = first_readable_page()
    quote = " ".join(text.split()[40:52])
    passages = [{"doc": name, "page": page}]
    result = verify.verify_answer(f'It says so [1].\n\n[1] {name}, p. {page}: "{quote}"',
                                  passages)
    assert result["ok"], result["problems"]


def real_quote_fails_on_other_page() -> None:
    name, page, text = first_readable_page()
    quote = " ".join(text.split()[40:52])
    passages = [{"doc": name, "page": page}]
    result = verify.verify_answer(f'It says so [1].\n\n[1] {name}, p. {page + 1}: "{quote}"',
                                  passages)
    assert not result["ok"], "a quote was accepted on a page it is not on"


def main() -> int:
    groups = [
        ("a real quotation passes", [
            ("exact quote on the cited page", good_quote_passes),
            ("quote accepted without quotation marks", unquoted_quote_passes),
            ("every dash before the quote still parses", dashed_citations_parse),
        ]),
        ("an invented quotation is refused", [
            ("fake quote that is not on the page", invented_quote_fails),
            ("real quote that belongs to another page", real_quote_from_another_page_fails),
            ("quote from a different passage than the one cited", quote_from_other_passage_fails),
        ]),
        ("citation bookkeeping is checked", [
            ("changed capitalisation is refused", case_change_fails),
            ("one first-letter case flip verifies (q052)", first_letter_case_flip_passes),
            ("a second case change is still refused", a_second_case_change_still_fails),
            ("a case change inside the quote is still refused",
             a_case_change_inside_the_quote_fails),
            ("quote joined with ... is refused", joined_quote_fails),
            ("file that does not match the passage number", wrong_file_fails),
            ("wrong page number", wrong_page_number_fails),
            ("citation number that was never supplied", missing_number_fails),
            ("answer with no citation line", no_citation_line_fails),
            ("empty answer", empty_answer_fails),
        ]),
        ("numbers stated in the prose", [
            ("a number the cited page does not state is refused", number_not_on_cited_page_fails),
            ("a number the page states passes", number_on_cited_page_passes),
            ("thousands separators are the same number", thousands_separators_are_the_same_number),
            ("digits glued to letters are not numbers", digits_glued_to_letters_are_not_numbers),
            ("citation markers are not numbers", markers_are_not_numbers),
            ("a number in a sentence with no marker is left to the marker rule",
             number_without_a_marker_is_another_rules_business),
        ]),
        ("the refusal is its own case", [
            ("exact refusal is accepted", refusal_passes),
            ("the exact line plus prose is a refusal (Step 15)",
             refusal_line_with_prose_passes),
            ("a refusal that then cites a page is a problem",
             a_refusal_that_then_cites_is_still_a_problem),
            ("a prose disclaimer is not a refusal (measured, D-060)",
             prose_refusal_is_not_a_refusal),
            ("the line after prose is a refusal when nothing is cited",
             refusal_on_the_second_line_is_a_refusal),
            ("a disclaimer that cites a page is not a refusal",
             a_disclaimer_that_cites_is_not_a_refusal),
            ("the line inside a quotation is not a refusal",
             a_quoted_refusal_line_is_not_a_refusal),
            ("an answer then the exact line is not a refusal",
             an_answer_then_the_exact_line_is_not_a_refusal),
            ("one list item then the line is a refusal (Step 29)",
             one_list_item_then_the_line_is_a_refusal),
            ("two list items then the line is not a refusal",
             two_list_items_then_the_line_is_not_a_refusal),
            ("a marker outside the one item is not a refusal",
             a_marker_outside_the_one_item_is_not_a_refusal),
            ("the line must be last for the list form",
             the_refusal_line_must_be_last_for_the_list_form),
        ]),
        ("list shape (Step 17)", [
            ("prose is not a list answer", prose_is_not_a_list_answer),
            ("a dash list passes its shape check", a_dash_list_passes_its_shape_check),
            ("one closing sentence is allowed", one_closing_sentence_is_allowed),
            ("a sentence before the list fails", a_sentence_before_the_list_fails),
            ("a refusal is never a shape failure", a_refusal_is_never_a_shape_failure),
            ("a non-list question is not shape checked", a_non_list_question_is_not_shape_checked),
        ]),
        ("the question's own numbers (Step 30)", [
            ("a list that drops the question's number fails",
             a_list_that_drops_the_question_s_number_fails),
            ("a list that states the number passes", a_list_that_states_the_number_passes),
            ("a list that repeats the question's years passes",
             a_question_without_numbers_asks_for_none),
        ]),
        ("heading-shaped citation (Step 22)", [
            ("the prompt's heading line verifies", heading_line_verifies),
            ("a heading line on the wrong page still fails", heading_line_on_the_wrong_page_fails),
            ("a label without the `file` keyword is not a citation",
             heading_line_without_the_file_keyword_does_not_parse),
            ("a heading line naming another file fails", heading_line_naming_another_file_fails),
            ("the file name's year is not a stated number", heading_line_year_is_not_a_prose_number),
            ("the strict form parses exactly as before", strict_form_still_parses_the_same),
        ]),
        ("document-label year (Step 27)", [
            ("a year in the cited file name is not a stated number",
             label_year_of_the_cited_document_passes),
            ("the same year against another document still fails",
             label_year_of_another_document_still_fails),
            ("a wrong year on the label document still fails",
             a_wrong_year_on_the_label_document_still_fails),
            ("file-name hash digits are never labels", file_name_hash_digits_never_become_labels),
        ]),
        ("real corpus page", [
            ("a quotation copied from a real PDF verifies", real_quote_verifies),
            ("the same quotation fails on a page it is not on", real_quote_fails_on_other_page),
        ]),
    ]
    for heading, cases in groups:
        print(heading)
        for name, fn in cases:
            check(name, fn)

    print()
    if FAILURES:
        print(f"FAILED: {len(FAILURES)} of {TOTAL} case(s): {FAILURES}")
        return 1
    print(f"all {TOTAL} cases pass")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
