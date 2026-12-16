# RAGar API

Express 5 + TypeScript. JSON over HTTP, cookie sessions, CSRF on every mutating request.
The RAG engine is a private service; the browser never talks to it.

- Base URL (development): `http://localhost:4000/api`
- Health: `GET /api/health` (public)
- All other routes require a session cookie unless noted.
- Requests and responses are JSON except `GET /documents/:id/file` (PDF) and
  `POST /conversations/:id/messages/stream` (server-sent events).

## Authentication

Sessions are server-side. The cookie holds a random 256-bit token; MongoDB stores only its
HMAC-SHA256 under `SESSION_SECRET`. Logging out deletes the session row.

```
Set-Cookie: ragar_session=<opaque token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800
```

`Secure` is added when `COOKIE_SECURE=true`, which production mode enforces. There is no
`Authorization: Bearer` path for browsers; the API is same-origin (or an allowed CORS
origin with credentials).

### CSRF

Every `POST`, `PATCH` and `DELETE` requires the header

```
X-CSRF-Token: <token>
```

The token is returned by `POST /auth/register`, `POST /auth/login`, `GET /auth/session` and
`GET /auth/me`. Both session reads **rotate** the token, so a client must store the value
from the latest response. A missing or stale token is `403` with
`error.code = "forbidden"`; it is not a 401, because the session itself is valid.

### Session endpoints

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/auth/session` | — | `200 { user: null }` when signed out, else `{ user, csrfToken }` |
| POST | `/auth/register` | `{ email, password, name }` | `201 { user, csrfToken }` |
| POST | `/auth/login` | `{ email, password }` | `200 { user, csrfToken }` |
| POST | `/auth/logout` | — | `204` |
| GET | `/auth/me` | — | `200 { user, csrfToken }` |
| DELETE | `/account` | `{ password }` | `204`; permanently deletes the account and all owned data |

`GET /auth/session` is the public session probe the web client uses on load: without a
valid session it answers `200 { "user": null }`, so signed-out pages do not produce a
console 401. With a session it returns the user and a rotated `csrfToken`. `GET /auth/me`
requires a session and returns `401 unauthorized` when signed out.

`user` is `{ id, email, name, role }`. Password rules: 10–200 characters, at least one
letter and one digit. An unknown email and a wrong password return the same `401` message.
Registration on an existing email returns `409`.

`DELETE /account` requires the CSRF header and the caller's current password (a wrong
password is `400 invalid_request` and changes nothing). On success it removes the caller's
engine workspace data, stored PDFs, documents, conversations, messages, processing jobs,
usage records, sessions and user row, then clears the session cookie. Deletion of the
engine/index side is attempted per document and failures are logged rather than blocking
the account deletion.

```bash
curl -i -c cookies.txt -H 'content-type: application/json' \
  -d '{"email":"alice@example.com","password":"Password12345","name":"Alice"}' \
  http://localhost:4000/api/auth/register
```

## Errors

One envelope for every failure:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "Request validation failed",
    "details": [{ "path": "password", "message": "Use at least 10 characters" }]
  }
}
```

| Status | Code | When |
|---|---|---|
| 400 | `invalid_request` | Zod validation failed, malformed id, document not owned by the caller |
| 401 | `unauthorized` | No session, expired session, or bad credentials |
| 403 | `forbidden` | Missing/invalid CSRF token, disallowed CORS origin, non-admin on `/admin` |
| 404 | `not_found` | The resource does not exist **or belongs to another user** |
| 409 | `conflict` | Duplicate email, no ready documents in a conversation |
| 413 | `payload_too_large` | Upload above `UPLOAD_MAX_BYTES` (uploads, M4) |
| 502 | `upstream_error` | RAG engine unreachable or failed |
| 503 | `queue_unavailable` | Upload accepted but the processing queue is down; the upload is rolled back |
| 503 | `unavailable` | Health check cannot reach MongoDB |

Ownership failures deliberately return `404`, not `403`, so an attacker cannot probe which
ids exist.

## Documents

| Method | Path | Notes |
|---|---|---|
| POST | `/documents` | multipart upload, field `file`; `202 { document, jobId, processing }` |
| GET | `/documents` | `{ documents: [...] }`, newest first, caller only |
| GET | `/documents/:id` | `{ document }` |
| GET | `/documents/:id/file` | `application/pdf`, `Content-Disposition: inline`, `Cache-Control: private, no-store` |
| DELETE | `/documents/:id` | `204`; also removes engine vectors and conversation references |

### Upload

```bash
curl -b cookies.txt -H "x-csrf-token: $CSRF" \
  -F "file=@Flood_Damage_East_Rapti_1970.pdf;type=application/pdf" \
  http://localhost:4000/api/documents
```

Accepted when: the name ends in `.pdf` (case-insensitive), the body starts with `%PDF-`,
the body contains `%%EOF` in its last 4 KB, the file is at most `UPLOAD_MAX_BYTES`, and the
account is under `DOCUMENT_QUOTA` documents and `STORAGE_QUOTA_BYTES`. Validations run
before anything is stored; the engine's parser is the final authority and marks the document
`failed` if the structure is a lie.

SHA-256 is computed over the bytes. Re-uploading the same bytes for the same user is
`409`; the same file may exist for two different users. Names are reduced to a basename and
control characters are stripped, so a `filename` cannot escape the storage directory.

The response is `202`, not `201`: the bytes are stored and a job is queued, but no text has
been indexed yet. If Redis is unreachable the API deletes the stored file and the document
row and answers `503 queue_unavailable`, so a retry is safe.

```json
{
  "document": { "_id": "…", "status": "pending", "pageCount": 0, "chunkCount": 0, "…": "…" },
  "jobId": "…",
  "processing": true
}
```

Document shape:

```json
{
  "_id": "6650f1c2a4b8c9d1e2f3a4b5",
  "id": "6650f1c2a4b8c9d1e2f3a4b5",
  "name": "Flood_Damage_East_Rapti_1970.pdf",
  "size": 184320,
  "sha256": "…64 hex characters…",
  "pageCount": 3,
  "chunkCount": 11,
  "status": "ready",
  "error": "",
  "indexedAt": "2026-12-16T10:20:00.000Z",
  "createdAt": "2026-12-16T10:19:58.000Z",
  "updatedAt": "2026-12-16T10:20:00.000Z"
}
```

`status` moves `pending → processing → ready | failed`. Processing is asynchronous: the
API queues a BullMQ job, a separate worker calls the RAG engine and updates the row. A
client polls `GET /documents` (or `GET /documents/:id`) and stops when no document is
`pending`/`processing`. `failed` carries a human-readable `error`; re-uploading the same
bytes after a failure is still blocked by dedupe, so delete the failed document first.

## Conversations

A conversation is a saved scope: `allDocuments: true` uses every ready document the caller
owns, otherwise `documentIds` is the fixed selection. Attaching a document id that the
caller does not own fails with `400` — it is never silently dropped, because dropping ids
would widen the scope.

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/conversations` | — | `{ conversations }`, newest activity first |
| POST | `/conversations` | `{ title?, documentIds? }` | `201 { conversation }` |
| GET | `/conversations/:id` | — | `{ conversation }` |
| PATCH | `/conversations/:id` | `{ title?, documentIds? }` | `{ conversation }` |
| DELETE | `/conversations/:id` | — | `204`, messages deleted too |
| GET | `/conversations/:id/messages` | — | `{ messages }`, oldest first |

Message shape:

```json
{
  "_id": "…",
  "role": "assistant",
  "content": "The 24-hour rainfall depth at Tistung was 540 mm [1].",
  "status": "verified",
  "citations": [
    {
      "n": 1,
      "documentId": "6650f1c2a4b8c9d1e2f3a4b5",
      "documentName": "Flood_Damage_East_Rapti_1970.pdf",
      "page": 1,
      "quote": "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970.",
      "verified": true
    }
  ],
  "usage": { "prompt_tokens": 1200, "completion_tokens": 80 },
  "timings": { "total": 8100, "retrieval": 25, "model_wait": 7900 },
  "createdAt": "…",
  "updatedAt": "…"
}
```

`status` is `verified`, `unverified` (some citation failed the exact-quote check),
`not_found`, or `greeting`. A citation whose `documentId` is absent failed the API's own
scope check or was not verified; only `verified: true` claims provenance.

## Asking a question

`POST /conversations/:id/messages` — one request, one JSON answer (used for scripts and
tests):

```json
{ "question": "What was the 24-hour rainfall depth at Tistung?" }
```

Response `201`:

```json
{
  "conversation": { "…": "with an updated title and lastMessageAt" },
  "userMessage":   { "role": "user", "content": "…" },
  "assistantMessage": { "role": "assistant", "status": "verified", "citations": ["…"] }
}
```

If the conversation has no ready documents the API returns `409` without calling the
engine.

### Streaming

`POST /conversations/:id/messages/stream` returns `text/event-stream`. Same body, same
CSRF header. `EventSource` cannot send headers, so use `fetch` and read the body stream.

```
event: start
data: {"conversationId":"6650…"}

event: token
data: {"text":"The 24-hour "}

event: token
data: {"text":"rainfall depth was 540 mm [1]."}

event: done
data: {"conversation":{…},"userMessage":{…},"assistantMessage":{…}}

event: error
data: {"message":"The document engine is unavailable"}
```

`done` carries the same persisted objects as the JSON endpoint, including citations.
`error` means nothing was persisted. Ownership and readiness are checked **before** the
stream opens, so `404`/`409` arrive as normal JSON with no event stream. A client that
disconnects mid-stream still gets the turn persisted server-side.

## Usage and admin

| Method | Path | Notes |
|---|---|---|
| GET | `/usage` | `{ usage: { requests, promptTokens, completionTokens }, recent }` for the caller |
| GET | `/admin/stats` | Global counts and totals; `403` unless `user.role === "admin"` |

`recent` entries are `{ id, kind, model, promptTokens, completionTokens, createdAt }` —
no owner or internal fields are exposed. `admin/stats` returns
`{ stats: { users, documents, conversations, messages, usage } }`.

## Health

`GET /api/health` is public and never touches user data.

```json
{
  "ok": true,
  "service": "ragar-api",
  "database": "connected",
  "rag": { "ok": true, "detail": { "service": "ragar-rag-engine", "…": "…" } },
  "time": "2026-12-16T10:27:04.816Z"
}
```

`ok` reflects MongoDB only. `rag.ok` is reported separately so a degraded engine does not
make the API look dead; chat endpoints return `502` while it is down. The endpoint answers
`503` when MongoDB is disconnected.

## Rate limits

Standard `RateLimit-*` headers (`draft-7`) are returned.

| Scope | Window | Limit |
|---|---|---|
| `/api/*` | 60 s | `RATE_LIMIT_MAX` (default 120) |
| `/api/auth/*` | 15 min | 30 |
| Message send/stream | 60 s | `CHAT_RATE_LIMIT_MAX` (default 20) |

Limits are disabled when `NODE_ENV=test`.

## Security notes

- Helmet defaults, `x-powered-by` disabled, JSON bodies capped at 1 MB.
- CORS only allows origins in `CORS_ORIGINS` and sends credentials.
- Cookies are `HttpOnly`, `SameSite` configurable via `COOKIE_SAME_SITE` (`Lax` default,
  `None` only with `COOKIE_SECURE=true`), and `Secure` in production.
- PDFs are served with `X-Content-Type-Options: nosniff` and `private, no-store`.
- Storage paths are resolved and checked against `STORAGE_ROOT`; a key that escapes the
  root is rejected before any file system call.
- The RAG service token is sent only from the API process, never to the browser.
- Engine citations naming a document outside the conversation are stripped and marked
  unverified before persistence.
