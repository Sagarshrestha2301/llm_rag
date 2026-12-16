export interface User {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin" | string;
}

export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

export interface DocumentRecord {
  _id: string;
  id: string;
  name: string;
  size: number;
  sha256: string;
  pageCount: number;
  chunkCount: number;
  status: DocumentStatus;
  error?: string;
  indexedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  _id: string;
  id: string;
  title: string;
  allDocuments: boolean;
  documentIds: string[];
  lastMessageAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MessageStatus = "verified" | "unverified" | "not_found" | "greeting" | string;

export interface Citation {
  n: number;
  documentId?: string;
  documentName: string;
  page: number;
  quote: string;
  verified: boolean;
}

export interface Message {
  _id: string;
  id?: string;
  role: "user" | "assistant";
  content: string;
  status?: MessageStatus;
  citations?: Citation[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  timings?: { total?: number; retrieval?: number; model_wait?: number } | null;
  createdAt: string;
}

export interface UploadResponse {
  document: DocumentRecord;
  jobId: string;
  processing: boolean;
}

export interface SendMessageResponse {
  conversation: Conversation;
  userMessage: Message;
  assistantMessage: Message;
}

export interface UsageSummary {
  requests: number;
  promptTokens: number;
  completionTokens: number;
}

export interface UsageRecord {
  id: string;
  kind: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  createdAt: string;
}

export interface UsageResponse {
  usage: UsageSummary;
  recent: UsageRecord[];
}

export interface AdminStats {
  users: number;
  documents: number;
  conversations: number;
  messages: number;
  usage: UsageSummary;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  database: string;
  rag: { ok: boolean; detail?: Record<string, unknown> };
  time: string;
}
