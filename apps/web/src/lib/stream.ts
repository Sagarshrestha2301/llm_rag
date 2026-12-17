import { apiUrl, ApiError, getCsrfToken, readError } from "./api";
import type { SendMessageResponse } from "../types";

export interface StreamHandlers {
  onStart?: (payload: { conversationId: string }) => void;
  onToken?: (text: string) => void;
  /** The model is retrying after a failed verification; draft text before this point is stale. */
  onReset?: () => void;
  onDone?: (payload: SendMessageResponse) => void;
  onError?: (message: string) => void;
}

interface SseEvent {
  event: string;
  data: string;
}

/** Parse one SSE frame block ("event: x\ndata: {...}"). Returns null for heartbeats/unknown. */
export function parseSseBlock(block: string): SseEvent | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith(":")) {
      continue;
    }
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (dataLines.length === 0) {
    return null;
  }
  return { event, data: dataLines.join("\n") };
}

export interface SseBuffer {
  push(chunk: string): SseEvent[];
  flush(): SseEvent[];
}

export function createSseBuffer(): SseBuffer {
  let buffer = "";
  const drain = (flush: boolean): SseEvent[] => {
    const events: SseEvent[] = [];
    const separator = /\r?\n\r?\n/;
    let match = separator.exec(buffer);
    while (match) {
      const block = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      const parsed = parseSseBlock(block);
      if (parsed) {
        events.push(parsed);
      }
      match = separator.exec(buffer);
    }
    if (flush && buffer.trim()) {
      const parsed = parseSseBlock(buffer);
      if (parsed) {
        events.push(parsed);
      }
      buffer = "";
    }
    return events;
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      return drain(false);
    },
    flush() {
      return drain(true);
    },
  };
}

function dispatch(events: SseEvent[], handlers: StreamHandlers): void {
  for (const item of events) {
    let data: unknown;
    try {
      data = JSON.parse(item.data);
    } catch {
      continue;
    }
    if (item.event === "start") {
      handlers.onStart?.(data as { conversationId: string });
    } else if (item.event === "token") {
      handlers.onToken?.((data as { text?: string }).text ?? "");
    } else if (item.event === "reset") {
      handlers.onReset?.();
    } else if (item.event === "done") {
      handlers.onDone?.(data as SendMessageResponse);
    } else if (item.event === "error") {
      handlers.onError?.((data as { message?: string }).message ?? "The answer failed");
    }
  }
}

/**
 * POST the question and consume the server-sent event stream with fetch (EventSource cannot
 * send the CSRF header). Pre-stream failures (404/409/502 JSON) are thrown as ApiError.
 */
export async function streamChat(
  conversationId: string,
  question: string,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/conversations/${conversationId}/messages/stream`), {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        "X-CSRF-Token": getCsrfToken(),
      },
      body: JSON.stringify({ question }),
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiError(0, "network_error", "Cannot reach the RAGar API. Is the server running?");
  }
  if (!response.ok) {
    throw await readError(response);
  }
  if (!response.body) {
    throw new ApiError(502, "stream_unavailable", "The answer stream could not be read");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const buffer = createSseBuffer();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      dispatch(buffer.push(decoder.decode(value, { stream: true })), handlers);
    }
    const tail = decoder.decode();
    if (tail) {
      dispatch(buffer.push(tail), handlers);
    }
    dispatch(buffer.flush(), handlers);
  } finally {
    reader.releaseLock();
  }
}
