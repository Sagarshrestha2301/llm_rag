import { badRequest } from "../errors.js";
import { logger } from "../logger.js";
import {
  Conversation,
  DocumentModel,
  Message,
  ProcessingJob,
  Session,
  UsageRecord,
  User,
} from "../models/index.js";
import { verifyPassword } from "./authService.js";
import * as rag from "./ragClient.js";
import { deletePdf } from "./storage.js";

/**
 * Permanently delete an account and everything it owns: engine vectors/workspace rows,
 * stored PDFs, documents, conversations, messages, processing jobs, usage and sessions.
 * Deletion of the engine/index side is best-effort per document so one unreachable
 * resource cannot leave the account half-deleted and login still possible.
 */
export async function deleteAccount(userId: string, password: string): Promise<void> {
  const user = await User.findById(userId);
  if (!user) {
    return;
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    throw badRequest("Current password is incorrect");
  }

  const documents = await DocumentModel.find({ owner: userId }).lean();
  for (const document of documents) {
    try {
      await rag.deleteDocument({ userId, documentId: String(document._id) });
    } catch (error) {
      logger.warn({ err: error, documentId: String(document._id) }, "engine delete failed during account deletion");
    }
    await deletePdf(document.storageKey).catch((error: unknown) => {
      logger.warn({ err: error, storageKey: document.storageKey }, "pdf delete failed during account deletion");
    });
  }

  await Promise.all([
    DocumentModel.deleteMany({ owner: userId }),
    Conversation.deleteMany({ owner: userId }),
    Message.deleteMany({ owner: userId }),
    ProcessingJob.deleteMany({ owner: userId }),
    UsageRecord.deleteMany({ owner: userId }),
    Session.deleteMany({ user: userId }),
  ]);
  await User.deleteOne({ _id: userId });
}
