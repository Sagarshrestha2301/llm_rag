import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import path from "node:path";
import { clearDatabase, signUp, startDatabase, stopDatabase, type TestSession } from "./helpers.js";
import { DocumentModel, ProcessingJob } from "../src/models/index.js";
import * as rag from "../src/services/ragClient.js";

vi.mock("../src/services/ragClient.js", () => ({
  processDocument: vi.fn(),
  deleteDocument: vi.fn(async () => ({ removed: [] })),
  chat: vi.fn(),
  streamChat: vi.fn(),
  health: vi.fn(async () => ({ ok: true })),
}));

const { processDocumentJob } = await import("../src/jobs/documentProcessor.js");
const processDocument = vi.mocked(rag.processDocument);
const deleteDocument = vi.mocked(rag.deleteDocument);

beforeAll(startDatabase);
afterAll(stopDatabase);

let alice: TestSession;

function processResult(overrides: Partial<rag.RagProcessResult> = {}): rag.RagProcessResult {
  return {
    user_id: alice.user.id,
    document_id: "doc",
    document_name: "report.pdf",
    page_count: 3,
    chunk_count: 11,
    vector_count: 11,
    sha256: "a".repeat(64),
    ocr_pages: 0,
    unreadable_pages: [],
    seconds: 1.2,
    ...overrides,
  };
}

async function queuedDocument(overrides: Record<string, unknown> = {}) {
  const document = await DocumentModel.create({
    owner: alice.user.id,
    name: "report.pdf",
    size: 1024,
    sha256: "a".repeat(64),
    status: "pending",
    storageKey: `${alice.user.id}/doc.pdf`,
    ...overrides,
  });
  await ProcessingJob.create({
    owner: alice.user.id,
    document: document._id,
    status: "queued",
  });
  return document;
}

beforeEach(async () => {
  await clearDatabase();
  processDocument.mockReset();
  deleteDocument.mockReset();
  deleteDocument.mockResolvedValue({ removed: [] });
  alice = await signUp("alice@example.com", "Password12345", "Alice");
});

describe("document processor", () => {
  it("indexes the PDF as the owner and marks the document ready", async () => {
    const document = await queuedDocument();
    processDocument.mockResolvedValue(processResult({ document_id: String(document._id) }));

    await processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) });

    expect(processDocument).toHaveBeenCalledWith({
      userId: alice.user.id,
      documentId: String(document._id),
      documentName: "report.pdf",
      pdfPath: path.resolve(process.env.STORAGE_ROOT!, alice.user.id, "doc.pdf"),
      sha256: "a".repeat(64),
    });

    const updated = await DocumentModel.findById(document._id).lean();
    expect(updated?.status).toBe("ready");
    expect(updated?.pageCount).toBe(3);
    expect(updated?.chunkCount).toBe(11);
    expect(updated?.error).toBe("");
    expect(updated?.indexedAt).toBeInstanceOf(Date);

    const job = await ProcessingJob.findOne({ document: document._id }).lean();
    expect(job?.status).toBe("succeeded");
    expect(job?.attempts).toBe(1);
  });

  it("records the failure and rethrows so the queue can retry", async () => {
    const document = await queuedDocument();
    processDocument.mockRejectedValue(new Error("engine rejected the PDF"));

    await expect(
      processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) }),
    ).rejects.toThrow("engine rejected the PDF");

    const updated = await DocumentModel.findById(document._id).lean();
    expect(updated?.status).toBe("failed");
    expect(updated?.error).toContain("engine rejected the PDF");

    const job = await ProcessingJob.findOne({ document: document._id }).lean();
    expect(job?.status).toBe("failed");
  });

  it("can succeed on the retry after a failure", async () => {
    const document = await queuedDocument();
    processDocument.mockRejectedValueOnce(new Error("temporary outage"));
    processDocument.mockResolvedValueOnce(processResult());

    await expect(
      processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) }),
    ).rejects.toThrow("temporary outage");
    await processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) });

    const updated = await DocumentModel.findById(document._id).lean();
    expect(updated?.status).toBe("ready");
    const job = await ProcessingJob.findOne({ document: document._id }).lean();
    expect(job?.status).toBe("succeeded");
    expect(job?.attempts).toBe(2);
  });

  it("removes what it indexed when the document was deleted mid-flight", async () => {
    const document = await queuedDocument();
    processDocument.mockImplementation(async () => {
      await DocumentModel.deleteOne({ _id: document._id });
      return processResult();
    });

    await processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) });

    expect(deleteDocument).toHaveBeenCalledWith({
      userId: alice.user.id,
      documentId: String(document._id),
    });
    expect(await DocumentModel.findById(document._id)).toBeNull();
  });

  it("does nothing for an already-ready document", async () => {
    const document = await queuedDocument({ status: "ready" });
    await processDocumentJob({ ownerId: alice.user.id, documentId: String(document._id) });
    expect(processDocument).not.toHaveBeenCalled();
  });

  it("ignores a document that no longer exists", async () => {
    await processDocumentJob({ ownerId: alice.user.id, documentId: "6650f1c2a4b8c9d1e2f3a4b5" });
    expect(processDocument).not.toHaveBeenCalled();
  });
});
