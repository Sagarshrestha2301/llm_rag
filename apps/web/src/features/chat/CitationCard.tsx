import { BadgeCheck, FileText, ShieldAlert } from "lucide-react";
import { Badge } from "../../components/ui/card";
import { useCitationViewer } from "../pdf/CitationViewer";
import type { Citation } from "../../types";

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
    <div className="flex w-full items-start gap-2 text-left">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[10px] font-semibold text-white">
        {citation.n ?? "•"}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1 text-xs font-semibold text-slate-800">
            <FileText className="h-3.5 w-3.5 text-slate-500" />
            {citation.documentName || "Unknown document"}
          </span>
          <span className="text-xs text-slate-500">Page {citation.page ?? "?"}</span>
          {verified ? (
            <Badge tone="green" className="gap-1">
              <BadgeCheck className="h-3 w-3" /> Verified
            </Badge>
          ) : (
            <Badge tone="amber" className="gap-1">
              <ShieldAlert className="h-3 w-3" /> Unverified
            </Badge>
          )}
        </div>
        {citation.quote && (
          <p className="mt-1.5 border-l-2 border-slate-200 pl-2 text-xs italic leading-relaxed text-slate-600">
            “{citation.quote}”
          </p>
        )}
        {canOpen && <span className="mt-1.5 block text-[11px] font-medium text-indigo-600">Open page →</span>}
        {!canOpen && (
          <span className="mt-1.5 block text-[11px] text-slate-400">Source could not be resolved</span>
        )}
      </div>
    </div>
  );

  if (!canOpen) {
    return <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">{body}</div>;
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
      className={`block w-full rounded-lg border p-3 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 ${
        verified ? "border-slate-200 bg-white" : "border-amber-200 bg-amber-50/40"
      }`}
      aria-label={`Open ${citation.documentName} page ${citation.page} in PDF viewer`}
    >
      {body}
    </button>
  );
}
