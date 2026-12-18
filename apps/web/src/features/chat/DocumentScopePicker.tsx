import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/card";
import type { DocumentRecord } from "../../types";

interface Props {
  documents: DocumentRecord[];
  selectedIds: string[];
  onApply?: (ids: string[]) => void;
  applying?: boolean;
  showApply?: boolean;
}

/**
 * Narrow the conversation to specific ready documents. An empty selection means "all ready
 * documents", which is the API's `allDocuments` scope.
 */
export function DocumentScopePicker({ documents, selectedIds, onApply, applying, showApply = true }: Props) {
  const ready = documents.filter((doc) => doc.status === "ready");
  const [selected, setSelected] = useState<string[]>(selectedIds);

  useEffect(() => {
    setSelected(selectedIds);
  }, [selectedIds]);

  const toggle = (id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
  };

  const dirty = [...selected].sort().join(",") !== [...selectedIds].sort().join(",");

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-fg-muted">
        {selected.length === 0
          ? "Using all ready documents."
          : `Using ${selected.length} selected ${selected.length === 1 ? "document" : "documents"}.`}
      </p>
      {ready.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong p-3 text-xs text-fg-muted">
          No ready documents yet. Upload a PDF and wait for processing to finish.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {ready.map((doc) => {
            const checked = selected.includes(doc.id);
            return (
              <li key={doc.id}>
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line p-2.5 text-sm transition-colors hover:bg-surface has-[:checked]:border-accent-soft-line has-[:checked]:bg-accent-soft/60">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(doc.id)}
                    className="mt-0.5 h-4 w-4 rounded border-line-strong accent-tide-600 dark:accent-tide-300"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-fg">{doc.name}</span>
                    <span className="text-xs text-fg-subtle">{doc.pageCount} pages</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {showApply && onApply && (
          <Button size="sm" disabled={!dirty || applying} loading={applying} onClick={() => onApply(selected)}>
            <Check className="h-3.5 w-3.5" aria-hidden="true" /> Apply selection
          </Button>
        )}
        {selected.length > 0 && <Badge tone="accent">{selected.length} selected</Badge>}
      </div>
    </div>
  );
}
