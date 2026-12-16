# ADR 0001 — One repository, three runtimes

Status: accepted (2026-12-16)

## Context

The product is a React client, an Express API and a Python RAG engine. They share a
domain model (users, documents, citations) and change together. The source RAG project
already lived in one directory and was easy to run locally.

## Decision

Use a single repository with `apps/web`, `apps/api` and `services/rag-engine`. Each
runtime keeps its own dependency manifest and Dockerfile; they are not merged into one
polyglot build.

## Consequences

- One commit can change a contract and all of its callers.
- A single `compose.yaml` starts the whole system, which is what a reviewer will try first.
- The Python service must be installable on its own (`services/rag-engine/pyproject.toml`)
  so the engine never depends on Node tooling.
- No shared code package across TypeScript and Python; the contract is HTTP plus the
  schemas in `app/api/schemas.py` and `apps/api/src/schemas/`.
