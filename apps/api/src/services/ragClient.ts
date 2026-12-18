import { env } from "../config.js";
import { AppError, upstream } from "../errors.js";
import { logger } from "../logger.js";

export interface RagCitation {
  n: number | null;
  document_id: string | null;
  document_name: string | null;
  page: number | null;
  quote: string | null;
  verified: boolean;
}

export interface RagAnswer {
  question: string;
  answer: string;
  status: string;
  citations: RagCitation[];
  problems: string[];
  passages: Array<Record<string, unknown>>;
  gate: Record<string, unknown>;
  route: Record<string, unknown>;
  usage: Record<string, unknown>;
  timings_ms: Record<string, unknown>;
  model: string;
  prompt_version: string;
  attempts: number;
  cached: boolean;
  search_question: string;
  condensed: boolean;
}

export interface RagProcessResult {
  user_id: string;
  document_id: string;
  document_name: string;
  page_count: number;
  chunk_count: number;
  vector_count: number;
  sha256: string;
  ocr_pages: number;
  unreadable_pages: number[];
  seconds: number;
}

export interface ChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const url = `${env.RAG_SERVICE_URL.replace(/\/$/, "")}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method ?? "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.RAG_SERVICE_TOKEN}`,
        ...(init.body === undefined ? {} : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init.timeoutMs ?? env.RAG_TIMEOUT_MS),
    });
  } catch (error) {
    logger.warn({ err: error, path }, "RAG engine unreachable");
    throw upstream("The document engine is unavailable");
  }

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const detail =
      (payload as { detail?: string; error?: string } | null)?.detail ??
      (payload as { error?: string } | null)?.error ??
      "The document engine rejected the request";
    if (response.status === 422 || response.status === 400) {
      throw new AppError(400, "invalid_document_request", detail);
    }
    if (response.status === 404) {
      throw new AppError(404, "not_indexed", detail);
    }
    if (response.status === 503) {
      throw upstream(detail);
    }
    logger.error({ status: response.status, detail }, "RAG engine error");
    throw upstream("The document engine failed to complete the request");
  }
  return payload as T;
}

export function processDocument(input: {
  userId: string;
  documentId: string;
  documentName: string;
  pdfPath: string;
  sha256: string;
}): Promise<RagProcessResult> {
  return request<RagProcessResult>("/internal/documents/process", {
    body: {
      user_id: input.userId,
      document_id: input.documentId,
      document_name: input.documentName,
      pdf_path: input.pdfPath,
      sha256: input.sha256,
    },
  });
}

export function deleteDocument(input: {
  userId: string;
  documentId: string;
}): Promise<{ removed: string[] }> {
  return request("/internal/documents/delete", {
    body: { user_id: input.userId, document_id: input.documentId },
  });
}

export function chat(input: {
  userId: string;
  question: string;
  history: ChatHistoryItem[];
  documentIds: string[];
  useCache?: boolean;
}): Promise<RagAnswer> {
  return request<RagAnswer>("/internal/chat", {
    body: {
      user_id: input.userId,
      question: input.question,
      history: input.history,
      document_ids: input.documentIds,
      use_cache: input.useCache ?? true,
    },
  });
}

export type RagStreamEvent =
  | { event: "start" }
  | { event: "token"; text: string }
  | { event: "reset" }
  | { event: "done"; payload: RagAnswer }
  | { event: "error"; message: string };

/**
 * Consume the engine's newline-delimited JSON stream and hand each event to the caller.
 * The engine emits `start`, zero or more `token`, then exactly one `done` or `error`.
 */
export async function streamChat(
  input: {
    userId: string;
    question: string;
    history: ChatHistoryItem[];
    documentIds: string[];
    useCache?: boolean;
  },
  onEvent: (event: RagStreamEvent) => void,
): Promise<void> {
  const url = `${env.RAG_SERVICE_URL.replace(/\/$/, "")}/internal/chat/stream`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.RAG_SERVICE_TOKEN}`,
      },
      body: JSON.stringify({
        user_id: input.userId,
        question: input.question,
        history: input.history,
        document_ids: input.documentIds,
        use_cache: input.useCache ?? true,
      }),
      signal: AbortSignal.timeout(env.RAG_TIMEOUT_MS),
    });
  } catch (error) {
    logger.warn({ err: error }, "RAG engine unreachable during stream");
    throw upstream("The document engine is unavailable");
  }

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    logger.error({ status: response.status, text }, "RAG engine stream rejected");
    throw response.status === 422 || response.status === 400
      ? new AppError(400, "invalid_document_request", "The document engine rejected the request")
      : upstream("The document engine failed to start the answer");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) {
        const event = JSON.parse(line) as RagStreamEvent;
        onEvent(event);
      }
      newline = buffer.indexOf("\n");
    }
  }
  const tail = (buffer + decoder.decode()).trim();
  if (tail) {
    onEvent(JSON.parse(tail) as RagStreamEvent);
  }
}

export async function health(): Promise<{ ok: boolean; detail?: unknown }> {  try {
    const response = await fetch(`${env.RAG_SERVICE_URL.replace(/\/$/, "")}/internal/health`, {
      headers: { authorization: `Bearer ${env.RAG_SERVICE_TOKEN}` },
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) {
      return { ok: false, detail: `status ${response.status}` };
    }
    return { ok: true, detail: await response.json() };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : "unreachable" };
  }
}
