import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

let configured = false;

/** Lazy PDF.js loader. Worker is bundled locally by Vite; no CDN request. */
export async function loadPdfJs() {
  if (!configured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;
    configured = true;
  }
  return pdfjsLib;
}
