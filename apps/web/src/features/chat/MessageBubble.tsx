import { BadgeCheck, Check, Copy, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { RagarMark } from "../../components/brand/Brand";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/card";
import type { Message } from "../../types";
import { CitationCard } from "./CitationCard";

export function MessageBubble({ message }: { message: Message }) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === "user";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard permission denied: no state change
    }
  };

  const citations = message.citations ?? [];

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-abyss-900 px-4 py-2.5 text-sm leading-relaxed text-ink-50">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div
        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-abyss-900 text-tide-300"
        aria-hidden="true"
      >
        <RagarMark className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="rounded-2xl rounded-tl-md border border-ink-200 bg-white px-4 py-3 text-[15px] leading-relaxed text-ink-900">
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {message.status === "verified" && (
            <Badge
              tone="success"
              className="gap-1"
              title="The quoted words were found on the cited page. This checks where the words come from, not that the whole answer is correct."
            >
              <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Quotations matched to page
            </Badge>
          )}
          {message.status === "unverified" && (
            <Badge
              tone="warning"
              className="gap-1"
              title="The quotation could not be confirmed on the cited page. Treat this answer as unconfirmed."
            >
              <ShieldAlert className="h-3 w-3" aria-hidden="true" /> Quotation not confirmed
            </Badge>
          )}
          {message.status === "not_found" && <Badge tone="warning">Not found in your documents</Badge>}
          <Button size="sm" variant="ghost" onClick={() => void copy()} aria-label="Copy answer">
            {copied ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>

        {citations.length > 0 && (
          <div className="space-y-2" aria-label="Citations">
            {citations.map((citation, index) => (
              <CitationCard key={`${citation.n ?? index}-${citation.documentId ?? "x"}`} citation={citation} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
