# ADR 0007 - Background document processing

Status: accepted (2026-12-16)

## Context

Parsing, chunking, embedding and vector upserts take seconds to minutes and load a local
model. Doing that inside the upload request would tie up an Express worker, time out behind
proxies, and leave no retry path when the engine or model is briefly unavailable. The
original prototype required Redis + Python RQ; this repository already runs a Node API.

## Decision

The API stores the PDF and a `Document` row with `status: pending`, then enqueues a job.
A separate worker process runs ingestion.

- **Queue**: BullMQ on Redis. Durable, retried with exponential backoff (2 attempts),
  completed/failed jobs capped so Redis cannot grow without bound.
- **Worker**: `apps/api/src/worker.ts`, started with `npm run worker`. It claims a job,
  marks the document `processing`, calls `POST /internal/documents/process`, then writes
  `ready` with page/chunk counts or `failed` with a truncated error, and rethrows so BullMQ
  records the attempt.
- **Idempotency**: an already-`ready` document is skipped; a document deleted mid-flight is
  not resurrected - the worker deletes what it just indexed and returns.
- **Driver switch**: `QUEUE_DRIVER=inline` runs the same processor after the response in the
  API process. It is the default for development and tests so no Redis is required, and it
  is explicitly **not** durable. Production uses `redis`.

Rejected alternatives:

- **Python RQ**: would move the job producer into the Python service, but the API owns
  storage, ownership and status; splitting the queue across two languages adds a second
  worker image and cross-language job schema for no benefit here.
- **`setImmediate` only**: loses jobs on restart, no retry, no visibility.
- **Awaiting ingestion in the request**: violates the non-blocking requirement and makes
  upload latency depend on model load time.

## Consequences

- Two processes to run in development (`npm run dev`, `npm run worker` plus Redis) when
  `QUEUE_DRIVER=redis`; one process with `inline`.
- Upload returns `202`; clients must poll document status.
- If Redis is down at upload time the API rolls the upload back and returns
  `503 queue_unavailable` rather than accepting work no one will do.
- Queue metrics and retries are Redis's responsibility; no admin UI for jobs yet.
