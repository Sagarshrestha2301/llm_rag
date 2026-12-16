import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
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
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        {selected.length === 0
          ? "Using all ready documents."
          : `Using ${selected.length} selected ${selected.length === 1 ? "document" : "documents"}.`}
      </p>
      {ready.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-3 text-xs text-slate-500">
          No ready documents yet. Upload a PDF and wait for processing to finish.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {ready.map((doc) => {
            const checked = selected.includes(doc.id);
            return (
              <li key={doc.id}>
                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2.5 text-sm hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(doc.id)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-800">{doc.name}</span>
                    <span className="text-xs text-slate-500">{doc.pageCount} pages</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {showApply && onApply && (
        <Button
          size="sm"
          disabled={!dirty || applying}
          loading={applying}
          onClick={() => onApply(selected)}
        >
          <Check className="h-3.5 w-3.5" /> Apply selection
        </Button>
      )}
      {selected.length > 0 && (
        <Badge tone="indigo">{selected.length} selected</Badge>
      )}
    </div>
  );
}
