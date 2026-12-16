import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  Conversation,
  DocumentModel,
  Message,
  ProcessingJob,
  Session,
  UsageRecord,
  User,
} from "../src/models/index.js";
import { app, clearDatabase, createDocument, signUp, startDatabase, stopDatabase } from "./helpers.js";
import request from "supertest";

beforeAll(startDatabase);
afterAll(stopDatabase);

describe("account deletion", () => {
  beforeEach(clearDatabase);

  it("requires authentication and a CSRF token", async () => {
    const anonymous = await request(app).delete("/api/account").send({ password: "Password12345" });
    expect(anonymous.status).toBe(401);

    const alice = await signUp("alice@example.com");
    const noCsrf = await alice.agent.delete("/api/account").send({ password: "Password12345" });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.message).toMatch(/CSRF/);
  });

  it("rejects a wrong password and keeps the account and data intact", async () => {
    const alice = await signUp("alice@example.com");
    await createDocument(alice.user.id);

    const response = await alice.agent
      .delete("/api/account")
      .set("x-csrf-token", alice.csrf)
      .send({ password: "WrongPass12345" });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toBe("Current password is incorrect");
    expect(await User.countDocuments({})).toBe(1);
    expect(await DocumentModel.countDocuments({})).toBe(1);
    const me = await alice.agent.get("/api/auth/me");
    expect(me.status).toBe(200);
  });

  it("deletes the user, their documents, stored PDFs and related data without touching another user", async () => {
    const alice = await signUp("alice@example.com", "Password12345", "Alice");
    const bob = await signUp("bob@example.com", "Password12345", "Bob");

    const document = await createDocument(alice.user.id, { name: "alice.pdf" });
    const bobDocument = await createDocument(bob.user.id, { name: "bob.pdf", sha256: "b".repeat(64) });

    const pdfPath = path.resolve(process.env.STORAGE_ROOT!, document.storageKey);
    await mkdir(path.dirname(pdfPath), { recursive: true });
    await writeFile(pdfPath, "%PDF-1.4 alice");

    const conversation = await Conversation.create({ owner: alice.user.id, title: "Alice chat" });
    await Message.create({
      conversation: conversation._id,
      owner: alice.user.id,
      role: "user",
      content: "Hello",
    });
    await ProcessingJob.create({ owner: alice.user.id, document: document._id, status: "succeeded" });
    await UsageRecord.create({ owner: alice.user.id, kind: "chat", promptTokens: 5, completionTokens: 2 });
    await Conversation.create({ owner: bob.user.id, title: "Bob chat" });
    await UsageRecord.create({ owner: bob.user.id, kind: "chat", promptTokens: 9, completionTokens: 3 });

    const response = await alice.agent
      .delete("/api/account")
      .set("x-csrf-token", alice.csrf)
      .send({ password: "Password12345" });
    expect(response.status).toBe(204);

    // Alice is gone along with every record she owned and her stored PDF.
    expect(await User.findById(alice.user.id)).toBeNull();
    expect(await Session.countDocuments({ user: alice.user.id })).toBe(0);
    expect(await DocumentModel.countDocuments({ owner: alice.user.id })).toBe(0);
    expect(await Conversation.countDocuments({ owner: alice.user.id })).toBe(0);
    expect(await Message.countDocuments({ owner: alice.user.id })).toBe(0);
    expect(await ProcessingJob.countDocuments({ owner: alice.user.id })).toBe(0);
    expect(await UsageRecord.countDocuments({ owner: alice.user.id })).toBe(0);
    expect(existsSync(pdfPath)).toBe(false);

    // Her session cookie no longer authenticates and she cannot log in again.
    const me = await alice.agent.get("/api/auth/me");
    expect(me.status).toBe(401);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: "alice@example.com", password: "Password12345" });
    expect(login.status).toBe(401);

    // Bob's account and data are untouched.
    const bobMe = await bob.agent.get("/api/auth/me");
    expect(bobMe.status).toBe(200);
    expect(await DocumentModel.countDocuments({ owner: bob.user.id })).toBe(1);
    expect(await Conversation.countDocuments({ owner: bob.user.id })).toBe(1);
    expect(await UsageRecord.countDocuments({ owner: bob.user.id })).toBe(1);
    expect(await DocumentModel.countDocuments({ _id: bobDocument._id })).toBe(1);
  });
});
