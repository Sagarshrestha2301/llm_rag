import { notFound } from "../errors.js";
import { Conversation, Message } from "../models/index.js";
import { selectedDocumentIds } from "./documentService.js";

export async function listConversations(owner: string) {
  return Conversation.find({ owner }).sort({ updatedAt: -1 }).limit(100).lean();
}

export async function getConversation(owner: string, conversationId: string) {
  const conversation = await Conversation.findOne({ _id: conversationId, owner });
  if (!conversation) {
    throw notFound("Conversation not found");
  }
  return conversation;
}

export async function createConversation(
  owner: string,
  input: { title?: string; documentIds: string[] },
) {
  const documentIds = await selectedDocumentIds(owner, input.documentIds);
  return Conversation.create({
    owner,
    title: input.title ?? "New conversation",
    documentIds,
    allDocuments: documentIds.length === 0,
  });
}

export async function updateConversation(
  owner: string,
  conversationId: string,
  patch: { title?: string; documentIds?: string[] },
) {
  const conversation = await getConversation(owner, conversationId);
  if (patch.title !== undefined) {
    conversation.title = patch.title;
  }
  if (patch.documentIds !== undefined) {
    conversation.documentIds = (await selectedDocumentIds(owner, patch.documentIds)) as never;
    conversation.allDocuments = patch.documentIds.length === 0;
  }
  await conversation.save();
  return conversation;
}

export async function deleteConversation(owner: string, conversationId: string): Promise<void> {
  const conversation = await getConversation(owner, conversationId);
  await Message.deleteMany({ conversation: conversation._id, owner });
  await Conversation.deleteOne({ _id: conversation._id, owner });
}

export async function listMessages(owner: string, conversationId: string) {
  await getConversation(owner, conversationId);
  return Message.find({ conversation: conversationId, owner })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
}
