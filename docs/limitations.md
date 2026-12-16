# Known limitations and future improvements

Honest inventory of what RAGar does not do, what was not verified, and what would
come next. Every item here is a deliberate statement, not a hidden defect.

## 1. Product and input coverage

- **PDF only.** Uploads accept only PDFs (`%PDF-` header, `.pdf` name, `%%EOF` in the last
  4 KB). There is no DOCX, spreadsheets, slides, images, audio, email or web-page
  ingestion, and no folder/bulk zip upload.
- **Scanned PDFs rely on OCR fallback.** `rapidocr-onnxruntime` is installed and wired into
  parsing for pages with little extractable text, but OCR quality has not been benchmarked
  on a scanned-document dataset. Complex tables and multi-column layouts are heuristically
  handled by the migrated parser and may split awkwardly.
- **English-centric models.** The default embedding model (`BAAI/bge-small-en-v1.5`), the
  reranker and the prompt rules were exercised on English documents only. Other languages
  are not evaluated.
- **No document editing, tagging, folders or sharing.** Documents are private to their
  owner; there is no sharing, team workspace, roles beyond `user`/`admin`, or public links.
- **No email flows.** No email verification, password reset, invitations or notifications.
  An admin must be promoted directly in MongoDB (`users.role = "admin"`); there is no admin
  UI to manage users.
- **No export.** Answers can be read/copied from the UI and citations open in the PDF
  viewer, but there is no export to Markdown/PDF, no "download all my data" and no
  streaming resumable conversation export.
- **Citation viewer is page-level.** The built-in PDF.js viewer opens the cited page and
  shows the exact quote, but it does not draw a pixel-accurate bounding-box highlight over
  the text in the PDF page canvas.

## 2. Answering quality and verification

- **Exact-quote verification proves provenance, not entailment.** A quote must appear on
  the cited page (whitespace-normalised) and numeric tokens are cross-checked, but a model
  that stitches a real sentence into a wrong claim, or blends facts from two pages/years,
  can still produce a `verified` answer. The evaluation set contains a known example (q24
  blends 1970 and 2008 flood relief efforts; every quotation verifies). Semantic entailment
  checking is not implemented.
- **Prompt injection is mitigated, not eliminated.** Passages are framed as untrusted
  evidence after the system rules, and claims not present on the cited page fail
  verification. A document can still contain a real sentence that is misleading, and a
  model can be influenced in tone or selection by injected text. Tests assert prompt
  ordering, rejection of unquoted injected claims and cross-user citation rejection; they
  do not prove a 4B model never follows instructions embedded in a PDF.
- **Small local model.** The default `qwen3.5:4b` via Ollama runs on CPU in the verified
  setup: answers take seconds to tens of seconds and reasoning quality is modest. Larger
  models or a hosted provider can be configured (`LLM_MODEL`, `LLM_PROVIDER`) but were not
  live-evaluated here.
- **Single-answer flow.** One answer is generated (with one verification retry) per
  question. There is no tool use, no multi-step planning, no cross-document synthesis
  guarantee, no follow-up query rewriting beyond the migrated condense path, and no
  confidence score beyond `verified` / `unverified` / `not_found`.
- **Retrieval defaults are not tuned for every corpus.** Top-5, RRF weights, candidate
  depth and the optional reranker are configuration values measured only on the synthetic
  evaluation set; the BM25 gate floor defaults to 0 ("let verification decide").
- **Answer cache.** Only verified answers are cached, inside the user's workspace, keyed
  on question, index/model/prompt version, selected document ids and page-text
  fingerprints; ingestion or deletion clears the workspace cache. If you need strict answer
  freshness, disable it with `RAG_CACHE_ENABLED=false`.

## 3. Evaluation limits

- The evaluation dataset is 12 short self-authored synthetic documents and 40 questions
  (37 answerable, 3 unanswerable). Answer metrics saturated (1.000), so they are a
  regression baseline, not a quality claim. Retrieval MRR is the only metric that clearly
  separates configurations, and recall@5 saturates.
- No LLM-as-judge or Ragas metrics were run: the prompt allowed them "where
  appropriate", and the exact-quote verifier plus string/fact checks were preferred as
  deterministic, reproducible measures. This means helpfulness and answer fluency are not
  scored.
- One embedding model, one reranker, one LLM, one machine, one run; no confidence
  intervals, no human inter-rater agreement, no external corpus.
- The evaluation runner uses Qdrant in-memory mode (same filter logic as server mode, but
  no network serialization). Server mode was exercised separately in the Compose smoke,
  not in the benchmark numbers.
- Latency figures are wall-clock on one laptop and vary with hardware and model load.

## 4. Security and tenancy

- **Isolation is verified at three layers** (API unit tests, engine security tests, live
  two-user smoke), but it is application-enforced: MongoDB queries use `owner`, workspace
  paths use validated `user_id`, and Qdrant filters use `user_id`/`document_id`. There is
  no database row-level security or separate database per tenant. A logic bug in a new
  query could reintroduce a leak; keep the isolation tests mandatory.
- **Rate limiting is in-process memory** (express-rate-limit default store). With multiple
  API replicas, effective limits are per replica. There is no WAF, bot protection or
  account lockout beyond the auth rate limit.
- **No 2FA, no session list/revoke-all, no device management.** Sessions are server-side
  with a 7-day default TTL and logout deletes the current session only.
- **Best-effort cleanup on delete.** If the engine or storage backend is unreachable when
  a document or account is deleted, the local cleanup proceeds and the failure is logged;
  orphaned workspace files/vectors may remain (never readable by other users). There is no
  background reaper for orphans.
- **CSRF model.** CSRF token is returned by `/auth/register`, `/auth/login`, `/auth/session`
  and `/auth/me`, and rotated on the two session reads; clients must keep the latest token.
  There is no double-submit cookie fallback; non-browser clients must follow the same
  header contract.
- **No field-level encryption.** Data at rest relies on the host/volume/database
  encryption; internal traffic between containers is plain HTTP over the private Compose
  network (use TLS/private networking in a real deployment).
- **Logs** avoid passwords, tokens, cookies and full document text, but request metadata
  (ids, timings, error messages) is logged. There is no log redaction audit, retention
  policy or SIEM integration.
- **No compliance certification** (GDPR/CCPA/HIPAA/SOC 2). See `docs/privacy.md`.

## 5. Deployment and operations

- **Verified locally only.** The Compose stack was built and exercised end to end on a
  Windows 11 machine with Docker Desktop (CPU-only Ollama), including restart persistence.
  No public/cloud deployment, DNS, TLS or load balancer was performed.
- **R2 is not end-to-end.** The API has an S3-compatible R2 storage adapter
  (`STORAGE_DRIVER=r2`), but the RAG engine ingests PDFs from a local `STORAGE_ROOT`; there
  is no engine-side R2/S3 download. In Compose, local `pdf_storage` is used.
- **Hosted LLM provider is unit-tested only.** `LLM_PROVIDER=openai_compatible` is
  implemented and tested with mocked HTTP; it was not run against a live paid provider
  (no API key was provided). Likewise MongoDB Atlas, Qdrant Cloud and managed Redis are
  documented configuration, not exercised.
- **GPU not tested.** The Ollama Compose service has a commented GPU reservation, but all
  runs here used CPU inference.
- **CI authored, not executed on GitHub.** `.github/workflows/ci.yml` is validated by
  inspection and local equivalent commands, not by a GitHub Actions run (no push was
  authorized).
- **Observability is logs only.** Structured logs cover request ids, job ids, latencies,
  token usage and provider/verification failures. There are no metrics (Prometheus),
  traces (OpenTelemetry/Langfuse was optional and not integrated), dashboards or alerts.
- **Scaling.** The worker scales horizontally (`--scale worker=2`) sharing Redis and the
  PDF volume. The API is stateless apart from sessions in MongoDB but rate limits are
  per-process. `pdf_storage` is a single-host volume; multi-host needs shared storage.
- **Backups are manual.** No scheduled backup or restore automation is included; guidance
  is in `docs/deployment-guide.md` and has not been drilled.
- **No zero-downtime deploy or migrations framework.** Mongoose schemas evolve in code;
  there is no migration tool or blue/green procedure.
- **Engine dependencies include unused migrated packages.** `requirements.txt` still lists
  `redis` and `rq` from the earlier migration plan even though the worker is now Node
  BullMQ; they are unused at runtime and can be dropped in a cleanup.

## 6. Frontend

- Responsive layout and loading/empty/error states are implemented and browser-checked at
  desktop (1440×900) and mobile (390×844) viewports in Chromium; Safari/Firefox and
  physical devices were not tested.
- The browser journey was run manually via browser automation (upload, streaming verified
  answer, PDF viewer, desktop and mobile checks), not as a committed Playwright suite; the
  committed web tests are Vitest + Testing Library with mocked APIs.
- No offline/PWA support, dark-mode toggle, keyboard shortcut layer or accessibility
  audit (WCAG) was performed.
- Conversation history is not paginated; long histories load in one request (chat context
  itself uses the last 12 messages).

## 7. Future improvements (ordered by value)

1. **Entailment-aware verification**: add a second-stage NLI/claim check so a
   multi-page fact blend like q24 cannot pass as `verified`, while keeping exact-quote
   provenance as the hard requirement.
2. **Engine-side object storage**: presigned download or streaming from R2/S3 so
   `STORAGE_DRIVER=r2` works end to end without a shared volume; then multi-host deploy.
3. **Evaluation expansion**: larger, more diverse corpus (real public reports, scanned
   PDFs, multi-page answers, non-English), LLM-judge calibrated against human labels,
   repeated runs with confidence intervals, and retrieval-quality tracking over time.
4. **Observability**: OpenTelemetry traces for ingestion/chat, Prometheus metrics for
   latency/error rates/cache hit rate, dashboard, and optional Langfuse tracing for LLM
   calls.
5. **Playwright E2E suite** in CI with a seeded stack (mock LLM or tiny model) so the
   browser journey is continuously checked; plus accessibility and cross-browser passes.
6. **Production hardening**: Redis-backed rate-limit store, shared session/CSRF review,
   2FA and session management, password reset with email, TLS everywhere, secret manager
   integration, backup automation with restore drills, orphan reaper job.
7. **Grounding UX**: side-by-side answer/citation with sentence-to-source highlighting,
   confidence cues, explicit "not in your documents" explanations, and an admin panel for
   user/role/quota management.
8. **Ingestion breadth**: DOCX/PPTX/XLSX/HTML/URLs, better table/structure extraction,
   scanned-document OCR benchmark, incremental re-indexing on document updates.
9. **Retrieval tuning by measurement**: evaluate hybrid weights, reranker default and
   gate floor on the deployment's own corpus; document the chosen settings.
10. **Cleanup**: drop unused `redis`/`rq` from the engine requirements, pin remaining
    image tags, and add a license file.
