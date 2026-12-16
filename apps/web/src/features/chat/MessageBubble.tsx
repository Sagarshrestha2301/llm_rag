import { Bot, Check, Copy, ShieldAlert, User } from "lucide-react";
import { useState } from "react";
import { Badge } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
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
      // clipboard permission denied — no state change
    }
  };

  const citations = message.citations ?? [];

  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          isUser ? "bg-slate-900 text-white" : "bg-indigo-100 text-indigo-700"
        }`}
        aria-hidden="true"
      >
        {isUser ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>

      <div className={`min-w-0 max-w-[85%] space-y-2 ${isUser ? "items-end" : ""}`}>
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
            isUser
              ? "rounded-tr-sm bg-slate-900 text-white"
              : "rounded-tl-sm border border-slate-200 bg-white text-slate-800"
          }`}
        >
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        </div>

        {!isUser && (
          <div className="flex flex-wrap items-center gap-2">
            {message.status === "verified" && <Badge tone="green">Citations verified</Badge>}
            {message.status === "unverified" && (
              <Badge tone="amber" className="gap-1">
                <ShieldAlert className="h-3 w-3" /> Citation check failed
              </Badge>
            )}
            {message.status === "not_found" && <Badge tone="amber">Not found in your documents</Badge>}
            <Button size="sm" variant="ghost" onClick={() => void copy()} aria-label="Copy answer">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        )}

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
