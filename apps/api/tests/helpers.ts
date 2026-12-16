import request from "supertest";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase, mongoose } from "../src/db.js";
import { DocumentModel } from "../src/models/index.js";

export const app = createApp();
type TestAgent = ReturnType<typeof request.agent>;

export async function startDatabase(): Promise<void> {
  await connectDatabase(process.env.MONGODB_URI!);
  await mongoose.connection.dropDatabase();
}

export async function clearDatabase(): Promise<void> {
  const db = mongoose.connection.db;
  if (db) {
    const collections = await db.collections();
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
  }
  const storage = path.resolve(process.env.STORAGE_ROOT!);
  await rm(storage, { recursive: true, force: true });
  await mkdir(storage, { recursive: true });
}

export async function stopDatabase(): Promise<void> {
  await disconnectDatabase();
}

export interface TestSession {
  agent: TestAgent;
  csrf: string;
  user: { id: string; email: string; name: string; role: string };
}

export async function signUp(
  email: string,
  password = "Password12345",
  name = "Test User",
): Promise<TestSession> {
  const agent = request.agent(app);
  const response = await agent.post("/api/auth/register").send({ email, password, name });
  if (response.status !== 201) {
    throw new Error(`registration failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { agent, csrf: response.body.csrfToken, user: response.body.user };
}

export async function createDocument(
  ownerId: string,
  overrides: Partial<{
    name: string;
    sha256: string;
    status: "pending" | "processing" | "ready" | "failed";
    pageCount: number;
    chunkCount: number;
  }> = {},
) {
  return DocumentModel.create({
    owner: ownerId,
    name: overrides.name ?? "report.pdf",
    size: 1024,
    sha256: overrides.sha256 ?? "a".repeat(64),
    status: overrides.status ?? "ready",
    pageCount: overrides.pageCount ?? 2,
    chunkCount: overrides.chunkCount ?? 3,
    storageKey: `${ownerId}/doc.pdf`,
  });
}
