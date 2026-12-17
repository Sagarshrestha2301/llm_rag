import { ArrowUpRight, BadgeCheck, FileText, ShieldAlert } from "lucide-react";
import { Badge } from "../../components/ui/card";
import { cn } from "../../lib/utils";
import type { Citation } from "../../types";
import { useCitationViewer } from "../pdf/CitationViewer";

/**
 * A citation chip. Clicking opens the authenticated PDF viewer at the cited page. Only
 * `verified: true` (exact quotation found on that page by the backend verifier) is styled
 * as grounded; anything else is explicitly marked unverified.
 */
export function CitationCard({ citation }: { citation: Citation }) {
  const { openCitation } = useCitationViewer();
  const canOpen = Boolean(citation.documentId);
  const verified = Boolean(citation.verified) && canOpen;

  const body = (
    <div className="flex w-full items-start gap-2.5 text-left">
      <span
        className={cn(
          "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[5px] font-mono text-[11px] font-semibold",
          verified
            ? "bg-brass-100 text-ink-900 ring-1 ring-brass-300"
            : "bg-ink-100 text-ink-700 ring-1 ring-ink-200",
        )}
        aria-hidden="true"
      >
        {citation.n ?? "•"}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-900">
            <FileText className="h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
            <span className="truncate">{citation.documentName || "Unknown document"}</span>
          </span>
          <span className="font-mono text-[11px] text-ink-600">Page {citation.page ?? "?"}</span>
          {verified ? (
            <Badge
              tone="success"
              className="gap-1"
              title="This quotation was found on the cited page."
            >
              <BadgeCheck className="h-3 w-3" aria-hidden="true" /> Quote found on page
            </Badge>
          ) : (
            <Badge
              tone="warning"
              className="gap-1"
              title="This quotation could not be confirmed on the cited page."
            >
              <ShieldAlert className="h-3 w-3" aria-hidden="true" /> Quote not confirmed
            </Badge>
          )}
        </div>
        {citation.quote && (
          <p className="mt-2 border-l-2 border-brass-300 pl-3 text-[13px] leading-relaxed text-ink-700">
            “{citation.quote}”
          </p>
        )}
        {canOpen && (
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-tide-700">
            Open page <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
          </span>
        )}
        {!canOpen && (
          <span className="mt-2 block text-[11px] text-ink-500">Source could not be resolved</span>
        )}
      </div>
    </div>
  );

  if (!canOpen) {
    return <div className="rounded-lg border border-ink-200 bg-ink-50 p-3">{body}</div>;
  }
  return (
    <button
      type="button"
      onClick={() =>
        openCitation({
          documentId: citation.documentId as string,
          documentName: citation.documentName || "Document",
          page: citation.page ?? 1,
          quote: citation.quote,
        })
      }
      className={cn(
        "block w-full rounded-lg border p-3 text-left transition-[background-color,border-color] duration-150",
        verified
          ? "border-ink-200 bg-white hover:border-tide-300 hover:bg-tide-50/50"
          : "border-warn-100 bg-warn-50/50 hover:border-warn-600/40",
      )}
      aria-label={`Open ${citation.documentName} page ${citation.page} in PDF viewer`}
    >
      {body}
    </button>
  );
}
