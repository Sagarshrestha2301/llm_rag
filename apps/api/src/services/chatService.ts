import { conflict } from "../errors.js";
import { Conversation, Message, UsageRecord } from "../models/index.js";
import { documentsForConversation } from "./documentService.js";
import { getConversation } from "./conversationService.js";
import * as rag from "./ragClient.js";

export interface PreparedChat {
  conversation: Awaited<ReturnType<typeof getConversation>>;
  documentIds: string[];
  history: rag.ChatHistoryItem[];
}

/**
 * Everything the engine needs, resolved with the authenticated owner. The engine is
 * never told about a document this user does not own: `documentsForConversation`
 * filters by owner, and an empty result refuses the turn.
 */
export async function prepareChat(
  owner: string,
  conversationId: string,
): Promise<PreparedChat> {
  const conversation = await getConversation(owner, conversationId);

  const recent = await Message.find({ conversation: conversation._id, owner })
    // ObjectId breaks a millisecond tie so the user turn always precedes the answer.
    .sort({ createdAt: -1, _id: -1 })
    .limit(12)
    .lean();
  const history: rag.ChatHistoryItem[] = recent
    .reverse()
    .filter((message) => message.role === "user" || message.role === "assistant")
    .map((message) => ({
      role: message.role as "user" | "assistant",
      content: message.content,
    }));

  const selected = conversation.documentIds.map((value: unknown) => String(value));
  const resolved = await documentsForConversation(owner, selected, conversation.allDocuments);
  if (resolved.ids.length === 0) {
    throw conflict(
      conversation.allDocuments
        ? "Upload and finish processing a document before asking a question"
        : "None of the documents selected for this conversation are ready",
    );
  }

  return { conversation, documentIds: resolved.ids, history };
}

export interface PersistedTurn {
  conversation: unknown;
  userMessage: unknown;
  assistantMessage: unknown;
}

/** Persist both turns, tag the conversation title and record usage. */
export async function persistAnswer(
  owner: string,
  conversation: PreparedChat["conversation"],
  question: string,
  result: rag.RagAnswer,
  documentIds: string[],
): Promise<PersistedTurn> {
  const allowed = new Set(documentIds);
  const citations = (result.citations ?? []).map((citation) => {
    const trusted = Boolean(citation.document_id && allowed.has(citation.document_id));
    return {
      n: citation.n ?? undefined,
      documentId: trusted ? (citation.document_id as string) : undefined,
      documentName: trusted ? (citation.document_name ?? undefined) : undefined,
      page: citation.page ?? undefined,
      quote: citation.quote ?? undefined,
      // A citation that names a document outside this conversation's scope is not
      // evidence, whatever the engine said about it.
      verified: trusted && Boolean(citation.verified),
    };
  });

  const userMessage = await Message.create({
    conversation: conversation._id,
    owner,
    role: "user",
    content: question,
  });

  const assistantMessage = await Message.create({
    conversation: conversation._id,
    owner,
    role: "assistant",
    content: result.answer,
    status: result.status,
    citations,
    usage: result.usage ?? {},
    timings: result.timings_ms ?? {},
  });

  conversation.lastMessageAt = new Date();
  if (conversation.title === "New conversation" || conversation.title.trim().length === 0) {
    conversation.title = question.replace(/\s+/g, " ").slice(0, 80);
  }
  await conversation.save();

  const usage = result.usage as { prompt_tokens?: number; completion_tokens?: number };
  await UsageRecord.create({
    owner,
    kind: "chat",
    model: result.model,
    promptTokens: usage?.prompt_tokens ?? 0,
    completionTokens: usage?.completion_tokens ?? 0,
  });

  return {
    conversation: await Conversation.findById(conversation._id).lean(),
    userMessage: userMessage.toObject(),
    assistantMessage: assistantMessage.toObject(),
  };
}

export async function sendMessage(owner: string, conversationId: string, question: string) {
  const prepared = await prepareChat(owner, conversationId);
  const result = await rag.chat({
    userId: owner,
    question,
    history: prepared.history,
    documentIds: prepared.documentIds,
  });
  return persistAnswer(owner, prepared.conversation, question, result, prepared.documentIds);
}
