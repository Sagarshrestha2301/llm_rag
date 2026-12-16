import { DocumentModel, ProcessingJob } from "../models/index.js";
import { logger } from "../logger.js";
import { materializePdf } from "../services/storage.js";
import * as rag from "../services/ragClient.js";

export interface DocumentJobPayload {
  ownerId: string;
  documentId: string;
}

/**
 * One ingestion attempt. Safe to run twice: a deleted document is a no-op, and a
 * document that is already ready is not re-indexed. Throwing tells the queue to retry.
 */
export async function processDocumentJob(payload: DocumentJobPayload): Promise<void> {
  const { ownerId, documentId } = payload;
  const document = await DocumentModel.findOne({ _id: documentId, owner: ownerId });
  if (!document) {
    logger.info({ documentId }, "document vanished before processing; nothing to do");
    return;
  }
  if (document.status === "ready") {
    return;
  }

  const job = await ProcessingJob.findOneAndUpdate(
    { document: document._id, owner: ownerId, status: { $in: ["queued", "failed", "running"] } },
    { $set: { status: "running", startedAt: new Date() }, $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, new: true },
  );

  await DocumentModel.updateOne(
    { _id: document._id, owner: ownerId },
    { $set: { status: "processing", error: "" } },
  );

  let materialized: Awaited<ReturnType<typeof materializePdf>> | null = null;
  try {
    materialized = await materializePdf(document.storageKey);
    const result = await rag.processDocument({
      userId: ownerId,
      documentId: String(document._id),
      documentName: document.name,
      pdfPath: materialized.path,
      sha256: document.sha256,
    });

    // The user may have deleted the document while it was being indexed. In that case the
    // engine has just re-created rows for a record that no longer exists, so remove them
    // instead of resurrecting the document.
    const stillExists = await DocumentModel.exists({ _id: document._id, owner: ownerId });
    if (!stillExists) {
      await rag
        .deleteDocument({ userId: ownerId, documentId: String(document._id) })
        .catch((error: unknown) => {
          logger.warn({ err: error, documentId }, "could not clean up deleted document");
        });
      return;
    }

    await DocumentModel.updateOne(
      { _id: document._id, owner: ownerId },
      {
        $set: {
          status: "ready",
          pageCount: result.page_count,
          chunkCount: result.chunk_count,
          indexedAt: new Date(),
          error: "",
        },
      },
    );
    if (job) {
      await ProcessingJob.updateOne(
        { _id: job._id },
        { $set: { status: "succeeded", finishedAt: new Date(), error: "" } },
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Processing failed";
    await DocumentModel.updateOne(
      { _id: document._id, owner: ownerId },
      { $set: { status: "failed", error: message.slice(0, 500) } },
    );
    if (job) {
      await ProcessingJob.updateOne(
        { _id: job._id },
        { $set: { status: "failed", finishedAt: new Date(), error: message.slice(0, 500) } },
      );
    }
    throw error;
  } finally {
    await materialized?.cleanup();
  }
}
