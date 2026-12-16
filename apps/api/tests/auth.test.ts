import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app, clearDatabase, signUp, startDatabase, stopDatabase } from "./helpers.js";

beforeAll(startDatabase);
afterAll(stopDatabase);

describe("authentication", () => {
  beforeEach(clearDatabase);

  it("registers a user, sets an HTTP-only cookie and never returns the hash", async () => {
    const response = await request(app).post("/api/auth/register").send({
      email: "Alice@Example.com",
      password: "Password12345",
      name: "Alice",
    });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe("alice@example.com");
    expect(response.body.user).not.toHaveProperty("passwordHash");
    expect(response.body.csrfToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);

    const cookie = String(response.headers["set-cookie"]);
    expect(cookie).toContain("ragar_session=");
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=lax");
    expect(cookie).not.toContain("Password12345");
  });

  it("rejects a duplicate email", async () => {
    await signUp("alice@example.com");
    const response = await request(app).post("/api/auth/register").send({
      email: "alice@example.com",
      password: "Password12345",
      name: "Alice Again",
    });
    expect(response.status).toBe(409);
  });

  it("rejects a weak password before touching the database", async () => {
    const response = await request(app).post("/api/auth/register").send({
      email: "alice@example.com",
      password: "short",
      name: "Alice",
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("invalid_request");
  });

  it("rejects a wrong password with the same message as an unknown account", async () => {
    await signUp("alice@example.com");
    const wrong = await request(app)
      .post("/api/auth/login")
      .send({ email: "alice@example.com", password: "WrongPass12345" });
    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: "WrongPass12345" });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it("logs in, returns the current user and logs out", async () => {
    const alice = await signUp("alice@example.com");
    await alice.agent.post("/api/auth/logout").set("x-csrf-token", alice.csrf).expect(204);

    const anonymous = await alice.agent.get("/api/auth/me");
    expect(anonymous.status).toBe(401);

    const signedOutProbe = await alice.agent.get("/api/auth/session");
    expect(signedOutProbe.status).toBe(200);
    expect(signedOutProbe.body.user).toBeNull();

    const login = await alice.agent
      .post("/api/auth/login")
      .send({ email: "alice@example.com", password: "Password12345" });
    expect(login.status).toBe(200);

    const me = await alice.agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("alice@example.com");
    expect(me.body.csrfToken).toBeTruthy();

    const signedInProbe = await alice.agent.get("/api/auth/session");
    expect(signedInProbe.status).toBe(200);
    expect(signedInProbe.body.user.email).toBe("alice@example.com");
    expect(signedInProbe.body.csrfToken).toBeTruthy();
  });

  it("requires a CSRF token for state-changing requests", async () => {
    const alice = await signUp("alice@example.com");

    const missing = await alice.agent.post("/api/conversations").send({});
    expect(missing.status).toBe(403);
    expect(missing.body.error.message).toMatch(/CSRF/);

    const wrong = await alice.agent
      .post("/api/conversations")
      .set("x-csrf-token", "not-the-token")
      .send({});
    expect(wrong.status).toBe(403);

    const correct = await alice.agent
      .post("/api/conversations")
      .set("x-csrf-token", alice.csrf)
      .send({});
    expect(correct.status).toBe(201);
  });

  it("does not accept a session cookie that was never issued", async () => {
    const response = await request(app)
      .get("/api/auth/me")
      .set("Cookie", "ragar_session=forged-token-value-1234567890");
    expect(response.status).toBe(401);
  });
});
