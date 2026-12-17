import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// Decoder files (JBIG2, JPEG 2000 and others) for scanned PDF pages. They are copied
// from pdfjs-dist/wasm into public/pdfjs/wasm by the build step.
export const PDF_WASM_URL = `${import.meta.env.BASE_URL}pdfjs/wasm/`;

let configured = false;

/** Lazy PDF.js loader. Worker is bundled locally by Vite; no CDN request. */
export async function loadPdfJs() {
  if (!configured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    configured = true;
  }
  return pdfjsLib;
}
