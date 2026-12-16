# Evaluation

Reproducible measurement of retrieval quality and grounded answering for the DocuMind
RAG engine. Everything here runs offline after the models are on disk: no external
corpus, no API keys, no network calls.

```bash
# Full run: retrieval for four configurations, then answers with the hybrid retriever
.venv\Scripts\python.exe evaluation/run_eval.py

# Retrieval only (about a minute)
.venv\Scripts\python.exe evaluation/run_eval.py --skip-answers

# Pick configurations / cap the answer run
.venv\Scripts\python.exe evaluation/run_eval.py --retrievers bm25,dense,hybrid
.venv\Scripts\python.exe evaluation/run_eval.py --limit 5
```

Outputs land in `evaluation/reports/`: a timestamped JSON file (every per-question
record), a matching Markdown report, and `latest.md`. Generated PDFs and the temporary
workspace live in `evaluation/.work/`; both are ignored by git.

## Dataset

`dataset/corpus.json`, version `dm-eval-1`:

- 12 short self-authored documents, 3 pages each, on Nepali water, agriculture, energy
  and hazards. All numbers are invented for evaluation. Nothing is copied from a real
  publication.
- 40 questions: 37 answerable and 3 deliberately unanswerable.
- Each answerable question carries `gold_document`, `gold_pages`, `gold_facts` (a short
  number or phrase that must appear in a correct answer) and `gold_quote` (the exact
  sentence a citation should use).
- Six documents are near-duplicates on purpose (two hydropower reviews, two flood
  reports, two rice-yield surveys, two glacier reports, two water utilities, two fire
  assessments) with different figures. They punish retrieval that only matches topic
  words, which is what makes the ranking metrics move at all.

The SHA-256 of the dataset file is written into every report, so two runs can be
compared without wondering whether the questions changed.

## Metrics

| Metric | Definition |
|---|---|
| Recall@5 | Share of answerable questions with at least one relevant passage in the top 5. |
| MRR | Mean of 1/rank of the first relevant passage (0 when none is retrieved). |
| Context precision@5 | Share of the 5 retrieved passages that are relevant. |
| Citation accuracy | Share of answerable questions where at least one citation names the gold document, a gold page, and passed exact-quote verification. |
| Fact coverage | Share of gold facts present in the answer, after lower-casing and whitespace normalisation. String containment, not an LLM judge. |
| Faithfulness | Share of non-refusal answers whose citations all verified. |
| Refusal accuracy | Share of unanswerable questions answered with `not_found`. |
| False refusal rate | Share of answerable questions wrongly answered with `not_found`. |

A passage is relevant when it belongs to the gold document *and* its page range covers a
gold page. Chunks can span pages, so containment is used rather than equality.

## Latest run

Recorded `2026-12-16T10:23:33Z` on Windows 11, Python 3.14.10, commit `0ae1f12` plus the
uncommitted evaluation and retrieval changes. Report:
`reports/2026-12-16T10-23-33Z-dm-eval-1.json`. Dataset SHA-256
`4411735f806d223c874f71f876e51f547f15e0755e15f92ed2d026748dc43238`.

Configuration: `BAAI/bge-small-en-v1.5` (384 dims) via sentence-transformers,
`cross-encoder/ms-marco-MiniLM-L-6-v2` for reranking, Ollama `qwen3.5:4b` for answers,
top-5, 40 candidates per list, RRF k=60, BM25 weight 1.0, dense weight 0.7, gate
floor 0, answer cache disabled.

### Retrieval (37 answerable questions)

| Retriever | Recall@5 | MRR | Context precision@5 | Median latency | p95 latency |
|---|---|---|---|---|---|
| BM25 | 1.000 | 0.939 | 0.200 | 3.6 ms | 4.6 ms |
| Dense | 1.000 | 0.912 | 0.200 | 25.8 ms | 30.4 ms |
| Hybrid (RRF) | 1.000 | 0.914 | 0.200 | 26.5 ms | 31.2 ms |
| Hybrid + rerank | 1.000 | 0.987 | 0.200 | 172.3 ms | 314.5 ms |

### Answers (40 questions, hybrid retrieval)

| Metric | Value |
|---|---|
| Status counts | 37 `verified`, 3 `not_found` |
| Citation accuracy (answerable) | 1.000 |
| Fact coverage (answerable) | 1.000 |
| Faithfulness (non-refusals) | 1.000 |
| Refusal accuracy (unanswerable) | 1.000 |
| False refusal rate (answerable) | 0.000 |
| Mean answer latency | 7981 ms |
| Mean model latency | 7838 ms |

The full run took 348.9 s, almost all of it waiting on the local model.

## How to read these numbers

Honest reading, in order of importance:

1. **The answer metrics do not discriminate.** A 4B model with a strict quote verifier
   and a retry loop solves every question in this dataset, and refuses all three
   unanswerable ones. That is a useful regression baseline — a future change that drops
   citation accuracy below 1.0 is a real defect — but it is not evidence that the system
   answers arbitrary documents correctly. The dataset is too small and the questions too
   literal for that claim. It also hides a real failure mode: the answer to q24 blends the
   1970 and 2008 flood relief efforts. Every quotation in it verifies, so citation
   accuracy stays at 1.0, but the composite sentence is historically muddled. Exact-quote
   verification proves provenance, not that the model assembled the facts correctly.
2. **Recall@5 saturates.** Twelve documents and roughly 150 chunks mean a plausible
   retriever almost always puts something relevant in the top 5. Recall is therefore
   insensitive here; MRR is the metric that separates the configurations.
3. **BM25 is a strong baseline on this corpus.** Questions reuse the wording of the
   documents, which is exactly what lexical matching is good at. Dense retrieval does
   not beat it on MRR, and RRF fusion lands between the two rather than above both. The
   reranker is the only configuration that clearly improves ranking (0.914 → 0.987),
   at roughly 6× the retrieval latency.
4. **Context precision is 0.2 for every retriever.** Each question has one gold page, so
   a top-5 list drawn from many chunks can contain at most one or two relevant chunks.
   The metric is reported for completeness; do not tune against it on this dataset.
5. **Latency is single-run wall-clock on one laptop.** It shows the order of magnitude
   (BM25 milliseconds, dense tens of milliseconds, cross-encoder hundreds, 4B model
   seconds) and nothing finer.

These results are consistent with the earlier single-tenant prototype's finding on a
97-document corpus that hybrid fusion did not beat page-level BM25. They are not that
result and must not be quoted as it.

## Limitations

- Twelve synthetic documents, one labeller, literal questions. Not a benchmark.
- One embedding model, one reranker, one LLM, one machine, one run. No confidence
  intervals, no significance testing.
- Fact coverage checks a small set of strings, so an answer can score 1.0 while being
  badly written; citation accuracy checks provenance, not helpfulness.
- Retrieval relevance is page-range based and does not judge whether the chunk actually
  contains the answer sentence.
- The runner uses Qdrant's in-memory mode. The production store is Qdrant over HTTP with
  the same tenant filter, but this run does not exercise network serialization.
