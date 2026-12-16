import { badRequest, notFound } from "../errors.js";
import { logger } from "../logger.js";
import { Conversation, DocumentModel, type DocumentRecord } from "../models/index.js";
import * as rag from "./ragClient.js";
import { deletePdf } from "./storage.js";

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
  await Conversation.updateMany({ owner }, { $pull: { documentIds: document._id } });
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
