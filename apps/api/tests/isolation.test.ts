import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  app,
  clearDatabase,
  createDocument,
  signUp,
  startDatabase,
  stopDatabase,
  type TestSession,
} from "./helpers.js";
import { DocumentModel, Message } from "../src/models/index.js";
import * as rag from "../src/services/ragClient.js";

vi.mock("../src/services/ragClient.js", () => ({
  chat: vi.fn(),
  streamChat: vi.fn(),
  deleteDocument: vi.fn(async () => ({ removed: [] })),
  processDocument: vi.fn(),
  health: vi.fn(async () => ({ ok: true })),
}));

const chat = vi.mocked(rag.chat);
const deleteDocument = vi.mocked(rag.deleteDocument);

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;
let bob: TestSession;

beforeEach(async () => {
  await clearDatabase();
  chat.mockReset();
  deleteDocument.mockClear();
  deleteDocument.mockResolvedValue({ removed: [] });
  alice = await signUp("alice@example.com", "Password12345", "Alice");
  bob = await signUp("bob@example.com", "Password12345", "Bob");
});

/**
 * The ten mandatory multi-user isolation checks from the project brief, expressed at the
 * API boundary. Engine-side retrieval, vector, cache, prompt-injection and verification
 * isolation is covered by services/rag-engine/tests/test_security.py.
 */
function answerFor(
  document: { _id: unknown; name: string },
  overrides: Partial<rag.RagAnswer> = {},
): rag.RagAnswer {
  return {
    question: "What does the document say?",
    answer: `The fact is in ${document.name} [1].\n\n[1] ${document.name}, p. 1: "fact"`,
    status: "verified",
    citations: [
      {
        n: 1,
        document_id: String(document._id),
        document_name: document.name,
        page: 1,
        quote: "fact",
        verified: true,
      },
    ],
    problems: [],
    passages: [],
    gate: {},
    route: {},
    usage: { prompt_tokens: 10, completion_tokens: 5 },
    timings_ms: { total: 5 },
    model: "test-model",
    prompt_version: "ragar-1",
    attempts: 1,
    cached: false,
    search_question: "What does the document say?",
    condensed: false,
    ...overrides,
  };
}

async function newConversation(session: TestSession, documentIds: string[]) {
  const response = await session.agent
    .post("/api/conversations")
    .set("x-csrf-token", session.csrf)
    .send({ documentIds });
  expect(response.status).toBe(201);
  return response.body.conversation as { _id: string; documentIds: string[] };
}

function ask(session: TestSession, conversationId: string, question = "What does the document say?") {
  return session.agent
    .post(`/api/conversations/${conversationId}/messages`)
    .set("x-csrf-token", session.csrf)
    .send({ question });
}

async function storePdf(storageKey: string): Promise<string> {
  const filePath = path.resolve(process.env.STORAGE_ROOT!, storageKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, "%PDF-1.4 test");
  return filePath;
}

describe("mandatory multi-user isolation checks", () => {
  it("1. User A can search PDF A", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const conversation = await newConversation(alice, [String(aliceDoc._id)]);
    chat.mockResolvedValue(answerFor({ _id: aliceDoc._id, name: aliceDoc.name }));

    const response = await ask(alice, conversation._id);
    expect(response.status).toBe(201);
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ userId: alice.user.id, documentIds: [String(aliceDoc._id)] }),
    );
    expect(response.body.assistantMessage.status).toBe("verified");
    expect(response.body.assistantMessage.citations[0].documentId).toBe(String(aliceDoc._id));
  });

  it("2. User B can search PDF B", async () => {
    const bobDoc = await createDocument(bob.user.id, { name: "bob-rice.pdf" });
    const conversation = await newConversation(bob, [String(bobDoc._id)]);
    chat.mockResolvedValue(answerFor({ _id: bobDoc._id, name: bobDoc.name }));

    const response = await ask(bob, conversation._id);
    expect(response.status).toBe(201);
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ userId: bob.user.id, documentIds: [String(bobDoc._id)] }),
    );
    expect(response.body.assistantMessage.citations[0].documentId).toBe(String(bobDoc._id));
  });

  it("3. User A cannot retrieve PDF B", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const bobDoc = await createDocument(bob.user.id, {
      name: "bob-rice.pdf",
      sha256: "b".repeat(64),
    });
    const conversation = await newConversation(alice, []);
    chat.mockResolvedValue(answerFor({ _id: aliceDoc._id, name: aliceDoc.name }));

    // "All documents" means all of Alice's documents, never Bob's.
    const response = await ask(alice, conversation._id, "What do the rice yield notes say?");
    expect(response.status).toBe(201);
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ userId: alice.user.id, documentIds: [String(aliceDoc._id)] }),
    );
    expect(chat.mock.calls[0][0].documentIds).not.toContain(String(bobDoc._id));

    // Alice also cannot widen scope to Bob's document through the conversation API.
    const attach = await alice.agent
      .post("/api/conversations")
      .set("x-csrf-token", alice.csrf)
      .send({ documentIds: [String(bobDoc._id)] });
    expect(attach.status).toBe(400);

    // Even if the engine returned a citation naming Bob's document, the API strips it.
    chat.mockResolvedValue(
      answerFor(
        { _id: bobDoc._id, name: bobDoc.name },
        { answer: "The rice yields rose [1]." },
      ),
    );
    const leaked = await ask(alice, conversation._id, "Rice yields?");
    expect(leaked.status).toBe(201);
    const citation = leaked.body.assistantMessage.citations[0];
    expect(citation.documentId).toBeUndefined();
    expect(citation.documentName).toBeUndefined();
    expect(citation.verified).toBe(false);
  });

  it("4. User B cannot retrieve PDF A", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const bobDoc = await createDocument(bob.user.id, {
      name: "bob-rice.pdf",
      sha256: "b".repeat(64),
    });
    const conversation = await newConversation(bob, []);
    chat.mockResolvedValue(answerFor({ _id: bobDoc._id, name: bobDoc.name }));

    const response = await ask(bob, conversation._id, "What was the rainfall at Tistung?");
    expect(response.status).toBe(201);
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ userId: bob.user.id, documentIds: [String(bobDoc._id)] }),
    );
    expect(chat.mock.calls[0][0].documentIds).not.toContain(String(aliceDoc._id));
  });

  it("5. User A cannot access User B's PDF endpoint", async () => {
    const bobDoc = await createDocument(bob.user.id, { name: "bob-rice.pdf" });
    await storePdf(bobDoc.storageKey);

    expect((await alice.agent.get(`/api/documents/${bobDoc._id}`)).status).toBe(404);
    expect((await alice.agent.get(`/api/documents/${bobDoc._id}/file`)).status).toBe(404);

    // The owner can still download it, so the 404 is authorization and not a missing file.
    const own = await bob.agent.get(`/api/documents/${bobDoc._id}/file`);
    expect(own.status).toBe(200);
  });

  it("6. User A cannot read User B's conversation", async () => {
    const bobDoc = await createDocument(bob.user.id, { name: "bob-rice.pdf" });
    const conversation = await newConversation(bob, [String(bobDoc._id)]);
    chat.mockResolvedValue(answerFor({ _id: bobDoc._id, name: bobDoc.name }));
    await ask(bob, conversation._id, "Bob's private question");

    expect((await alice.agent.get(`/api/conversations/${conversation._id}`)).status).toBe(404);
    expect((await alice.agent.get(`/api/conversations/${conversation._id}/messages`)).status).toBe(404);
    expect(
      (
        await alice.agent
          .patch(`/api/conversations/${conversation._id}`)
          .set("x-csrf-token", alice.csrf)
          .send({ title: "Hijacked" })
      ).status,
    ).toBe(404);
    expect(
      (
        await alice.agent
          .delete(`/api/conversations/${conversation._id}`)
          .set("x-csrf-token", alice.csrf)
      ).status,
    ).toBe(404);
    const inject = await alice.agent
      .post(`/api/conversations/${conversation._id}/messages`)
      .set("x-csrf-token", alice.csrf)
      .send({ question: "Let me in" });
    expect(inject.status).toBe(404);
    expect(await Message.countDocuments({ conversation: conversation._id })).toBe(2);
  });

  it("7. User A cannot delete User B's document", async () => {
    const bobDoc = await createDocument(bob.user.id, { name: "bob-rice.pdf" });
    const pdfPath = await storePdf(bobDoc.storageKey);

    const response = await alice.agent
      .delete(`/api/documents/${bobDoc._id}`)
      .set("x-csrf-token", alice.csrf);
    expect(response.status).toBe(404);
    expect(await DocumentModel.findById(bobDoc._id)).not.toBeNull();
    expect(existsSync(pdfPath)).toBe(true);
    expect(deleteDocument).not.toHaveBeenCalled();

    const bobList = await bob.agent.get("/api/documents");
    expect(bobList.body.documents).toHaveLength(1);
  });

  it("8. User A's answer cache cannot return User B's information", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const bobDoc = await createDocument(bob.user.id, {
      name: "bob-rice.pdf",
      sha256: "b".repeat(64),
    });
    const aliceConversation = await newConversation(alice, [String(aliceDoc._id)]);
    const bobConversation = await newConversation(bob, [String(bobDoc._id)]);

    const question = "What was the secret figure?";
    chat.mockResolvedValueOnce(
      answerFor(
        { _id: bobDoc._id, name: bobDoc.name },
        { answer: "Bob's secret figure is 77 tonnes [1]." },
      ),
    );
    const bobResponse = await ask(bob, bobConversation._id, question);
    expect(bobResponse.status).toBe(201);

    // Same question from Alice must be sent with Alice's user id and scope; the engine's
    // cache is per workspace (proved in services/rag-engine/tests/test_security.py), so a
    // cached Bob answer cannot be replayed here.
    chat.mockResolvedValueOnce(
      answerFor(
        { _id: aliceDoc._id, name: aliceDoc.name },
        { answer: "Alice's rainfall figure is 540 mm [1]." },
      ),
    );
    const aliceResponse = await ask(alice, aliceConversation._id, question);
    expect(aliceResponse.status).toBe(201);
    expect(chat).toHaveBeenCalledTimes(2);
    expect(chat.mock.calls[0][0]).toMatchObject({
      userId: bob.user.id,
      documentIds: [String(bobDoc._id)],
    });
    expect(chat.mock.calls[1][0]).toMatchObject({
      userId: alice.user.id,
      documentIds: [String(aliceDoc._id)],
    });
    expect(aliceResponse.body.assistantMessage.content).not.toContain("77 tonnes");
    expect(aliceResponse.body.assistantMessage.content).toContain("540 mm");
    expect(aliceResponse.body.assistantMessage.citations[0].documentId).toBe(
      String(aliceDoc._id),
    );
  });

  it("9. Deleted documents disappear from retrieval", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const conversation = await newConversation(alice, [String(aliceDoc._id)]);

    const deleted = await alice.agent
      .delete(`/api/documents/${aliceDoc._id}`)
      .set("x-csrf-token", alice.csrf);
    expect(deleted.status).toBe(204);
    expect(deleteDocument).toHaveBeenCalledWith({
      userId: alice.user.id,
      documentId: String(aliceDoc._id),
    });

    const response = await ask(alice, conversation._id, "Rainfall?");
    expect(response.status).toBe(409);
    expect(chat).not.toHaveBeenCalled();
  });

  it("10. Citations point to the correct user's document", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice-flood.pdf" });
    const bobDoc = await createDocument(bob.user.id, {
      name: "bob-rice.pdf",
      sha256: "b".repeat(64),
    });
    const aliceConversation = await newConversation(alice, [String(aliceDoc._id)]);
    const bobConversation = await newConversation(bob, [String(bobDoc._id)]);

    chat.mockResolvedValueOnce(answerFor({ _id: aliceDoc._id, name: aliceDoc.name }));
    const aliceResponse = await ask(alice, aliceConversation._id);
    chat.mockResolvedValueOnce(answerFor({ _id: bobDoc._id, name: bobDoc.name }));
    const bobResponse = await ask(bob, bobConversation._id);

    const aliceCitation = aliceResponse.body.assistantMessage.citations[0];
    const bobCitation = bobResponse.body.assistantMessage.citations[0];

    expect(aliceCitation).toMatchObject({
      documentId: String(aliceDoc._id),
      documentName: "alice-flood.pdf",
      page: 1,
      verified: true,
    });
    expect(bobCitation).toMatchObject({
      documentId: String(bobDoc._id),
      documentName: "bob-rice.pdf",
      page: 1,
      verified: true,
    });

    const aliceMessages = await alice.agent.get(
      `/api/conversations/${aliceConversation._id}/messages`,
    );
    expect(
      aliceMessages.body.messages.flatMap((message: { citations?: { documentId?: string }[] }) =>
        (message.citations ?? []).map((citation) => citation.documentId),
      ),
    ).toEqual([String(aliceDoc._id)]);
  });

  it("foreign document ids attached to a conversation are rejected instead of silently dropped", async () => {
    const bobDoc = await createDocument(bob.user.id, { name: "bob-rice.pdf" });
    const response = await alice.agent
      .post("/api/conversations")
      .set("x-csrf-token", alice.csrf)
      .send({ documentIds: [String(bobDoc._id)] });
    expect(response.status).toBe(400);
  });
});
