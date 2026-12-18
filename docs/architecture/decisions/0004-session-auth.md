# ADR 0004 — Cookie sessions for the browser, bearer token between services

Status: accepted (2026-12-16)

## Context

The RAG engine must never trust a browser. The public API must not put a long-lived token
in `localStorage`, where any script can read it.

## Decision

- The browser authenticates with a server-side session identified by an HTTP-only,
  `SameSite=Lax` cookie. Passwords are hashed with Argon2/bcrypt, never stored reversibly.
- State-changing requests require a CSRF token tied to the session.
- Express calls the RAG engine with `Authorization: Bearer <RAG_SERVICE_TOKEN>` over a
  private network. The token is compared with `secrets.compare_digest` in Python.
- The engine receives `user_id` only from Express, and still validates it against the
  workspace identifier rules and confines every file path to `STORAGE_ROOT`.

## Consequences

- The browser cannot reach the engine or the LLM provider directly.
- The service token is a deployment secret; `.env.example` ships a placeholder and
  `docs/deployment-guide.md` lists rotation.
- `/internal/health` and `/internal/ready` also require the service token (2026 hardening); probes and the API send the `Authorization: Bearer <RAG_SERVICE_TOKEN>` header. They were previously unauthenticated so orchestrators could probe
  them, but they expose only configuration names, never data or secrets.
