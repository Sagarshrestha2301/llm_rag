"""The "not found" gate: a retrieval floor, and the model's own refusal.

The gate is a cost guard, not the safety mechanism. Verification (ADR 0005) is what
prevents an unsupported claim from being reported as grounded.

`FLOOR` is a BM25 score, and BM25 scores are corpus-dependent: the source project
calibrated 15 on a 97-document corpus where a good page match scored in the tens. On a
small personal workspace a perfect match can score around 2, so the default here is 0
("let the model and the verifier decide"). A deployment that wants to skip the model on
weak lexical retrieval must derive its own floor from a measured evaluation.

Two steps at different times:

- `pre_ask(passages)` -- before the model: refuse, or say the model decides.
- `resolve(verdict)` -- after the model, from the verifier's verdict alone: the exact
  refusal line is "not found", a verified answer is an answer, and a failed check is
  `unverified`. A model that drifted is never reported as a corpus that was silent.
"""

from __future__ import annotations

FLOOR = 0.0


def top_score(passages: list[dict]) -> float:
    """Highest BM25 score among the retrieved pages, 0.0 when nothing was retrieved."""
    return max((float(p.get("score") or 0.0) for p in passages), default=0.0)


def pre_ask(passages: list[dict], floor: float = FLOOR) -> dict:
    """Refuse on the floor, or hand the decision to the model.

    `refused` is the only thing the caller must branch on; `decision` is filled in so a
    refusal record reads like an answered one.
    """
    top = top_score(passages)
    result = {"floor": floor, "top": round(top, 2), "refused": True,
              "decision": "not_found", "reason": ""}

    if not passages:
        result["reason"] = "retrieval returned no page above zero"
    elif top < floor:
        result["reason"] = f"best passage scored {top:.1f}, below the floor of {floor:.0f}"
    else:
        result.update(refused=False, decision="answer",
                      reason=f"best passage scored {top:.1f}, so the model decides")
    return result


def resolve(verdict: dict) -> dict:
    """What the model's answer means, from its verification verdict alone."""
    if verdict.get("said_not_found"):
        form = verdict.get("refusal_form")
        if form == "exact_line_with_prose":
            reason = ("the model refused in its own words, then wrote the prompt's exact "
                      "line and cited no page (Step 15)")
        elif form == "list_then_line":
            reason = ("the model wrote one list item and then the prompt's exact line, so "
                      "it refused rather than answered (Step 29)")
        else:
            reason = "the model refused: the passages do not answer the question"
        return {"decision": "not_found", "reason": reason, "refusal_form": form}

    if verdict.get("ok"):
        return {"decision": "answer",
                "reason": "every quotation was found on the page it cites"}

    problems = "; ".join(verdict.get("problems") or [])[:300]
    return {"decision": "unverified",
            "reason": f"the answer's quotations could not be verified: {problems}"}
