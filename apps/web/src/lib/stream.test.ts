import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { createSseBuffer, parseSseBlock, streamChat } from "./stream";
import { json, sse } from "../test/utils";

describe("SSE parsing", () => {
  it("parses an event block with JSON data", () => {
    const parsed = parseSseBlock('event: token\ndata: {"text":"hello"}');
    expect(parsed).toEqual({ event: "token", data: '{"text":"hello"}' });
  });

  it("ignores heartbeat comments and blocks without data", () => {
    expect(parseSseBlock(": ping")).toBeNull();
    expect(parseSseBlock("event: token")).toBeNull();
  });

  it("buffers chunks split across event boundaries", () => {
    const buffer = createSseBuffer();
    expect(buffer.push('event: token\ndata: {"text":"a"}\n\nevent: to')).toEqual([
      { event: "token", data: '{"text":"a"}' },
    ]);
    expect(buffer.push('ken\ndata: {"text":"b"}\n\n')).toEqual([
      { event: "token", data: '{"text":"b"}' },
    ]);
    expect(buffer.flush()).toEqual([]);
  });

  it("joins multiple data lines", () => {
    expect(parseSseBlock("event: done\ndata: line1\ndata: line2")).toEqual({
      event: "done",
      data: "line1\nline2",
    });
  });
});

describe("streamChat", () => {
  it("dispatches tokens, then the persisted answer", async () => {
    const finalPayload = {
      conversation: { _id: "c1", title: "Rainfall" },
      userMessage: { _id: "u1", role: "user", content: "depth?" },
      assistantMessage: { _id: "a1", role: "assistant", content: "540 mm [1]." },
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          { event: "start", data: { conversationId: "c1" } },
          { event: "token", data: { text: "540 " } },
          { event: "token", data: { text: "mm [1]." } },
          { event: "done", data: finalPayload },
        ]),
      ),
    );

    const tokens: string[] = [];
    let done: unknown = null;
    const started: string[] = [];
    await streamChat(
      "c1",
      "depth?",
      {
        onStart: (payload) => started.push(payload.conversationId),
        onToken: (text) => tokens.push(text),
        onDone: (payload) => {
          done = payload;
        },
      },
    );

    expect(started).toEqual(["c1"]);
    expect(tokens.join("")).toBe("540 mm [1].");
    expect(done).toEqual(finalPayload);
  });

  it("signals a retry with onReset so stale draft text can be cleared", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          { event: "start", data: { conversationId: "c1" } },
          { event: "token", data: { text: "First attempt " } },
          { event: "reset", data: {} },
          { event: "token", data: { text: "Second attempt." } },
        ]),
      ),
    );
    let text = "";
    const resets: string[] = [];
    await streamChat("c1", "q", {
      onToken: (piece) => (text += piece),
      onReset: () => {
        resets.push(text);
        text = "";
      },
    });
    expect(resets).toEqual(["First attempt "]);
    expect(text).toBe("Second attempt.");
  });

  it("surfaces a stream error frame through onError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          { event: "start", data: { conversationId: "c1" } },
          { event: "error", data: { message: "The document engine is unavailable" } },
        ]),
      ),
    );
    let message = "";
    await streamChat("c1", "q", { onError: (value) => (message = value) });
    expect(message).toBe("The document engine is unavailable");
  });

  it("throws ApiError when the server rejects before the stream opens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({ error: { code: "conflict", message: "Upload and finish processing a document" } }, 409),
      ),
    );
    await expect(streamChat("c1", "q", {})).rejects.toBeInstanceOf(ApiError);
    await expect(streamChat("c1", "q", {})).rejects.toMatchObject({ status: 409 });
  });
});
