import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "./button";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  side?: "right" | "bottom";
  children: ReactNode;
  className?: string;
}

/** Accessible slide-over panel (role=dialog, Escape to close, focus moves into the panel). */
export function Sheet({
  open,
  onClose,
  title,
  description,
  side = "right",
  children,
  className,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex">
      <button
        type="button"
        aria-label="Close panel"
        onClick={onClose}
        className="sheet-scrim absolute inset-0 bg-ink-950/50"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "sheet-panel relative z-10 flex flex-col bg-white shadow-sheet focus:outline-none",
          side === "right"
            ? "sheet-panel-right ml-auto h-full w-full max-w-3xl"
            : "mt-auto max-h-[85vh] w-full rounded-t-2xl",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-200 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold tracking-[-0.01em] text-ink-950">{title}</h2>
            {description && <p className="mt-0.5 truncate text-[13px] text-ink-500">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close" className="-mr-1 -mt-1">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="ragar-scroll min-h-0 flex-1 overflow-auto">{children}</div>
      </div>
    </div>
  );
}
