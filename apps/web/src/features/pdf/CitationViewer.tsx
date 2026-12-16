import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { CitationViewerSheet } from "./CitationViewerSheet";

export interface CitationTarget {
  documentId: string;
  documentName: string;
  page: number;
  quote?: string;
}

interface CitationViewerContextValue {
  openCitation: (target: CitationTarget) => void;
}

const CitationViewerContext = createContext<CitationViewerContextValue | null>(null);

export function CitationViewerProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<CitationTarget | null>(null);
  const [open, setOpen] = useState(false);

  const openCitation = useCallback((next: CitationTarget) => {
    setTarget(next);
    setOpen(true);
  }, []);

  const value = useMemo(() => ({ openCitation }), [openCitation]);
  const close = useCallback(() => setOpen(false), []);

  return (
    <CitationViewerContext.Provider value={value}>
      {children}
      {target && (
        <CitationViewerSheet
          open={open}
          onClose={close}
          documentId={target.documentId}
          documentName={target.documentName}
          initialPage={target.page}
          quote={target.quote}
        />
      )}
    </CitationViewerContext.Provider>
  );
}

export function useCitationViewer(): CitationViewerContextValue {
  const context = useContext(CitationViewerContext);
  if (!context) {
    throw new Error("useCitationViewer must be used inside CitationViewerProvider");
  }
  return context;
}
