"""The page corpus: one owner for page text, page words, and the page -> file path.

Every module that needs to know what a corpus page says asks this module. Before, four
places did their own lookup: `ui/retrieval.py` built a page index, `generation/verify.py`
opened PDFs and fell back to that index, `ingest/verify.py` opened PDFs for words, and
`generation/cache.py` hashed bare file names. They disagreed about paths (a bare name vs
a corpus-relative path) and each kept a private cache. Now there is one path rule and one
page-text rule, and the callers say what they need: a page's text, its words, or a
search over the pages.

The page index is a cache, not the authority. `page_text()` reads the PDF first, because a
quotation has to be on the page the reader will open; only a page with no text layer falls
back to the OCR text stored in `index/pages.json` — which is the text retrieval showed
the model and therefore the text worth quoting.

Usage:
    from corpus import build, page_text, page_words, path_for, search
    index = build()
    hits = search(index, "24-hour rainfall at Tistung", k=4)
    page_text(hits[0]["doc"], hits[0]["page"])      # the PDF page, OCR fallback
    page_words(hits[0]["doc"], hits[0]["page"])     # the page's own word list
    path_for(hits[0]["doc"])                       # data/corpus/<file>.pdf

Output:
    index/pages.json                                 (gitignored, rebuilds on a corpus change)
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import pathlib
import re

import pymupdf

# The project directory, not the working directory: every path below is absolute, so a
# launch from any folder reads the same corpus and writes the same index. `ROOT` is the
# one owner of that rule; `generation.cache` and `ui/server.py` import from here instead
# of re-deriving `data/corpus` against whatever folder they were started in.
ROOT = pathlib.Path(__file__).resolve().parent
CORPUS = ROOT / "data" / "corpus"
INDEX_CACHE = ROOT / "index" / "pages.json"
MIN_PAGE_CHARS = 40          # shorter than this means no text layer -> try OCR
OCR_DPI = 200                # render resolution for OCR; 150 is pymupdf4llm's default
MAX_PAGE_CHARS = 6000        # keep the cached index small; matches Step 1 practice
HEAD_CHARS = 700             # page opening, so the model sees what the page is
WINDOW_CHARS = 1200          # the passage where the question's terms actually appear
# Step 21: a table page's answering rows often repeat none of the question's words, so
# the term window never lands on them (q026-q028's rows sit at 89-97 % of their page).
# The table route therefore pays for a numeric window with a shorter head - never with a
# wider passage, because D-073 measured that prompt already at the 4,096-token limit.
NUMBERS_HEAD_CHARS = 300     # page opening for a table page
NUMBERS_WINDOW_CHARS = 900   # the query-term window for a table page
NUMERIC_WINDOW_CHARS = 450   # the page's densest window of digits
NUMERIC_MIN_CHARS = 1500     # a shorter page already fits; its passage is left alone
NUMBERS_FLAG = "CHAT_TABLE_NUMBERS"


def files(root: pathlib.Path = CORPUS) -> list[pathlib.Path]:
    """Every corpus PDF, recursively: new documents keep their source folder.

    D-030 mirrors `data/raw`'s relative folders inside `data/corpus`, so a flat glob
    would silently ignore everything the Drive sample added. A duplicate file name is a
    corpus mistake, not something to paper over: pages and citations identify a document
    by name, so two names that collide cannot be told apart downstream.
    """
    found = sorted(root.rglob("*.pdf"))
    seen: dict[str, pathlib.Path] = {}
    for path in found:
        if path.name in seen:
            raise RuntimeError(
                f"duplicate corpus file name {path.name!r}: {seen[path.name]} and {path}")
        seen[path.name] = path
    return found


def path_for(doc: str, root: pathlib.Path = CORPUS) -> pathlib.Path:
    """The file behind a name (bare) or a corpus-relative path recorded in a page record."""
    wanted = str(doc).replace("\\", "/")
    direct = root / pathlib.PurePosixPath(wanted)
    if direct.is_file():
        return direct

    name = pathlib.PurePosixPath(wanted).name
    matches = [path for path in root.rglob(name) if path.name == name]
    if not matches:
        raise FileNotFoundError(f"no corpus file named {doc!r} under {root}")
    if len(matches) > 1:
        raise RuntimeError(f"corpus file name {doc!r} is ambiguous: {[str(m) for m in matches]}")
    return matches[0]


def relpaths(root: pathlib.Path = CORPUS) -> dict[str, str]:
    """{bare file name: corpus-relative path in posix form}, for eval records.

    Gold sources and run lines identify a page by `data/corpus/<folder>/<file>.pdf`;
    a hit identifies it by the bare name the page record carries. This is the one
    translation between the two, and `files()` has already refused duplicate names.
    """
    return {path.name: path.relative_to(root).as_posix() for path in files(root)}


def signature(root: pathlib.Path = CORPUS) -> list[dict]:
    """Name, size and mtime of every corpus PDF.

    Stored in the page index so a changed or replaced document rebuilds it instead of
    silently searching the old text. The answer cache uses the same fact as its index
    version, so a corpus edit is a miss there too.
    """
    return [{"doc": path.name, "size": path.stat().st_size, "mtime": path.stat().st_mtime_ns}
            for path in files(root)]


def tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


def label_for(filename: str) -> str:
    """'1970_Das_Beliefs_..._W1999918290.pdf' -> 'Das 1970'."""
    match = re.match(r"^(\d{4}|0)_([A-Za-z]+)", filename)
    if match:
        year, author = match.group(1), match.group(2)
        return author if year in ("0", "") else f"{author} {year}"
    return filename[:24]


def ocr_document(pdf: pathlib.Path) -> dict[int, str]:
    """OCR a PDF with the pinned parser; {page_number(1-based): text}.

    Only called for documents that contain at least one page without a text layer, so
    ordinary PDFs never pay the ~5 s/page OCR cost.
    """
    import pymupdf4llm  # imported lazily: pulls in RapidOCR and its ONNX models

    try:
        chunks = pymupdf4llm.to_markdown(
            str(pdf), page_chunks=True, use_ocr=True, ocr_dpi=OCR_DPI
        )
    except Exception as exc:  # noqa: BLE001 - a failed OCR must not kill the index
        print(f"[corpus] OCR failed for {pdf.name}: {exc.__class__.__name__}: {exc}")
        return {}

    out: dict[int, str] = {}
    for position, chunk in enumerate(chunks):
        # pymupdf4llm 2.1 returns one chunk per page in page order but leaves
        # `metadata["page"]` unset, so the position is the page number.
        page = (chunk.get("metadata") or {}).get("page")
        number = (int(page) + 1) if page is not None else position + 1
        text = re.sub(r"[|#*_`]+", " ", chunk.get("text") or "")
        out[number] = re.sub(r"\s+", " ", text).strip()
    return out


def parse_document(pdf: pathlib.Path) -> dict:
    """One corpus PDF's searchable pages, OCR'd where the text layer is missing.

    Split out of `build()` so Step 8's ingestion pipeline can parse one document at a
    time and cache the result by its SHA-256, instead of re-reading all 97 PDFs when one
    file arrives. `build()` assembles exactly these records, so the two cannot drift.

    Returns {name, label, page_count, pages, unreadable, ocr_pages}.

    Example:
        >>> doc = parse_document(CORPUS / "1970_Marahatta_...pdf")
        >>> doc["pages"][1]["text"][:20]
        '24-hour rainfall dep'
    """
    bad: list[int] = []
    with pymupdf.open(pdf) as doc:
        texts = [re.sub(r"\s+", " ", page.get_text()).strip() for page in doc]
        page_count = doc.page_count

    ocr_text: dict[int, str] = {}
    if any(len(t) < MIN_PAGE_CHARS for t in texts):
        ocr_text = ocr_document(pdf)

    pages: list[dict] = []
    ocr_pages = 0
    for number, text in enumerate(texts, start=1):
        source = "text"
        if len(text) < MIN_PAGE_CHARS and ocr_text.get(number):
            text, source = ocr_text[number], "ocr"
            ocr_pages += 1
        if len(text) < MIN_PAGE_CHARS:
            bad.append(number)
        pages.append({
            "doc": pdf.name,
            "page": number,
            "label": label_for(pdf.name),
            "text": text[:MAX_PAGE_CHARS],
            "source": source,
        })
    return {"name": pdf.name, "label": label_for(pdf.name), "page_count": page_count,
            "pages": pages, "unreadable": bad, "ocr_pages": ocr_pages}


def build(force: bool = False, root: pathlib.Path = CORPUS,
          cache: pathlib.Path = INDEX_CACHE) -> dict:
    """Read every corpus PDF and return {pages, unreadable, docs, signature}.

    Pages without a text layer are OCR'd, so a scanned paper becomes searchable and
    citable instead of reporting an empty page.
    """
    fingerprint = signature(root)
    if cache.exists() and not force:
        try:
            cached = json.loads(cache.read_text(encoding="utf-8"))
            if cached.get("pages") and cached.get("signature") == fingerprint:
                return cached
        except (json.JSONDecodeError, OSError):
            pass

    pages: list[dict] = []
    unreadable: dict[str, list[int]] = {}
    docs: list[dict] = []
    ocr_pages = 0

    for pdf in files(root):
        parsed = parse_document(pdf)
        pages.extend(parsed["pages"])
        docs.append({"doc": parsed["name"], "label": parsed["label"],
                     "pages": parsed["page_count"]})
        if parsed["unreadable"]:
            unreadable[parsed["name"]] = parsed["unreadable"]
        ocr_pages += parsed["ocr_pages"]

    index = {"pages": pages, "unreadable": unreadable, "docs": docs,
             "signature": fingerprint, "ocr_pages": ocr_pages}
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps(index), encoding="utf-8")
    return index


def _raw_page_text(path: pathlib.Path, page: int) -> str | None:
    """The PDF's own text for one page; None when the file or page does not exist."""
    try:
        with pymupdf.open(path) as pdf:
            if not 1 <= page <= pdf.page_count:
                return None
            return pdf[page - 1].get_text()
    except Exception as exc:  # noqa: BLE001 - a broken PDF must not crash a check
        print(f"[corpus] cannot read {path.name} p{page}: {exc.__class__.__name__}: {exc}")
        return None


def _indexed_text(doc: str, page: int, cache: pathlib.Path = INDEX_CACHE) -> str:
    """The OCR text the index stored for a scanned page, if it has one."""
    if not cache.exists():
        return ""
    try:
        pages = json.loads(cache.read_text(encoding="utf-8")).get("pages", [])
    except (json.JSONDecodeError, OSError):
        return ""
    name = pathlib.PurePosixPath(str(doc).replace("\\", "/")).name
    for entry in pages:
        if entry.get("doc") == name and entry.get("page") == page:
            return entry.get("text") or ""
    return ""


def page_text(doc: str, page: int, root: pathlib.Path = CORPUS,
              cache: pathlib.Path = INDEX_CACHE) -> str:
    """One page's text from the PDF, with the indexed OCR text as fallback.

    The PDF is the authority, because a quotation has to be on the page the reader will
    open. A scanned page has no text layer, so the OCR text the index built is the only
    text there is to quote; that is what the retriever showed the model in the first
    place.
    """
    try:
        path = path_for(doc, root)
    except (FileNotFoundError, RuntimeError):
        return ""

    text = _raw_page_text(path, page)
    if text is None:
        return ""
    if len(re.sub(r"\s+", "", text)) < MIN_PAGE_CHARS:
        text = _indexed_text(doc, page, cache) or text
    return text


def quote_case_variant(text: str) -> str | None:
    """The text with its first character's case flipped, or None when it has no ASCII letter there.

    A quotation copied from the middle of a sentence is sometimes given the sentence's
    lowercase (`bamboo clumps …` for the page's `Bamboo clumps …`) or the reverse. That
    single character is the only difference the verifier and the scorer tolerate beyond
    exact containment (step 20, D-100); each caller still checks the variant for exact
    occurrence with its own normalisation, so this helper changes no text itself.

    Usage:
        >>> quote_case_variant("bamboo clumps invites wild elephants")
        'Bamboo clumps invites wild elephants'
        >>> quote_case_variant("1984 floods") is None
        True
    """
    if not text:
        return None
    first = text[0]
    if not (first.isascii() and first.isalpha()):
        return None
    return first.swapcase() + text[1:]


def page_words(doc: str, page: int, root: pathlib.Path = CORPUS) -> set[str]:
    """The page's own word list, for checks that compare a cell with printed words."""
    try:
        path = path_for(doc, root)
    except (FileNotFoundError, RuntimeError):
        return set()
    try:
        with pymupdf.open(path) as pdf:
            if not 1 <= page <= pdf.page_count:
                return set()
            return {word[4] for word in pdf[page - 1].get_text("words")}
    except Exception as exc:  # noqa: BLE001 - a broken PDF must not crash a check
        print(f"[corpus] cannot read {path.name} p{page}: {exc.__class__.__name__}: {exc}")
        return set()


def is_current(index: dict, root: pathlib.Path = CORPUS) -> bool:
    """Whether an index still describes the corpus on disk.

    `build()` compares the same signature to decide whether to re-parse, but a long-lived
    process holds one index and never asks again, so its pages can be older than the files
    they came from. This is the one place that question is answered: the answer cache uses
    it to refuse a hit whose pages retrieval and the verifier would no longer read.
    """
    return index.get("signature") == signature(root)


class BM25:
    """Small BM25. k1/b are the usual defaults; the corpus is tiny.

    Public because `retrieval/hybrid.py` scores chunks with the same class: one scorer,
    two granularities, so a hybrid comparison cannot drift from the page baseline it is
    measured against.
    """

    def __init__(self, pages: list[dict], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.docs = [tokens(p["text"]) for p in pages]
        self.lengths = [len(d) for d in self.docs]
        self.avg = (sum(self.lengths) / len(self.lengths)) if self.lengths else 0.0
        df: dict[str, int] = {}
        for doc in self.docs:
            for term in set(doc):
                df[term] = df.get(term, 0) + 1
        n = len(self.docs)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}
        self.tf: list[dict[str, int]] = []
        for doc in self.docs:
            counts: dict[str, int] = {}
            for term in doc:
                counts[term] = counts.get(term, 0) + 1
            self.tf.append(counts)

    def score(self, query: list[str], i: int) -> float:
        total = 0.0
        norm = self.k1 * (1 - self.b + self.b * (self.lengths[i] / self.avg if self.avg else 0))
        for term in query:
            f = self.tf[i].get(term, 0)
            if not f:
                continue
            total += self.idf.get(term, 0.0) * (f * (self.k1 + 1)) / (f + norm or 1)
        return total


_CACHE_KEY: tuple | None = None
_CACHE_BM25: BM25 | None = None


def _bm25(index: dict) -> BM25:
    global _CACHE_KEY, _CACHE_BM25
    key = (id(index), len(index["pages"]))
    if _CACHE_BM25 is None or _CACHE_KEY != key:
        # Build over every page, readable or not, so BM25 indices match the page list.
        # Filtering here would shift every index and score the wrong page.
        _CACHE_BM25 = BM25(index["pages"])
        _CACHE_KEY = key
    return _CACHE_BM25


def cover_terms(text: str, terms: list[str], idf: dict[str, float], top: int = 2) -> list[str]:
    """The rarest query terms this page actually prints, rarest first.

    A question about "which years cite the Sunkosi floods" is carried by one rare word;
    the common words are already in the page head. Ranking the terms a page contains by
    the corpus IDF is what lets the window be placed where the answer is (Step 16).

    Example: cover_terms(page_text, ["which", "years", "sunkosi"], idf)
    -> ['sunkosi', 'years']
    """
    low = text.lower()
    present = [term for term in dict.fromkeys(terms) if term in low]
    return sorted(present, key=lambda term: -idf.get(term, 0.0))[:top]


def best_window(text: str, terms: list[str], width: int = WINDOW_CHARS,
                cover: tuple[str, ...] | list[str] = ()) -> tuple[int, str]:
    """The window of `width` chars containing the most distinct query terms.

    `cover` names terms the window must contain, rarest first (see `cover_terms`). It is
    empty by default, which is the old behaviour bit for bit; when it is given and the
    best window misses one of them, the window moves to that term instead. The window
    moves, it never grows: D-073 measured the table route already at the 4,096-token
    limit, so a wider passage is not available.
    """
    low = text.lower()
    positions = sorted({at for term in terms if (at := low.find(term)) >= 0})
    if not positions:
        return 0, text[:width]
    best_start, best_count = 0, -1
    for at in positions:
        start = max(0, at - 200)
        window = low[start:start + width]
        count = sum(1 for term in terms if term in window)
        if count > best_count:
            best_start, best_count = start, count
    start = best_start
    for term in cover:
        at = low.find(term)
        if at < 0 or term in low[start:start + width]:
            continue
        start = max(0, at - 200)
        break
    return start, text[start:start + width]


def numeric_window(text: str, width: int = NUMERIC_WINDOW_CHARS) -> tuple[int, str]:
    """The contiguous `width`-character window with the most digits, earliest start on a tie.

    Placing a table page's passage by digits rather than by the question's words is what
    finds rows like q026's last line: a table row repeats few or none of the terms in the
    question, so a term window walks past it (Step 21). Sliding sums keep it linear and
    deterministic; no model is called.

    Usage:
        >>> start, piece = numeric_window("Table 1\n" + "no figures. " * 40 + "3,615 3,618")
        >>> "3,618" in piece
        True
        >>> numeric_window("short") == (0, "short")
        True
    """
    if len(text) <= width:
        return 0, text
    digits = [1 if char.isdigit() else 0 for char in text]
    running = sum(digits[:width])
    best_start, best_count = 0, running
    for start in range(1, len(text) - width + 1):
        running += digits[start + width - 1] - digits[start - 1]
        if running > best_count:
            best_start, best_count = start, running
    return best_start, text[best_start:best_start + width]


def numbers_enabled() -> bool:
    """Is the table route's numeric-window placement switched on for this process?

    Step 21 measured a net +1 question (45/55 against 44/55) but the dev gate failed
    rule 1 on q025 and q047: the model copied the passage heading into its citation line
    ("[2] Das 1970, page 2, file ..."), which the strict citation pattern could not parse.
    Step 22 taught the verifier that heading shape (stage 1 recovered q025 and q047 and no
    other question in the step-21 run) and made this placement the default. The flag still
    turns it off for a measurement. Read from the environment on every call, like the
    table-retrieval flags, so a measurement can flip it without a fresh interpreter.

    Usage:
        >>> numbers_enabled()                       # default process
        True
    """
    return os.environ.get(NUMBERS_FLAG, "1").strip().lower() in ("1", "true", "yes")


def context_for(text: str, terms: list[str],
                cover: tuple[str, ...] | list[str] = (),
                numbers: bool = False) -> str:
    """Page opening plus the passage most likely to answer the question.

    Truncating to the page head loses answers that sit mid-page (q001's 540 mm is ~2000
    characters into Marahatta p2), which makes a correct retrieval look like a miss to
    the model. `cover` is passed through to `best_window` and is empty for every caller
    that does not ask for it, so the default output is unchanged (Step 16).

    `numbers=True` is the table route's placement (Step 21): a shorter head, the 900-char
    term window, and the page's 450-char densest numeric window when the two do not
    overlap. It never makes the passage longer than the default layout, and a page of
    `NUMERIC_MIN_CHARS` characters or fewer keeps the default passage, because its rows
    already fit.

    Usage:
        >>> len(context_for(TABLE_PAGE, corpora_terms, numbers=True)) <= 1903
        True
    """
    if not numbers or len(text) <= NUMERIC_MIN_CHARS:
        start, window = best_window(text, terms, cover=cover)
        if start <= HEAD_CHARS:
            return text[: max(HEAD_CHARS, start + WINDOW_CHARS)]
        return text[:HEAD_CHARS] + "\n…\n" + window

    term_start, term_window = best_window(text, terms, width=NUMBERS_WINDOW_CHARS,
                                          cover=cover)
    numeric_start, numeric_text = numeric_window(text)
    head = text[:NUMBERS_HEAD_CHARS]
    if (numeric_start < term_start + NUMBERS_WINDOW_CHARS
            and term_start < numeric_start + NUMERIC_WINDOW_CHARS):
        return head + "\n…\n" + term_window
    return head + "\n…\n" + term_window + "\n…\n" + numeric_text


def snippet(text: str, query: list[str], width: int = 220) -> str:
    """A readable window around the first query term that appears."""
    low = text.lower()
    at = -1
    for term in query:
        found = low.find(term)
        if found >= 0 and (at < 0 or found < at):
            at = found
    if at < 0:
        return text[:width] + ("…" if len(text) > width else "")
    start = max(0, at - width // 3)
    piece = text[start:start + width].strip()
    return ("…" if start else "") + piece + ("…" if start + width < len(text) else "")


def search(index: dict, query: str, k: int = 4, cover: bool = False,
           numbers: bool = False) -> list[dict]:
    """Top-k pages for a question, best first, with prompt context and snippet.

    `cover=True` keeps the ranking and the k exactly as they are and only places each
    page's passage on the page's rarest query term, so an answer printed mid-page is in
    the passage the model reads. It is off by default and only the list route asks for it
    (Step 16), because moving every passage is a change that needs its own measurement.

    `numbers=True` places a table page's passage on the page's densest numeric window as
    well (see `context_for`). Ranking and `k` do not change; only the table route asks for
    it (Step 21).
    """
    terms = tokens(query)
    if not terms:
        return []
    reader = _bm25(index)
    usable = [i for i, p in enumerate(index["pages"]) if p["text"]]
    scores = sorted(((reader.score(terms, i), i) for i in usable), reverse=True)

    hits = []
    for score, i in scores[:k]:
        if score <= 0:
            continue
        page = index["pages"][i]
        placed = cover_terms(page["text"], terms, reader.idf) if cover else ()
        hits.append({
            "doc": page["doc"],
            "page": page["page"],
            "label": page["label"],
            "ocr": page.get("source") == "ocr",
            "score": round(score, 3),
            "context": context_for(page["text"], terms, cover=placed, numbers=numbers),
            "snippet": snippet(page["text"], terms),
        })
    return hits
