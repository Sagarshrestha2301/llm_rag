import { createHash } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { env } from "../config.js";
import { badRequest, notFound, tooLarge } from "../errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import {
  createUploadedDocument,
  getDocument,
  listDocuments,
  deleteDocument,
  documentView,
} from "../services/documentService.js";
import { assertPdfUpload } from "../services/pdfUpload.js";
import { readPdf } from "../services/storage.js";

export const documentsRouter = Router();

documentsRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.UPLOAD_MAX_BYTES, files: 1 },
});

documentsRouter.post(
  "/",
  requireCsrf,
  (request, response, next) => {
    upload.single("file")(request, response, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          next(tooLarge(`The PDF must be at most ${Math.floor(env.UPLOAD_MAX_BYTES / 1_048_576)} MB`));
          return;
        }
        next(badRequest(error.message));
        return;
      }
      next(error);
    });
  },
  async (request, response) => {
    const file = request.file;
    if (!file) {
      throw badRequest("Attach a PDF in the multipart field named `file`");
    }
    const name = assertPdfUpload({ originalname: file.originalname, buffer: file.buffer });
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    const { document, jobId } = await createUploadedDocument(request.auth!.userId, {
      name,
      size: file.size,
      sha256,
      buffer: file.buffer,
    });
    response.status(202).json({
      document: documentView(document),
      jobId,
      processing: true,
    });
  },
);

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
