import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { env, sessionTtlMs } from "../config.js";
import { conflict, unauthorized } from "../errors.js";
import { Session, User } from "../models/index.js";

export interface SessionCredentials {
  userId: string;
  token: string;
  csrfToken: string;
  expiresAt: Date;
}

export function hashToken(token: string): string {
  return createHmac("sha256", env.SESSION_SECRET).update(token).digest("hex");
}

export function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function register(input: {
  email: string;
  password: string;
  name: string;
}): Promise<{ userId: string; session: SessionCredentials }> {
  const email = input.email.trim().toLowerCase();
  const existing = await User.exists({ email });
  if (existing) {
    throw conflict("An account with that email already exists");
  }
  const passwordHash = await hashPassword(input.password);
  const user = await User.create({ email, name: input.name.trim(), passwordHash });
  const session = await createSession(String(user._id));
  return { userId: String(user._id), session };
}

export async function login(
  email: string,
  password: string,
): Promise<{ userId: string; session: SessionCredentials } | null> {
  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (!user) {
    // Compare against a throwaway hash so a missing account and a wrong password take
    // similar time and cannot be distinguished by timing.
    await bcrypt.compare(password, "$2b$12$C6UzMDM.H6dfI/f/IKcEe.7Q1o1h1o1h1o1h1o1h1o1h1o1h1o1h1");
    return null;
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    return null;
  }
  const session = await createSession(String(user._id));
  return { userId: String(user._id), session };
}

export async function createSession(userId: string, userAgent = ""): Promise<SessionCredentials> {
  const token = newToken(32);
  const csrfToken = newToken(24);
  const expiresAt = new Date(Date.now() + sessionTtlMs);
  await Session.create({
    user: userId,
    tokenHash: hashToken(token),
    csrfHash: hashToken(csrfToken),
    expiresAt,
    userAgent: userAgent.slice(0, 300),
  });
  return { userId, token, csrfToken, expiresAt };
}

export async function findSession(token: string) {
  if (!token || token.length < 16) {
    return null;
  }
  return Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } });
}

export async function destroySession(sessionId: string): Promise<void> {
  await Session.deleteOne({ _id: sessionId });
}

export async function rotateCsrf(sessionId: string): Promise<string> {
  const csrfToken = newToken(24);
  await Session.updateOne({ _id: sessionId }, { csrfHash: hashToken(csrfToken) });
  return csrfToken;
}

export async function requireUser(userId: string) {
  const user = await User.findById(userId);
  if (!user) {
    throw unauthorized("Your session is no longer valid");
  }
  return user;
}
