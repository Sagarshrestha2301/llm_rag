"""Reproducible evaluation of retrieval and grounded answering.

What this measures, and what it does not:

- **Retrieval** is measured against a hand-labelled gold page for each question. A hit is
  relevant when it comes from the gold document *and* its page range contains a gold page.
- **Citation accuracy** is measured from the verifier's output, not from prose similarity:
  a citation counts only when it names the gold document, a gold page, and its quotation
  was verified against that page's text.
- **Fact coverage** is a deterministic check that each gold fact string (a number or a
  short phrase) appears in the answer after normalisation. It is not an LLM judge and it
  does not claim to measure fluency or completeness.
- **Faithfulness** is reported as the share of non-refusal answers whose every citation
  verified. A refusal is not faithful or unfaithful; it claims nothing.

The dataset is self-authored (`dataset/corpus.json`) and hashed into the report, so a run
can be reproduced by anyone with this repository. No external corpus, no network access.

Usage:
    python evaluation/run_eval.py
    python evaluation/run_eval.py --retrievers bm25,dense,hybrid
    python evaluation/run_eval.py --skip-answers
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import statistics
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

EVAL_ROOT = Path(__file__).resolve().parent
REPO_ROOT = EVAL_ROOT.parent
SERVICE_ROOT = REPO_ROOT / "services" / "rag-engine"
WORK_ROOT = EVAL_ROOT / ".work"
REPORT_ROOT = EVAL_ROOT / "reports"

sys.path.insert(0, str(SERVICE_ROOT))

DATASET_PATH = EVAL_ROOT / "dataset" / "corpus.json"
K = 5
RETRIEVERS = ("bm25", "dense", "hybrid", "hybrid+rerank")


def configure_environment() -> None:
    """Offline, deterministic defaults. Callers may override any of these beforehand."""
    os.environ.setdefault("RAG_DATA_DIR", str(WORK_ROOT / "data"))
    os.environ.setdefault("STORAGE_ROOT", str(WORK_ROOT / "storage"))
    os.environ.setdefault("QDRANT_MODE", "memory")
    os.environ.setdefault("QDRANT_COLLECTION", "documind_eval")
    os.environ.setdefault("EMBEDDING_PROVIDER", "sentence-transformers")
    os.environ.setdefault("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
    os.environ.setdefault("EMBEDDING_DIM", "384")
    os.environ.setdefault("LLM_PROVIDER", "ollama")
    os.environ.setdefault("LLM_MODEL", "qwen3.5:4b")
    os.environ.setdefault("RAG_CACHE_ENABLED", "false")
    os.environ.setdefault("GATE_FLOOR", "0")
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    # Prefer a model already on disk so the run works offline; otherwise the HF id above
    # is used and sentence-transformers downloads it.
    local_embedding = REPO_ROOT / "models" / "bge-small-en-v1.5"
    if local_embedding.exists():
        os.environ.setdefault("EMBEDDING_MODEL_PATH", str(local_embedding))
    local_rerank = REPO_ROOT / "models" / "ms-marco-MiniLM-L-6-v2"
    if local_rerank.exists():
        os.environ.setdefault("RERANK_MODEL_PATH", str(local_rerank))


def build_pdfs(corpus: dict) -> dict[str, Path]:
    import pymupdf

    target = Path(os.environ["STORAGE_ROOT"]) / "eval-pdfs"
    target.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    for document in corpus["documents"]:
        path = target / document["name"]
        pdf = pymupdf.open()
        for text in document["pages"]:
            page = pdf.new_page()
            page.insert_textbox(pymupdf.Rect(60, 60, 540, 760), text, fontsize=12)
        pdf.set_metadata({"title": document["name"], "author": "DocuMind evaluation"})
        pdf.save(str(path))
        pdf.close()
        paths[document["id"]] = path
    return paths


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def git_commit() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"],
                              cwd=REPO_ROOT, capture_output=True, text=True,
                              check=True).stdout.strip()
    except Exception:  # noqa: BLE001 - a report must still be produced outside git
        return "unknown"


def normalise(text: str) -> str:
    return " ".join((text or "").lower().replace(",", "").split())


def covers(question: dict, hit: dict) -> bool:
    if hit.get("document_id") != question["gold_document"]:
        return False
    start = int(hit.get("page") or hit.get("page_start") or 1)
    end = int(hit.get("page_end") or start)
    return any(start <= page <= end for page in question["gold_pages"])


def average(values: list[float]) -> float | None:
    return round(sum(values) / len(values), 4) if values else None


def percentile(values: list[float], fraction: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(round(fraction * (len(ordered) - 1)))))
    return round(ordered[index], 1)


def evaluate_retriever(name: str, retriever, reranker, workspace, questions: list[dict],
                       settings) -> dict:
    mode = "hybrid" if name == "hybrid+rerank" else name
    per_question = []
    latencies: list[float] = []
    for question in questions:
        if not question["answerable"]:
            continue
        started = time.perf_counter()
        depth = max(K, settings.rerank_depth) if name == "hybrid+rerank" else K
        result = retriever.search(
            workspace, question["question"], top_k=depth, candidates=settings.retrieval_candidates,
            bm25_weight=settings.hybrid_bm25_weight, dense_weight=settings.hybrid_dense_weight,
            mode=mode,
        )
        hits = result.hits
        if name == "hybrid+rerank":
            hits = reranker.apply(hits, question["question"], K)
        hits = hits[:K]
        latency = (time.perf_counter() - started) * 1000
        latencies.append(latency)

        relevance = [covers(question, hit) for hit in hits]
        rank = next((position for position, relevant in enumerate(relevance, start=1)
                     if relevant), None)
        per_question.append({
            "id": question["id"],
            "rank": rank,
            "mrr": round(1 / rank, 4) if rank else 0.0,
            "context_precision": round(sum(relevance) / len(hits), 4) if hits else 0.0,
            "context_recall": 1.0 if rank else 0.0,
            "retrieved": [{"document_id": hit.get("document_id"), "page": hit.get("page")}
                          for hit in hits],
        })

    return {
        "retriever": name,
        "questions": len(per_question),
        "recall_at_k": average([item["context_recall"] for item in per_question]),
        "mrr": average([item["mrr"] for item in per_question]),
        "context_precision_at_k": average([item["context_precision"] for item in per_question]),
        "latency_ms_mean": round(statistics.fmean(latencies), 1) if latencies else None,
        "latency_ms_median": round(statistics.median(latencies), 1) if latencies else None,
        "latency_ms_p95": percentile(latencies, 0.95),
        "per_question": per_question,
    }


def evaluate_answers(deps, workspace, questions: list[dict], limit: int | None = None) -> dict:
    from app.generation.service import answer

    records = []
    for question in questions[:limit] if limit else questions:
        record = answer(deps, workspace, question["question"], use_cache=False)
        status = record["status"]
        entry = {
            "id": question["id"],
            "answerable": question["answerable"],
            "status": status,
            "answer": record["answer"],
            "attempts": record["attempts"],
            "cached": record["cached"],
            "latency_ms": record["timings_ms"].get("total"),
            "retrieval_ms": record["timings_ms"].get("retrieval"),
            "model_ms": record["timings_ms"].get("model_wait"),
            "citations": record["citations"],
            "problems": record["problems"],
        }
        if question["answerable"]:
            gold = normalise(" ".join(question["gold_facts"]))
            entry["fact_coverage"] = (
                round(sum(1 for fact in question["gold_facts"]
                          if normalise(fact) in normalise(record["answer"]))
                      / len(question["gold_facts"]), 4)
                if question["gold_facts"] else None
            )
            correct = [citation for citation in record["citations"]
                       if citation.get("document_id") == question["gold_document"]
                       and citation.get("page") in question["gold_pages"]
                       and citation.get("verified")]
            entry["citation_correct"] = bool(correct)
            entry["gold_facts"] = question["gold_facts"]
            entry["fact_string"] = gold
        records.append(entry)

    answerable = [item for item in records if item["answerable"]]
    unanswerable = [item for item in records if not item["answerable"]]
    answered = [item for item in records if item["status"] not in ("not_found", "greeting")]

    return {
        "questions": len(records),
        "status_counts": {status: sum(1 for item in records if item["status"] == status)
                          for status in sorted({item["status"] for item in records})},
        "citation_accuracy": average([1.0 if item.get("citation_correct") else 0.0
                                      for item in answerable]),
        "fact_coverage": average([item["fact_coverage"] for item in answerable
                                  if item.get("fact_coverage") is not None]),
        "faithfulness": average([1.0 if item["status"] == "verified" else 0.0
                                 for item in answered]),
        "refusal_accuracy": average([1.0 if item["status"] == "not_found" else 0.0
                                     for item in unanswerable]),
        "false_refusal_rate": average([1.0 if item["status"] == "not_found" else 0.0
                                       for item in answerable]),
        "latency_ms_mean": average([item["latency_ms"] for item in records
                                    if item.get("latency_ms") is not None]),
        "model_latency_ms_mean": average([item["model_ms"] for item in records
                                          if item.get("model_ms")]),
        "per_question": records,
    }


def markdown(report: dict) -> str:
    lines = [
        f"# Evaluation report — {report['dataset']['version']}",
        "",
        f"- Date: {report['date']}",
        f"- Commit: `{report['environment']['git_commit']}`",
        f"- Dataset SHA-256: `{report['dataset']['sha256']}`",
        f"- Python: {report['environment']['python']} on {report['environment']['platform']}",
        f"- Embeddings: {report['config']['embedding_provider']} / "
        f"{report['config']['embedding_model']} (dim {report['config']['embedding_dim']})",
        f"- LLM: {report['config']['llm_provider']} / {report['config']['llm_model']}",
        f"- Retrieval: top-k={report['config']['retrieval_top_k']}, "
        f"candidates={report['config']['retrieval_candidates']}, "
        f"RRF k={report['config']['rrf_k']}, "
        f"weights BM25={report['config']['hybrid_bm25_weight']} / "
        f"dense={report['config']['hybrid_dense_weight']}",
        "",
        "## Retrieval",
        "",
        "| Retriever | Recall@5 | MRR | Context precision@5 | Median latency | p95 latency |",
        "|---|---|---|---|---|---|",
    ]
    for result in report["retrieval"]:
        lines.append(
            f"| {result['retriever']} | {result['recall_at_k']} | {result['mrr']} | "
            f"{result['context_precision_at_k']} | {result['latency_ms_median']} ms | "
            f"{result['latency_ms_p95']} ms |")
    if report.get("answers"):
        answers = report["answers"]
        lines += [
            "",
            "## Answers",
            "",
            f"Answered with the `{report['answer_retriever']}` retriever.",
            "",
            "| Metric | Value |",
            "|---|---|",
            f"| Questions | {answers['questions']} |",
            f"| Status counts | {answers['status_counts']} |",
            f"| Citation accuracy (answerable) | {answers['citation_accuracy']} |",
            f"| Fact coverage (answerable) | {answers['fact_coverage']} |",
            f"| Faithfulness (non-refusals) | {answers['faithfulness']} |",
            f"| Refusal accuracy (unanswerable) | {answers['refusal_accuracy']} |",
            f"| False refusal rate (answerable) | {answers['false_refusal_rate']} |",
            f"| Mean answer latency | {answers['latency_ms_mean']} ms |",
            f"| Mean model latency | {answers['model_latency_ms_mean']} ms |",
            "",
            "## Per-question answers",
            "",
            "| ID | Status | Citation correct | Fact coverage | Answer |",
            "|---|---|---|---|---|",
        ]
        for item in answers["per_question"]:
            answer = (item["answer"] or "").replace("|", "\\|").replace("\n", " ")
            lines.append(
                f"| {item['id']} | {item['status']} | "
                f"{item.get('citation_correct', '—')} | {item.get('fact_coverage', '—')} | "
                f"{answer[:160]} |")
    lines += [
        "",
        "## Method",
        "",
        "- A retrieved passage is relevant when it comes from the gold document and its page",
        "  range contains a gold page. Chunks can span pages, which is why the range is used.",
        "- Citation accuracy counts a citation only when document, page and exact quotation all",
        "  verified against the stored page text.",
        "- Fact coverage is string containment after lower-casing and whitespace normalisation,",
        "  not an LLM judgement.",
        "- Faithfulness is the share of non-refusal answers whose citations all verified.",
        "- Latency is wall-clock inside this process, on the machine named above; it is not a",
        "  production benchmark.",
        "",
    ]
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--retrievers", default=",".join(RETRIEVERS))
    parser.add_argument("--answer-retriever", default="hybrid")
    parser.add_argument("--skip-answers", action="store_true")
    parser.add_argument("--limit", type=int, default=None,
                        help="answer only the first N questions (retrieval uses all)")
    args = parser.parse_args()

    configure_environment()

    from app.config.settings import Settings, reset_settings_cache
    from app.embeddings.provider import build_embedding_provider, provider_signature
    from app.generation.cache import AnswerCache
    from app.generation.provider import build_provider
    from app.generation.service import AnswerDeps
    from app.ingestion.pipeline import IngestionPipeline
    from app.retrieval.hybrid import HybridRetriever, clear_index_cache
    from app.retrieval.rerank import Reranker
    from app.retrieval.vector import QdrantVectorStore
    from app.workspaces.store import WorkspaceStore

    corpus = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    reset_settings_cache()
    clear_index_cache()
    settings = Settings()  # type: ignore[call-arg]
    settings.ensure_dirs()

    started = time.perf_counter()
    paths = build_pdfs(corpus)
    store = WorkspaceStore(settings)
    embedder = build_embedding_provider(settings)
    vectors = QdrantVectorStore(settings, dim=embedder.dim)
    pipeline = IngestionPipeline(settings, store, vectors, embedder)
    retriever = HybridRetriever(store, vectors, embedder, rrf_k=settings.rrf_k)
    workspace = store.workspace("evaluser")

    ingestion = []
    for document in corpus["documents"]:
        result = pipeline.process(
            user_id="evaluser", document_id=document["id"],
            document_name=document["name"], pdf_path=str(paths[document["id"]]))
        ingestion.append({"id": document["id"], **{key: result[key] for key in
                                                   ("page_count", "chunk_count", "vector_count")}})
    print(f"ingested {len(ingestion)} documents in {time.perf_counter() - started:.1f}s",
          file=sys.stderr)

    rerank_settings = settings.model_copy(update={"rerank_enabled": True})
    reranker = Reranker(rerank_settings)

    retrieval = []
    for name in [item.strip() for item in args.retrievers.split(",") if item.strip()]:
        if name not in RETRIEVERS:
            parser.error(f"unknown retriever {name!r}; choose from {RETRIEVERS}")
        result = evaluate_retriever(name, retriever, reranker, workspace,
                                    corpus["questions"], settings)
        retrieval.append(result)
        print(f"{name}: recall@5={result['recall_at_k']} mrr={result['mrr']}", file=sys.stderr)

    answers = None
    if not args.skip_answers:
        provider = build_provider(settings)
        answer_settings = settings.model_copy(update={"cache_enabled": False})
        deps = AnswerDeps(answer_settings, store, retriever, provider,
                          AnswerCache(store, enabled=False),
                          Reranker(answer_settings))
        answers = evaluate_answers(deps, workspace, corpus["questions"], args.limit)

    signature = provider_signature(embedder)
    report = {
        "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": {
            "version": corpus["dataset_version"],
            "path": "evaluation/dataset/corpus.json",
            "sha256": sha256(DATASET_PATH),
            "documents": len(corpus["documents"]),
            "questions": len(corpus["questions"]),
            "answerable": sum(1 for question in corpus["questions"] if question["answerable"]),
            "unanswerable": sum(1 for question in corpus["questions"]
                                if not question["answerable"]),
        },
        "environment": {
            "git_commit": git_commit(),
            "python": platform.python_version(),
            "platform": platform.platform(),
        },
        "config": {
            "embedding_provider": signature["provider"],
            "embedding_model": signature["model"],
            "embedding_dim": signature["dim"],
            "llm_provider": settings.llm_provider,
            "llm_model": settings.llm_model,
            "retrieval_top_k": K,
            "retrieval_candidates": settings.retrieval_candidates,
            "rrf_k": settings.rrf_k,
            "hybrid_bm25_weight": settings.hybrid_bm25_weight,
            "hybrid_dense_weight": settings.hybrid_dense_weight,
            "rerank_model": rerank_settings.rerank_model if "hybrid+rerank" in args.retrievers
            else None,
            "gate_floor": settings.gate_floor,
        },
        "ingestion": ingestion,
        "retrieval": retrieval,
        "answer_retriever": None if args.skip_answers else args.answer_retriever,
        "answers": answers,
        "total_seconds": round(time.perf_counter() - started, 1),
    }

    REPORT_ROOT.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%SZ")
    json_path = REPORT_ROOT / f"{stamp}-{corpus['dataset_version']}.json"
    json_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    text = markdown(report)
    (REPORT_ROOT / f"{stamp}-{corpus['dataset_version']}.md").write_text(text, encoding="utf-8")
    (REPORT_ROOT / "latest.md").write_text(text, encoding="utf-8")
    print(text)
    print(f"\nwrote {json_path}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
