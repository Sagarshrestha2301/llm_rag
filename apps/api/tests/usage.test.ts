import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { UsageRecord } from "../src/models/index.js";
import {
  app,
  clearDatabase,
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

describe("usage", () => {
  it("sums only the caller's usage", async () => {
    await UsageRecord.create([
      { owner: alice.user.id, kind: "chat", model: "m", promptTokens: 100, completionTokens: 20 },
      { owner: alice.user.id, kind: "chat", model: "m", promptTokens: 50, completionTokens: 10 },
      { owner: bob.user.id, kind: "chat", model: "m", promptTokens: 999, completionTokens: 999 },
    ]);

    const response = await alice.agent.get("/api/usage");
    expect(response.status).toBe(200);
    expect(response.body.usage).toEqual({
      requests: 2,
      promptTokens: 150,
      completionTokens: 30,
    });
    expect(response.body.recent).toHaveLength(2);

    const bobResponse = await bob.agent.get("/api/usage");
    expect(bobResponse.body.usage.requests).toBe(1);
    expect(bobResponse.body.usage.promptTokens).toBe(999);
  });

  it("requires authentication", async () => {
    const response = await request(app).get("/api/usage");
    expect(response.status).toBe(401);
  });

  it("denies the admin overview to a normal user", async () => {
    const response = await alice.agent.get("/api/admin/stats");
    expect(response.status).toBe(403);
  });
});
