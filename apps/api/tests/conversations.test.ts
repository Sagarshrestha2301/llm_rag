import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  app,
  clearDatabase,
  createDocument,
  signUp,
  startDatabase,
  stopDatabase,
  type TestSession,
} from "./helpers.js";

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;
let bob: TestSession;

beforeEach(async () => {
  await clearDatabase();
  alice = await signUp("alice@example.com", "Password12345", "Alice");
  bob = await signUp("bob@example.com", "Password12345", "Bob");
});

async function conversationFor(session: TestSession, documentIds: string[] = []) {
  const response = await session.agent
    .post("/api/conversations")
    .set("x-csrf-token", session.csrf)
    .send({ title: "Rainfall questions", documentIds });
  return response;
}

describe("conversation ownership", () => {
  it("creates a conversation scoped to the caller's documents", async () => {
    const document = await createDocument(alice.user.id);
    const response = await conversationFor(alice, [String(document._id)]);

    expect(response.status).toBe(201);
    expect(response.body.conversation.owner).toBe(alice.user.id);
    expect(response.body.conversation.allDocuments).toBe(false);
    expect(response.body.conversation.documentIds).toEqual([String(document._id)]);
  });

  it("refuses to attach another user's document", async () => {
    const bobDocument = await createDocument(bob.user.id);
    const response = await conversationFor(alice, [String(bobDocument._id)]);

    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/do not belong to you/i);
  });

  it("lists only the caller's conversations", async () => {
    await conversationFor(alice);
    const bobConversations = await bob.agent.get("/api/conversations");
    expect(bobConversations.status).toBe(200);
    expect(bobConversations.body.conversations).toHaveLength(0);
  });

  it("cannot read, update or delete another user's conversation", async () => {
    const created = await conversationFor(alice);
    const id = created.body.conversation._id;

    expect((await bob.agent.get(`/api/conversations/${id}`)).status).toBe(404);
    expect(
      (
        await bob.agent
          .patch(`/api/conversations/${id}`)
          .set("x-csrf-token", bob.csrf)
          .send({ title: "Hijacked" })
      ).status,
    ).toBe(404);
    expect(
      (
        await bob.agent
          .delete(`/api/conversations/${id}`)
          .set("x-csrf-token", bob.csrf)
      ).status,
    ).toBe(404);
    expect((await bob.agent.get(`/api/conversations/${id}/messages`)).status).toBe(404);
  });

  it("cannot post a message into another user's conversation", async () => {
    const created = await conversationFor(alice);
    const id = created.body.conversation._id;

    const response = await bob.agent
      .post(`/api/conversations/${id}/messages`)
      .set("x-csrf-token", bob.csrf)
      .send({ question: "What was the rainfall?" });

    expect(response.status).toBe(404);
  });

  it("updates the title and selection for the owner", async () => {
    const first = await createDocument(alice.user.id, { name: "one.pdf" });
    const second = await createDocument(alice.user.id, {
      name: "two.pdf",
      sha256: "c".repeat(64),
    });
    const created = await conversationFor(alice, [String(first._id)]);
    const id = created.body.conversation._id;

    const updated = await alice.agent
      .patch(`/api/conversations/${id}`)
      .set("x-csrf-token", alice.csrf)
      .send({ title: "Renamed", documentIds: [String(second._id)] });

    expect(updated.status).toBe(200);
    expect(updated.body.conversation.title).toBe("Renamed");
    expect(updated.body.conversation.documentIds).toEqual([String(second._id)]);
  });

  it("deletes the conversation and its messages", async () => {
    const created = await conversationFor(alice);
    const id = created.body.conversation._id;

    await alice.agent
      .delete(`/api/conversations/${id}`)
      .set("x-csrf-token", alice.csrf)
      .expect(204);

    expect((await alice.agent.get(`/api/conversations/${id}`)).status).toBe(404);
  });
});
