import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  app,
  clearDatabase,
  createDocument,
  signUp,
  startDatabase,
  stopDatabase,
  type TestSession,
} from "./helpers.js";
import { Message, UsageRecord } from "../src/models/index.js";
import * as rag from "../src/services/ragClient.js";

vi.mock("../src/services/ragClient.js", () => ({
  chat: vi.fn(),
  streamChat: vi.fn(),
  deleteDocument: vi.fn(async () => ({ removed: [] })),
  processDocument: vi.fn(),
  health: vi.fn(async () => ({ ok: true })),
}));

const chat = vi.mocked(rag.chat);
const streamChat = vi.mocked(rag.streamChat);

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;
let bob: TestSession;

beforeEach(async () => {
  await clearDatabase();
  chat.mockReset();
  streamChat.mockReset();
  alice = await signUp("alice@example.com", "Password12345", "Alice");
  bob = await signUp("bob@example.com", "Password12345", "Bob");
});

function ragAnswer(overrides: Partial<rag.RagAnswer> = {}): rag.RagAnswer {
  return {
    question: "What was the rainfall?",
    answer: 'The rainfall was 540 mm [1].\n\n[1] report.pdf, p. 1: "540 mm"',
    status: "verified",
    citations: [
      {
        n: 1,
        document_id: null,
        document_name: "report.pdf",
        page: 1,
        quote: "540 mm",
        verified: true,
      },
    ],
    problems: [],
    passages: [],
    gate: {},
    route: {},
    usage: { prompt_tokens: 120, completion_tokens: 30 },
    timings_ms: { total: 1200 },
    model: "fake-model",
    prompt_version: "ragar-1",
    attempts: 1,
    cached: false,
    search_question: "What was the rainfall?",
    condensed: false,
    ...overrides,
  };
}

async function newConversation(session: TestSession, documentIds: string[] = []) {
  const response = await session.agent
    .post("/api/conversations")
    .set("x-csrf-token", session.csrf)
    .send({ documentIds });
  return response.body.conversation;
}

describe("chat", () => {
  it("retrieves as the authenticated user and persists both messages", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);
    chat.mockResolvedValue(
      ragAnswer({
        citations: [
          {
            n: 1,
            document_id: String(document._id),
            document_name: "report.pdf",
            page: 1,
            quote: "540 mm",
            verified: true,
          },
        ],
      }),
    );

    const response = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(201);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: alice.user.id,
        question: "What was the rainfall?",
        documentIds: [String(document._id)],
        history: [],
      }),
    );

    const messages = await alice.agent.get(`/api/conversations/${conversation._id}/messages`);
    expect(messages.body.messages).toHaveLength(2);
    expect(messages.body.messages[0].role).toBe("user");
    expect(messages.body.messages[1].role).toBe("assistant");
    expect(messages.body.messages[1].status).toBe("verified");
    expect(messages.body.messages[1].citations[0].documentId).toBe(String(document._id));

    const usage = await UsageRecord.find({ owner: alice.user.id }).lean();
    expect(usage).toHaveLength(1);
    expect(usage[0].promptTokens).toBe(120);
  });

  it("drops a citation that names a document outside the conversation", async () => {
    const aliceDocument = await createDocument(alice.user.id);
    const bobDocument = await createDocument(bob.user.id, { sha256: "b".repeat(64) });
    const conversation = await newConversation(alice, [String(aliceDocument._id)]);

    chat.mockResolvedValue(
      ragAnswer({
        citations: [
          {
            n: 1,
            document_id: String(bobDocument._id),
            document_name: "bob.pdf",
            page: 1,
            quote: "Bob's data",
            verified: true,
          },
        ],
      }),
    );

    await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" })
      .expect(201);

    const message = await Message.findOne({ role: "assistant", owner: alice.user.id }).lean();
    expect(message?.citations[0].documentId).toBeUndefined();
    expect(message?.citations[0].verified).toBe(false);
  });

  it("passes prior turns as history", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);
    await Message.create([
      { conversation: conversation._id, owner: alice.user.id, role: "user", content: "first" },
      {
        conversation: conversation._id,
        owner: alice.user.id,
        role: "assistant",
        content: "first answer",
      },
    ]);
    chat.mockResolvedValue(ragAnswer());

    await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "and the second?" })
      .expect(201);

    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({
        history: [
          { role: "user", content: "first" },
          { role: "assistant", content: "first answer" },
        ],
      }),
    );
  });

  it("refuses to ask when no document is ready, without calling the engine", async () => {
    const pending = await createDocument(alice.user.id, { status: "processing" });
    const conversation = await newConversation(alice, [String(pending._id)]);

    const response = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(409);
    expect(chat).not.toHaveBeenCalled();
  });

  it("never searches with another user's document ids", async () => {
    const bobDocument = await createDocument(bob.user.id, { sha256: "b".repeat(64) });
    const bobConversation = await newConversation(bob, [String(bobDocument._id)]);
    chat.mockResolvedValue(ragAnswer());

    // Alice cannot even see the conversation.
    const response = await alice.agent
      .post(`/api/conversations/${bobConversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });
    expect(response.status).toBe(404);
    expect(chat).not.toHaveBeenCalled();

    // And her own chat only ever names her own documents.
    const aliceDocument = await createDocument(alice.user.id, {
      name: "alice.pdf",
      sha256: "d".repeat(64),
    });
    const aliceConversation = await newConversation(alice, [String(aliceDocument._id)]);
    await alice.agent
      .post(`/api/conversations/${aliceConversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" })
      .expect(201);

    const call = chat.mock.calls.at(-1)![0];
    expect(call.userId).toBe(alice.user.id);
    expect(call.documentIds).toEqual([String(aliceDocument._id)]);
    expect(call.documentIds).not.toContain(String(bobDocument._id));
  });

  it("propagates an engine outage as a 502 and persists nothing", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);
    chat.mockRejectedValue(new Error("engine down"));

    const response = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBeGreaterThanOrEqual(500);
    const messages = await Message.find({ conversation: conversation._id }).lean();
    expect(messages).toHaveLength(0);
  });
});

describe("streaming chat", () => {
  it("emits tokens and the persisted turn as server-sent events", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);
    const payload = ragAnswer({
      answer: "The rainfall was 540 mm [1].",
      citations: [
        {
          n: 1,
          document_id: String(document._id),
          document_name: "report.pdf",
          page: 1,
          quote: "540 mm",
          verified: true,
        },
      ],
    });
    streamChat.mockImplementation(async (_input, onEvent) => {
      onEvent({ event: "start" });
      onEvent({ event: "token", text: "The rainfall " });
      onEvent({ event: "token", text: "was 540 mm [1]." });
      onEvent({ event: "done", payload });
    });

    const response = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages/stream`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.text).toContain("event: start");
    expect(response.text.match(/event: token/g)).toHaveLength(2);
    expect(response.text).toContain("The rainfall ");
    expect(response.text).toContain("event: done");

    // The stream is only a transport: the final answer still goes through the same
    // citation-scoping and persistence path as the JSON endpoint.
    expect(streamChat).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: alice.user.id,
        documentIds: [String(document._id)],
      }),
      expect.any(Function),
    );
    const messages = await Message.find({ conversation: conversation._id })
      .sort({ createdAt: 1 })
      .lean();
    expect(messages).toHaveLength(2);
    expect(messages[1].citations[0].documentId).toBe(String(document._id));
    expect(messages[1].citations[0].verified).toBe(true);
  });

  it("returns a JSON 404 before opening a stream for another user's conversation", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);

    const response = await bob.agent
      .post(`/api/conversations/${conversation._id}/messages/stream`)
      .set("x-csrf-token", bob.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(streamChat).not.toHaveBeenCalled();
  });

  it("reports an engine failure as an error event and persists nothing", async () => {
    const document = await createDocument(alice.user.id);
    const conversation = await newConversation(alice, [String(document._id)]);
    streamChat.mockRejectedValue(new Error("engine vanished"));

    const response = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages/stream`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(200);
    expect(response.text).toContain("event: error");
    const messages = await Message.find({ conversation: conversation._id }).lean();
    expect(messages).toHaveLength(0);
  });
});

