import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  app,
  clearDatabase,
  signUp,
  startDatabase,
  stopDatabase,
  type TestSession,
} from "./helpers.js";
import { DocumentModel, ProcessingJob } from "../src/models/index.js";
import { enqueueDocumentProcessing } from "../src/queue/index.js";

vi.mock("../src/queue/index.js", () => ({
  enqueueDocumentProcessing: vi.fn(async () => {}),
  closeQueue: vi.fn(async () => {}),
  DOCUMENT_QUEUE: "document-processing",
}));

const enqueue = vi.mocked(enqueueDocumentProcessing);

function pdfBuffer(marker = "doc"): Buffer {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n% ${marker}\ntrailer<</Root 1 0 R>>\nstartxref\n0\n%%EOF\n`,
    "latin1",
  );
}

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;
let bob: TestSession;

beforeEach(async () => {
  await clearDatabase();
  enqueue.mockClear();
  alice = await signUp("alice@example.com", "Password12345", "Alice");
  bob = await signUp("bob@example.com", "Password12345", "Bob");
});

function upload(session: TestSession, body: Buffer, name = "report.pdf") {
  return session.agent
    .post("/api/documents")
    .set("x-csrf-token", session.csrf)
    .attach("file", body, { filename: name, contentType: "application/pdf" });
}

describe("document upload", () => {
  it("stores the PDF, queues a job and reports pending status", async () => {
    const body = pdfBuffer("alice");
    const response = await upload(alice, body, "Annual Report.pdf");

    expect(response.status).toBe(202);
    expect(response.body.processing).toBe(true);
    expect(response.body.document.status).toBe("pending");
    expect(response.body.document.name).toBe("Annual Report.pdf");
    expect(response.body.document.size).toBe(body.length);
    expect(response.body.document.sha256).toMatch(/^[a-f0-9]{64}$/);

    const documentId = response.body.document._id;
    expect(enqueue).toHaveBeenCalledWith({ ownerId: alice.user.id, documentId });

    const stored = await readFile(
      path.resolve(process.env.STORAGE_ROOT!, alice.user.id, `${documentId}.pdf`),
    );
    expect(stored.equals(body)).toBe(true);

    const job = await ProcessingJob.findOne({ document: documentId }).lean();
    expect(job?.status).toBe("queued");
    expect(String(job?.owner)).toBe(alice.user.id);
  });

  it("rejects bytes that are not a PDF, whatever the file name says", async () => {
    const response = await upload(alice, Buffer.from("This is definitely not a PDF"));
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/not a valid PDF/i);
    expect(await DocumentModel.countDocuments()).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("rejects a non-pdf extension before reading the content", async () => {
    const response = await upload(alice, pdfBuffer("named"), "notes.txt");
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/\.pdf/i);
    expect(await DocumentModel.countDocuments()).toBe(0);
  });

  it("rejects a PDF without a trailer", async () => {
    const body = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n");
    const response = await upload(alice, Buffer.concat([body, Buffer.alloc(100, 32)]));
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/%%EOF/);
  });

  it("rejects an upload above the size limit with 413", async () => {
    const body = Buffer.concat([
      Buffer.from("%PDF-1.4\n"),
      Buffer.alloc(150_000, 32),
      Buffer.from("\n%%EOF\n"),
    ]);
    const response = await upload(alice, body);
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("payload_too_large");
    expect(await DocumentModel.countDocuments()).toBe(0);
  });

  it("deduplicates identical bytes per user but not across users", async () => {
    const body = pdfBuffer("same-bytes");
    const first = await upload(alice, body, "one.pdf");
    expect(first.status).toBe(202);

    const second = await upload(alice, body, "copy.pdf");
    expect(second.status).toBe(409);
    expect(await DocumentModel.countDocuments({ owner: alice.user.id })).toBe(1);

    const other = await upload(bob, body, "one.pdf");
    expect(other.status).toBe(202);
    expect(await DocumentModel.countDocuments({ owner: bob.user.id })).toBe(1);
  });

  it("enforces the per-user document quota", async () => {
    for (let index = 0; index < 5; index += 1) {
      const response = await upload(alice, pdfBuffer(`quota-${index}`), `q${index}.pdf`);
      expect(response.status).toBe(202);
    }
    const overflow = await upload(alice, pdfBuffer("quota-5"), "q5.pdf");
    expect(overflow.status).toBe(409);
    expect(overflow.body.error.message).toMatch(/limit/i);
    expect(await DocumentModel.countDocuments({ owner: alice.user.id })).toBe(5);
  });

  it("requires authentication and a CSRF token", async () => {
    const anonymous = await (await import("supertest")).default(app)
      .post("/api/documents")
      .attach("file", pdfBuffer(), { filename: "a.pdf", contentType: "application/pdf" });
    expect(anonymous.status).toBe(401);

    const noCsrf = await alice.agent
      .post("/api/documents")
      .attach("file", pdfBuffer("csrf"), { filename: "a.pdf", contentType: "application/pdf" });
    expect(noCsrf.status).toBe(403);
    expect(await DocumentModel.countDocuments()).toBe(0);
  });

  it("does not let one user see another user's uploaded document", async () => {
    const response = await upload(alice, pdfBuffer("private"));
    const documentId = response.body.document._id;

    expect((await bob.agent.get(`/api/documents/${documentId}`)).status).toBe(404);
    expect((await bob.agent.get(`/api/documents/${documentId}/file`)).status).toBe(404);
  });

  it("reduces a path-like file name to its base name and stores it under the owner", async () => {
    const response = await upload(alice, pdfBuffer("traversal"), "../../etc/Annual Report.pdf");
    expect(response.status).toBe(202);
    expect(response.body.document.name).toBe("Annual Report.pdf");

    const documentId = response.body.document._id;
    const stored = await readFile(
      path.resolve(process.env.STORAGE_ROOT!, alice.user.id, `${documentId}.pdf`),
    );
    expect(stored.length).toBeGreaterThan(0);
  });

  it("accepts an upper-case .PDF extension", async () => {
    const response = await upload(alice, pdfBuffer("upper"), "Report.PDF");
    expect(response.status).toBe(202);
    expect(response.body.document.name).toBe("Report.PDF");
  });

  it("rejects an over-long file name", async () => {
    const response = await upload(alice, pdfBuffer("long"), `${'a'.repeat(520)}.pdf`);
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/too long/i);
    expect(await DocumentModel.countDocuments()).toBe(0);
  });

  it("rejects a multipart body without a file field", async () => {
    const response = await alice.agent
      .post("/api/documents")
      .set("x-csrf-token", alice.csrf)
      .field("note", "no file here");
    expect(response.status).toBe(400);
    expect(response.body.error.message).toMatch(/Attach a PDF/i);
    expect(await DocumentModel.countDocuments()).toBe(0);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
