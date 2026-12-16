#!/usr/bin/env node
/**
 * End-to-end smoke against a running API, worker and RAG engine.
 *
 *   node scripts/smoke-api.mjs path/to/sample.pdf
 *
 * Registers a throwaway user, uploads the PDF, waits for processing, asks one question,
 * checks that the citation is verified, downloads the PDF and deletes the document. It
 * prints every step and exits non-zero on the first failure. Nothing is mocked.
 */
import { readFileSync } from "node:fs";

const base = (process.env.SMOKE_API_URL ?? "http://127.0.0.1:4012").replace(/\/$/, "");
const pdfPath = process.argv[2];
if (!pdfPath) {
  console.error("usage: node scripts/smoke-api.mjs <path-to.pdf>");
  process.exit(2);
}

let cookie = "";
let csrf = "";
const steps = [];

function log(message) {
  steps.push(message);
  console.log(`- ${message}`);
}

async function call(path, options = {}) {
  const headers = { ...(options.headers ?? {}) };
  if (cookie) {
    headers.cookie = cookie;
  }
  if (options.method && options.method !== "GET" && csrf) {
    headers["x-csrf-token"] = csrf;
  }
  if (options.body && !(options.body instanceof FormData)) {
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch(`${base}${path}`, { ...options, headers });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  if (setCookie.length > 0) {
    cookie = setCookie[0].split(";")[0];
  }
  return response;
}

async function json(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return { raw: text };
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function waitForReady(documentId, timeoutMs = 180_000) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < timeoutMs) {
    const response = await call(`/api/documents/${documentId}`);
    const body = await json(response);
    const status = body?.document?.status ?? "unknown";
    if (status !== last) {
      log(`status: ${status}`);
      last = status;
    }
    if (status === "ready") {
      return body.document;
    }
    if (status === "failed") {
      throw new Error(`processing failed: ${body.document.error}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error("timed out waiting for processing");
}

async function main() {
  const health = await call("/api/health");
  const healthBody = await json(health);
  assert(health.ok, `API health is not ok: ${JSON.stringify(healthBody)}`);
  log(`health ok, rag=${healthBody.rag?.ok}`);

  const email = `smoke-${Date.now()}@example.com`;
  const registered = await call("/api/auth/register", {
    method: "POST",
    body: { email, password: "Password12345", name: "Smoke Test" },
  });
  const registration = await json(registered);
  assert(registered.status === 201, `register failed: ${JSON.stringify(registration)}`);
  csrf = registration.csrfToken;
  log(`registered ${email}`);

  const form = new FormData();
  form.append("file", new Blob([readFileSync(pdfPath)], { type: "application/pdf" }), "smoke.pdf");
  const uploaded = await call("/api/documents", { method: "POST", body: form });
  const upload = await json(uploaded);
  assert(uploaded.status === 202, `upload failed: ${JSON.stringify(upload)}`);
  const documentId = upload.document._id;
  log(`uploaded ${documentId} (${upload.document.size} bytes)`);

  const ready = await waitForReady(documentId);
  log(`ready: ${ready.pageCount} pages, ${ready.chunkCount} chunks`);

  const created = await call("/api/conversations", {
    method: "POST",
    body: { title: "Smoke", documentIds: [documentId] },
  });
  const conversation = await json(created);
  assert(created.status === 201, `conversation failed: ${JSON.stringify(conversation)}`);

  const asked = await call(`/api/conversations/${conversation.conversation._id}/messages`, {
    method: "POST",
    body: { question: "What was the 24-hour rainfall depth at Tistung?" },
  });
  const answer = await json(asked);
  assert(asked.status === 201, `chat failed: ${JSON.stringify(answer)}`);
  assert(answer.assistantMessage.status === "verified", `status=${answer.assistantMessage.status}`);
  const citation = answer.assistantMessage.citations[0];
  assert(citation?.verified === true, "no verified citation");
  assert(citation.documentId === documentId, "citation names a different document");
  log(`answer: ${answer.assistantMessage.content.replace(/\s+/g, " ").slice(0, 140)}`);
  log(`citation: p.${citation.page} ${citation.quote.slice(0, 80)}`);

  const downloaded = await call(`/api/documents/${documentId}/file`);
  const bytes = Buffer.from(await downloaded.arrayBuffer());
  assert(downloaded.ok, "download failed");
  assert(
    downloaded.headers.get("content-type")?.includes("application/pdf"),
    "download is not a PDF",
  );
  log(`downloaded ${bytes.length} bytes`);

  const deleted = await call(`/api/documents/${documentId}`, { method: "DELETE" });
  assert(deleted.status === 204, `delete failed: ${deleted.status}`);
  const list = await json(await call("/api/documents"));
  assert(!list.documents.some((item) => item._id === documentId), "document still listed");
  log("deleted and no longer listed");

  console.log(`\nSMOKE PASSED (${steps.length} steps)`);
}

main().catch((error) => {
  console.error(`\nSMOKE FAILED: ${error.message}`);
  process.exit(1);
});
