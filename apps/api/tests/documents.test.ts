import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;
let bob: TestSession;

beforeEach(async () => {
  await clearDatabase();
  alice = await signUp("alice@example.com", "Password12345", "Alice");
  bob = await signUp("bob@example.com", "Password12345", "Bob");
});

describe("document ownership", () => {
  it("lists only the caller's documents", async () => {
    const aliceDoc = await createDocument(alice.user.id, { name: "alice.pdf" });
    await createDocument(bob.user.id, { name: "bob.pdf", sha256: "b".repeat(64) });

    const response = await alice.agent.get("/api/documents");
    expect(response.status).toBe(200);
    expect(response.body.documents).toHaveLength(1);
    expect(response.body.documents[0]._id).toBe(String(aliceDoc._id));
    expect(response.body.documents[0].name).toBe("alice.pdf");
  });

  it("cannot read another user's document", async () => {
    const bobDoc = await createDocument(bob.user.id);
    const response = await alice.agent.get(`/api/documents/${bobDoc._id}`);
    expect(response.status).toBe(404);
  });

  it("cannot download another user's PDF", async () => {
    const bobDoc = await createDocument(bob.user.id);
    const response = await alice.agent.get(`/api/documents/${bobDoc._id}/file`);
    expect(response.status).toBe(404);
  });

  it("serves the caller's own PDF with private caching headers", async () => {
    const aliceDoc = await createDocument(alice.user.id);
    const target = path.resolve(process.env.STORAGE_ROOT!, alice.user.id, "doc.pdf");
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, Buffer.from("%PDF-1.4\n% test\n"));

    const response = await alice.agent.get(`/api/documents/${aliceDoc._id}/file`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/pdf");
    expect(response.headers["cache-control"]).toBe("private, no-store");
  });

  it("cannot delete another user's document", async () => {
    const bobDoc = await createDocument(bob.user.id);
    const response = await alice.agent
      .delete(`/api/documents/${bobDoc._id}`)
      .set("x-csrf-token", alice.csrf);
    expect(response.status).toBe(404);

    const bobList = await bob.agent.get("/api/documents");
    expect(bobList.body.documents).toHaveLength(1);
  });

  it("deletes the caller's own document and removes it from conversations", async () => {
    const aliceDoc = await createDocument(alice.user.id);
    const conversation = await alice.agent
      .post("/api/conversations")
      .set("x-csrf-token", alice.csrf)
      .send({ documentIds: [String(aliceDoc._id)] });
    expect(conversation.status).toBe(201);

    const deleted = await alice.agent
      .delete(`/api/documents/${aliceDoc._id}`)
      .set("x-csrf-token", alice.csrf);
    expect(deleted.status).toBe(204);

    const list = await alice.agent.get("/api/documents");
    expect(list.body.documents).toHaveLength(0);

    const refreshed = await alice.agent.get(`/api/conversations/${conversation.body.conversation._id}`);
    expect(refreshed.body.conversation.documentIds).toHaveLength(0);
  });

  it("does not require a document to be ready to list it", async () => {
    await createDocument(alice.user.id, { status: "processing" });
    const response = await alice.agent.get("/api/documents");
    expect(response.status).toBe(200);
    expect(response.body.documents[0].status).toBe("processing");
  });
});
