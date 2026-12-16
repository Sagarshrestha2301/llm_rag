# Privacy and data handling

This document describes what DocuMind AI stores, where it goes, how users delete it and
what is **not** implemented. It is an engineering description, not a legal compliance
statement. DocuMind AI has not been assessed against GDPR, CCPA, HIPAA or any other
regulation, and no regulatory compliance is claimed.

## 1. What is stored and where

| Data | Location | Notes |
|---|---|---|
| Account: email, display name, bcrypt password hash, role | MongoDB `users` | Password never stored in plain text; unknown-email and wrong-password logins return the same error |
| Sessions: HMAC-SHA256 of the session token, CSRF token, expiry | MongoDB `sessions` | The raw cookie token is only in the browser; expired sessions are removed by a TTL index (`SESSION_TTL_DAYS`, default 7 days) |
| Uploaded PDF bytes | `STORAGE_ROOT` on local disk/volume (or Cloudflare R2 when `STORAGE_DRIVER=r2`) | Stored as `<userId>/<documentId>.pdf`; served only to the owner |
| Document metadata: name, size, SHA-256, status, page/chunk counts, storage key | MongoDB `documents` | Scoped by `owner` |
| Extracted page text, chunks, document metadata, verified-answer cache | `RAG_DATA_DIR/workspaces/<userId>/` | One directory per user; JSON/JSONL files |
| Vectors | Qdrant collection | Every point payload includes `user_id` and `document_id`; every query filters on `user_id` |
| Conversations, messages, answer text, citation quotes, token usage and timings | MongoDB `conversations`, `messages` | Scoped by `owner` |
| Processing jobs | MongoDB `processingjobs` (and Redis while queued) | Job id, document, status, error message |
| Usage records | MongoDB `usagerecords` | Request kind (`chat`/`ingest`), model, prompt/completion token counts; no document text |
| Operational logs | Process stdout/stderr (JSON via pino on the API; structured logs in the engine) | Request ids, job ids, latencies, failure categories. Passwords, tokens, cookies and full document contents are not logged |

The RAG engine is a private service. The API sends the authenticated `user_id` and the
storage key on the server side; the browser never talks to the engine or Qdrant and never
supplies a user id.

## 2. Where document content is sent

- **Local/default setup (`LLM_PROVIDER=ollama`):** retrieved passages and the question are
  sent only to the Ollama service on your machine or private Compose network. The embedding
  model runs locally (`sentence-transformers`). The only outbound network call is the
  optional model download from Hugging Face on first use (`EMBEDDING_PROVIDER=sentence-transformers`)
  if the model is not already cached.
- **Hosted LLM (`LLM_PROVIDER=openai_compatible`):** the question and the top retrieved
  passages (up to 5 by default, limited by `MAX_CONTEXT_CHARS`) are sent to the configured
  provider with `LLM_API_KEY`. Whatever that provider retains is outside DocuMind's control;
  review the provider's data policy before using confidential documents.
- **Cloudflare R2 (`STORAGE_DRIVER=r2`):** PDFs are written to the configured R2 bucket
  instead of local disk. The engine still needs a local copy to ingest; see the note in
  `docs/deployment-guide.md`.

## 3. Deletion behaviour

| Action | Removes | Verified in |
|---|---|---|
| Delete a document (`DELETE /api/documents/:id`) | Stored PDF, engine workspace files for that document, Qdrant vectors for that user/document, answer-cache entries, document row, references in the user's conversations | `documents.test.ts`, `processor.test.ts`, `smoke-isolation.mjs`, `test_security.py` (cross-user deletion) |
| Delete a conversation (`DELETE /api/conversations/:id`) | Conversation and its messages | `conversations.test.ts` |
| Delete an account (`DELETE /api/account`, body `{ password }`, CSRF header) | Engine workspace data and Qdrant vectors per document, stored PDFs, documents, conversations, messages, processing jobs, usage records, sessions and the user row; the session cookie is cleared | `account.test.ts` |
| Log out (`POST /api/auth/logout`) | The current session row and cookie | `auth.test.ts` |

Account deletion requires the current password. Engine and file cleanup are best-effort per
document: a failure is logged and does not block deleting the account, so an unreachable
engine or storage backend can leave orphaned workspace files or vectors behind. Those
orphans are keyed by an id that no longer has an account and are never returned to any
other user, but an operator should clean `RAG_DATA_DIR/workspaces/` and Qdrant points for
deleted user ids if deletion happened while the engine was down.

## 4. Retention

- Documents, conversations, messages, extracted text, vectors and usage records are kept
  until the user deletes them (or the account). There is no automatic expiry.
- Sessions expire after `SESSION_TTL_DAYS` (default 7) and are removed by MongoDB's TTL
  index.
- Uploads that were accepted but whose queue job failed remain visible as `failed`
  documents until the user deletes them.
- Logs are written to the container/host output; their retention depends on the host's log
  configuration. No log rotation or shipping is built in.
- Backups: the Compose stack does not schedule backups. If you enable backups (see
  `docs/deployment-guide.md`), deleted data may persist in older backups until those expire.

## 5. What is not implemented

- Data export / portability (no "download my data" feature).
- Self-service session management (listing or revoking other sessions).
- Audit logs of user activity.
- Field-level or application-level encryption at rest (deploy on encrypted disks/volumes
  and use TLS to MongoDB/Redis/Qdrant if needed).
- Configurable per-user retention policies.
- Email verification, password reset or account recovery.
- Compliance controls, certifications, DPAs or sub-processor agreements.

## 6. Operator guidance

- Treat `STORAGE_ROOT`, `RAG_DATA_DIR`, Qdrant, MongoDB, Redis volumes and backups as
  sensitive data.
- Keep the engine, Qdrant, Redis, MongoDB and Ollama on private networks; only the web
  proxy/API should be public, behind TLS with `COOKIE_SECURE=true`.
- Do not enable request-body logging that captures document text or credentials.
- If you configure a hosted LLM or R2, document that third-party processing for your users
  and review the provider's retention terms.
