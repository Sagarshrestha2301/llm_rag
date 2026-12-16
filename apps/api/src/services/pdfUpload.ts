import path from "node:path";
import { badRequest } from "../errors.js";

const HEADER = Buffer.from("%PDF-");
const TRAILER = Buffer.from("%%EOF");

/**
 * Cheap structural gate before anything is stored. A valid PDF starts with `%PDF-` and
 * ends with an `%%EOF` marker; the engine's parser makes the authoritative decision and
 * rejects files that merely imitate the header.
 */
export function assertPdfUpload(file: {
  originalname: string;
  buffer: Buffer;
}): string {
  const raw = path.basename(file.originalname ?? "").trim();
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, "");
  if (!name || !/\.pdf$/i.test(name)) {
    throw badRequest("Only .pdf files are accepted");
  }
  if (name.length > 512) {
    throw badRequest("The file name is too long");
  }
  if (file.buffer.length < 64) {
    throw badRequest("The uploaded file is not a valid PDF");
  }
  if (!file.buffer.subarray(0, HEADER.length).equals(HEADER)) {
    throw badRequest("The uploaded file is not a valid PDF (missing %PDF header)");
  }
  const tail = file.buffer.subarray(Math.max(0, file.buffer.length - 4096));
  if (!tail.includes(TRAILER)) {
    throw badRequest("The uploaded file is not a valid PDF (missing %%EOF trailer)");
  }
  return name;
}
