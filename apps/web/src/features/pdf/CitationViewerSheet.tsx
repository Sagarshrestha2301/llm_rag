import { ChevronLeft, ChevronRight, FileText, Quote } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Alert } from "../../components/ui/card";
import { Sheet } from "../../components/ui/sheet";
import { apiUrl, errorMessage } from "../../lib/api";
import { findQuoteHighlights, type HighlightRect, type PdfTextItem } from "./highlight";
import { loadPdfJs, PDF_WASM_URL } from "./pdfjs";

interface Props {
  open: boolean;
  onClose: () => void;
  documentId: string;
  documentName: string;
  initialPage: number;
  quote?: string;
}

/**
 * Authenticated PDF viewer built on PDF.js. The file comes from the session-protected
 * `/api/documents/:id/file` route as bytes. The browser never receives a filesystem path.
 */
export function CitationViewerSheet({ open, onClose, documentId, documentName, initialPage, quote }: Props) {
  const citedPage = Math.max(1, initialPage || 1);
  const [pageCount, setPageCount] = useState(0);
  const [pageNumber, setPageNumber] = useState(citedPage);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [highlights, setHighlights] = useState<HighlightRect[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const docRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const loadingTaskRef = useRef<any>(null);

  useEffect(() => {
    setPageNumber(citedPage);
  }, [citedPage, documentId]);

  // Load the document bytes once per opened document.
  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    setPageCount(0);
    docRef.current = null;
    loadingTaskRef.current = null;

    (async () => {
      try {
        const response = await fetch(apiUrl(`/api/documents/${documentId}/file`), {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error(
            response.status === 404 ? "This document is no longer available" : "Could not load the PDF",
          );
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        const pdfjs = await loadPdfJs();
        const task = pdfjs.getDocument({ data: bytes, wasmUrl: PDF_WASM_URL });
        loadingTaskRef.current = task;
        const doc = await task.promise;
        if (cancelled) {
          void task.destroy();
          return;
        }
        docRef.current = doc;
        setPageCount(doc.numPages);
        setLoading(false);
      } catch (loadError) {
        if (!cancelled) {
          setError(errorMessage(loadError));
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      // Destroying the loading task releases the document and its worker resources.
      void loadingTaskRef.current?.destroy?.();
      loadingTaskRef.current = null;
      docRef.current = null;
    };
  }, [open, documentId]);

  // Render the current page to canvas.
  useEffect(() => {
    if (loading || error || !docRef.current || !canvasRef.current) {
      return;
    }
    let cancelled = false;
    setHighlights([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let renderTask: any = null;
    (async () => {
      try {
        const pdfPage = await docRef.current.getPage(pageNumber);
        if (cancelled || !canvasRef.current) {
          return;
        }
        const containerWidth = viewerRef.current?.clientWidth ?? 720;
        const base = pdfPage.getViewport({ scale: 1 });
        const scale = Math.min(2, Math.max(0.8, (containerWidth - 32) / base.width));
        const viewport = pdfPage.getViewport({ scale });
        const canvas = canvasRef.current;
        const ratio = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext("2d");
        if (!context) {
          return;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        renderTask = pdfPage.render({ canvas, canvasContext: context, viewport });
        await renderTask.promise;
        if (cancelled || pageNumber !== citedPage || !quote) {
          return;
        }
        try {
          const content = await pdfPage.getTextContent();
          if (!cancelled) {
            setHighlights(
              findQuoteHighlights(content.items as PdfTextItem[], viewport, quote),
            );
          }
        } catch {
          if (!cancelled) {
            setHighlights([]);
          }
        }
      } catch (renderError) {
        if (!cancelled && (renderError as { name?: string }).name !== "RenderingCancelledException") {
          setError(errorMessage(renderError));
        }
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [loading, error, pageNumber, pageCount, quote, citedPage]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={documentName}
      description={`Page ${pageNumber}${pageCount ? ` of ${pageCount}` : ""}`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-5 py-2.5">
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPageNumber((value) => Math.max(1, value - 1))}
            disabled={loading || pageNumber <= 1}
            aria-label="Previous page"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Prev
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPageNumber((value) => Math.min(pageCount || value, value + 1))}
            disabled={loading || pageCount === 0 || pageNumber >= pageCount}
            aria-label="Next page"
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <span
          className="font-mono text-xs text-fg-muted tabular-nums"
          data-testid="pdf-page-indicator"
          aria-live="polite"
        >
          Page {pageNumber} of {pageCount || "…"}
        </span>
      </div>

      {quote && pageNumber === citedPage && (
        <div className="mx-5 mt-4 rounded-lg border border-brass-300 bg-brass-50 p-3.5 text-sm text-ink-900">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-ink-700">
            <Quote className="h-3.5 w-3.5 text-brass-600" aria-hidden="true" /> Cited passage · page {citedPage}
          </div>
          <p className="leading-relaxed">{quote}</p>
        </div>
      )}
      {quote && pageNumber !== citedPage && (
        <div className="mx-5 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs text-fg-muted">
          <span className="flex items-center gap-1.5">
            <Quote className="h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" />
            The cited passage is on page {citedPage}.
          </span>
          <Button variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => setPageNumber(citedPage)}>
            Go to cited page
          </Button>
        </div>
      )}

      <div ref={viewerRef} className="flex flex-col items-center gap-3 p-5">
        {loading && (
          <div role="status" className="flex flex-col items-center gap-3 py-16 text-sm text-fg-subtle">
            <div
              className="h-5 w-5 animate-spin rounded-full border-2 border-tide-600 border-t-transparent dark:border-tide-300 dark:border-t-transparent"
              aria-hidden="true"
            />
            Loading PDF…
          </div>
        )}
        {error && (
          <Alert className="w-full">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
            </div>
          </Alert>
        )}
        <div className="relative">
          <canvas
            ref={canvasRef}
            className={loading || error ? "hidden" : "max-w-full rounded-lg border border-line"}
            aria-label={`${documentName} page ${pageNumber}`}
          />
          {!loading &&
            !error &&
            highlights.map((rect, index) => (
              <div
                key={index}
                data-testid="pdf-quote-highlight"
                aria-hidden="true"
                className="pointer-events-none absolute rounded-[2px] bg-brass-300 opacity-70 mix-blend-multiply dark:bg-brass-400 dark:mix-blend-normal"
                style={{
                  left: `${rect.left}px`,
                  top: `${rect.top}px`,
                  width: `${rect.width}px`,
                  height: `${rect.height}px`,
                }}
              />
            ))}
        </div>
      </div>
    </Sheet>
  );
}
