import { Router } from "express";
import { notFound } from "../errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { getDocument, listDocuments, deleteDocument, documentView } from "../services/documentService.js";
import { readPdf } from "../services/storage.js";

export const documentsRouter = Router();

documentsRouter.use(requireAuth);

documentsRouter.get("/", async (request, response) => {
  const documents = await listDocuments(request.auth!.userId);
  response.json({ documents: documents.map(documentView) });
});

documentsRouter.get("/:id", async (request, response) => {
  const document = await getDocument(request.auth!.userId, (request.params as { id: string }).id);
  response.json({ document: documentView(document) });
});

documentsRouter.get("/:id/file", async (request, response) => {
  const document = await getDocument(request.auth!.userId, (request.params as { id: string }).id);
  let buffer: Buffer;
  try {
    buffer = await readPdf(document.storageKey);
  } catch {
    throw notFound("The PDF for this document is no longer stored");
  }
  const safeName = document.name.replace(/["\r\n]/g, "_");
  response.setHeader("Content-Type", "application/pdf");
  response.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
  response.setHeader("Cache-Control", "private, no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.send(buffer);
});

documentsRouter.delete("/:id", requireCsrf, async (request, response) => {
  await deleteDocument(request.auth!.userId, (request.params as { id: string }).id);
  response.status(204).end();
});
