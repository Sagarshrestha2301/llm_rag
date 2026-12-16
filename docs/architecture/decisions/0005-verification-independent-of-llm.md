# ADR 0005 — Verification is deterministic code, never the model

Status: accepted (2026-12-16)

## Context

The source project's strongest property was an independent verifier: the LLM never decides
whether its own quotation is real. It checks the cited file, page, exact quotation,
numbers and list shape against extracted page text.

## Decision

Keep the verifier, and make its page reader an injected dependency:

```python
verify.verify_answer(text, passages, check_page=workspace_page_reader)
```

The default reader raises `RuntimeError`. It is not allowed to fall back to a global
corpus, because that would let a quotation from one tenant's page verify another tenant's
citation.

`status` is derived from the verdict:

| Verdict | Status | Shown as grounded |
|---|---|---|
| exact refusal line | `not_found` | no (no answer claimed) |
| all quotes and numbers verified | `verified` | yes |
| anything else | `unverified` | no; problems are returned |

One retry is attempted with the verification problems appended. A second failure is
returned unverified and is never written to the cache.

## Consequences

- A model that hallucinates a plausible quotation cannot produce a `verified` answer.
- Verification needs the page text to be available at answer time, which is why pages are
  stored per workspace.
- Answers are capped at a few sentences; a long answer multiplies the number of claims that
  must all verify.
