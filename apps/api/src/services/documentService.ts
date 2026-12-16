import mongoose from "mongoose";
import { env } from "../config.js";
import { AppError, badRequest, conflict, notFound, tooLarge } from "../errors.js";
import { logger } from "../logger.js";
import {
  Conversation,
  DocumentModel,
  ProcessingJob,
  type DocumentRecord,
} from "../models/index.js";
import { enqueueDocumentProcessing } from "../queue/index.js";
import * as rag from "./ragClient.js";
import { deletePdf, savePdf } from "./storage.js";

export async function listDocuments(owner: string) {
  return DocumentModel.find({ owner }).sort({ createdAt: -1 }).lean();
}

/** Public shape: no storage keys, owner ids or Mongoose internals. */
export function documentView(document: Record<string, any>) {
  return {
    _id: String(document._id),
    id: String(document._id),
    name: document.name,
    size: document.size,
    sha256: document.sha256,
    pageCount: document.pageCount,
    chunkCount: document.chunkCount,
    status: document.status,
    error: document.error || "",
    indexedAt: document.indexedAt ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export async function getDocument(owner: string, documentId: string): Promise<DocumentRecord> {
  const document = await DocumentModel.findOne({ _id: documentId, owner });
  if (!document) {
    throw notFound("Document not found");
  }
  return document;
}

export async function deleteDocument(owner: string, documentId: string): Promise<void> {
  const document = await getDocument(owner, documentId);
  try {
    await rag.deleteDocument({ userId: owner, documentId: String(document._id) });
  } catch (error) {
    // The engine may not know this document (failed before indexing). The API still has
    // to delete it; other engine failures are logged and the deletion proceeds so a
    // half-indexed document cannot be stuck forever.
    logger.warn({ err: error, documentId }, "engine delete failed; deleting record anyway");
  }
  await deletePdf(document.storageKey);
  await DocumentModel.deleteOne({ _id: document._id, owner });
  await ProcessingJob.deleteMany({ document: document._id, owner });
  await Conversation.updateMany({ owner }, { $pull: { documentIds: document._id } });
}

export async function assertUploadAllowed(owner: string, size: number): Promise<void> {
  const ownerId = new mongoose.Types.ObjectId(owner);
  const [count, totals] = await Promise.all([
    DocumentModel.countDocuments({ owner }),
    DocumentModel.aggregate<{ total: number }>([
      { $match: { owner: ownerId } },
      { $group: { _id: null, total: { $sum: "$size" } } },
    ]),
  ]);
  if (count >= env.DOCUMENT_QUOTA) {
    throw conflict(`Your account has reached the limit of ${env.DOCUMENT_QUOTA} documents`);
  }
  const used = totals[0]?.total ?? 0;
  if (used + size > env.STORAGE_QUOTA_BYTES) {
    throw tooLarge("Your storage quota is full; delete a document before uploading another");
  }
}

export async function createUploadedDocument(
  owner: string,
  input: { name: string; size: number; sha256: string; buffer: Buffer },
): Promise<{ document: DocumentRecord; jobId: string }> {
  const duplicate = await DocumentModel.findOne({ owner, sha256: input.sha256 }).lean();
  if (duplicate) {
    throw conflict("You have already uploaded this PDF");
  }
  await assertUploadAllowed(owner, input.size);

  const _id = new mongoose.Types.ObjectId();
  const storageKey = await savePdf(owner, String(_id), input.buffer);

  let jobId = "";
  try {
    const document = await DocumentModel.create({
      _id,
      owner,
      name: input.name,
      size: input.size,
      sha256: input.sha256,
      status: "pending",
      storageKey,
    });
    const job = await ProcessingJob.create({
      owner,
      document: document._id,
      status: "queued",
    }).catch(async (error: unknown) => {
      await DocumentModel.deleteOne({ _id: document._id, owner });
      throw error;
    });
    jobId = String(job._id);
    try {
      await enqueueDocumentProcessing({ ownerId: owner, documentId: String(document._id) });
    } catch (error) {
      // The bytes are stored but no worker will ever see them. Roll the whole upload back
      // so the client can retry instead of leaving a document stuck at `pending`.
      logger.error({ err: error, documentId: String(document._id) }, "could not enqueue");
      await DocumentModel.deleteOne({ _id: document._id, owner });
      await ProcessingJob.deleteMany({ document: document._id, owner });
      throw new AppError(
        503,
        "queue_unavailable",
        "Document processing is temporarily unavailable; try again shortly",
      );
    }
    return { document, jobId };
  } catch (error) {
    await deletePdf(storageKey).catch((cleanupError: unknown) => {
      logger.warn({ err: cleanupError, storageKey }, "could not remove orphaned upload");
    });
    if ((error as { code?: number }).code === 11000) {
      throw conflict("You have already uploaded this PDF");
    }
    throw error;
  }
}

export interface ResolvedDocuments {
  documents: DocumentRecord[];
  ids: string[];
  allDocuments: boolean;
}

export async function documentsForConversation(
  owner: string,
  documentIds: string[],
  allDocuments: boolean,
): Promise<ResolvedDocuments> {
  if (allDocuments) {
    const ready = await DocumentModel.find({ owner, status: "ready" })
      .sort({ createdAt: -1 })
      .limit(200);
    return { documents: ready, ids: ready.map((item) => String(item._id)), allDocuments: true };
  }

  const found = await DocumentModel.find({ owner, _id: { $in: documentIds }, status: "ready" });
  return {
    documents: found,
    ids: found.map((item) => String(item._id)),
    allDocuments: false,
  };
}

export async function selectedDocumentIds(owner: string, documentIds: string[]): Promise<string[]> {
  const unique = [...new Set(documentIds)];
  if (unique.length === 0) {
    return [];
  }
  const owned = await DocumentModel.find({ owner, _id: { $in: unique } }).select("_id");
  if (owned.length !== unique.length) {
    // Never silently drop a foreign id and widen the conversation to "all documents".
    throw badRequest("One or more documents do not belong to you");
  }
  return owned.map((item) => String(item._id));
}
