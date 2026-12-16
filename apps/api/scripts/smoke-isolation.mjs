#!/usr/bin/env node
/**
 * Live two-user isolation smoke against a running API, worker and RAG engine.
 *
 *   node scripts/smoke-isolation.mjs
 *
 * Builds two distinct real PDFs in memory (no fixture files), registers two throwaway
 * users and walks the ten mandatory multi-user isolation checks end to end: retrieval,
 * streaming, cache, PDF access, conversations, deletion and citations. Nothing is mocked.
 * Set SMOKE_API_URL when the API is not on http://127.0.0.1:4012.
 */
const base = (process.env.SMOKE_API_URL ?? "http://127.0.0.1:4012").replace(/\/$/, "");

const ALICE_TEXT =
  "Flood report 1970. The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970. Of the 139 households surveyed, 71 were growers.";
const BOB_TEXT =
  "Agricultural survey. Rice yields in Chitwan rose after the monsoon because fertiliser subsidies were extended to smallholders.";

const steps = [];

function log(message) {
  steps.push(message);
  console.log(`- ${message}`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function escapePdf(text) {
  return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** A one-page PDF with wrapped Helvetica text and a correct cross-reference table. */
function makePdf(text) {
  const words = text.split(/\s+/);
  const lines = [];
  let current = "";
  for (const word of words) {
    if (current && `${current} ${word}`.length > 68) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) {
    lines.push(current);
  }
  const content = [
    "BT",
    "/F1 12 Tf",
    "72 720 Td",
    "16 TL",
    ...lines.flatMap((line) => [`(${escapePdf(line)}) Tj`, "T*"]),
    "ET",
    "",
  ].join("\n");

  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookie = "";
    this.csrf = "";
  }

  async call(path, options = {}) {
    const headers = { ...(options.headers ?? {}) };
    if (this.cookie) {
      headers.cookie = this.cookie;
    }
    if (options.method && options.method !== "GET" && this.csrf) {
      headers["x-csrf-token"] = this.csrf;
    }
    let body = options.body;
    if (body && !(body instanceof FormData)) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(body);
    }
    const response = await fetch(`${base}${path}`, { ...options, headers, body });
    const setCookie = response.headers.getSetCookie?.() ?? [];
    if (setCookie.length > 0) {
      this.cookie = setCookie[0].split(";")[0];
    }
    return response;
  }

  async register(tag) {
    const email = `${tag}-${Date.now()}@example.com`;
    const response = await this.call("/api/auth/register", {
      method: "POST",
      body: { email, password: "Password12345", name: tag },
    });
    const payload = await json(response);
    assert(response.status === 201, `${this.label} register failed: ${JSON.stringify(payload)}`);
    this.csrf = payload.csrfToken;
    log(`registered ${this.label} (${email})`);
  }

  async upload(name, pdf) {
    const form = new FormData();
    form.append("file", new Blob([pdf], { type: "application/pdf" }), name);
    const response = await this.call("/api/documents", { method: "POST", body: form });
    const payload = await json(response);
    assert(response.status === 202, `${this.label} upload failed: ${JSON.stringify(payload)}`);
    return payload.document._id;
  }

  async waitForReady(documentId, timeoutMs = 180_000) {
    const started = Date.now();
    let last = "";
    while (Date.now() - started < timeoutMs) {
      const payload = await json(await this.call(`/api/documents/${documentId}`));
      const status = payload?.document?.status ?? "unknown";
      if (status !== last) {
        log(`${this.label} document ${status}`);
        last = status;
      }
      if (status === "ready") {
        return payload.document;
      }
      if (status === "failed") {
        throw new Error(`${this.label} processing failed: ${payload.document.error}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    throw new Error(`${this.label}: timed out waiting for processing`);
  }

  async createConversation(documentIds) {
    const response = await this.call("/api/conversations", {
      method: "POST",
      body: documentIds ? { documentIds } : {},
    });
    const payload = await json(response);
    assert(response.status === 201, `${this.label} conversation failed: ${JSON.stringify(payload)}`);
    return payload.conversation._id;
  }

  async ask(conversationId, question) {
    const response = await this.call(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      body: { question },
    });
    const payload = await json(response);
    return { status: response.status, payload };
  }

  async askStream(conversationId, question) {
    const response = await this.call(`/api/conversations/${conversationId}/messages/stream`, {
      method: "POST",
      body: { question },
    });
    assert(response.status === 200, `${this.label} stream status ${response.status}`);
    const raw = await response.text();
    const events = [];
    for (const block of raw.split("\n\n")) {
      let name = "";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) name = line.slice(6).trim();
        if (line.startsWith("data:")) data += line.slice(5).trim();
      }
      if (name) {
        events.push({ event: name, data: data ? JSON.parse(data) : null });
      }
    }
    const done = events.find((item) => item.event === "done");
    assert(done, `${this.label} stream had no done event: ${raw.slice(0, 300)}`);
    assert(!events.some((item) => item.event === "error"), `${this.label} stream errored`);
    return done.data;
  }
}

async function json(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return { raw: text };
  }
}

function citationsOf(message) {
  return message?.citations ?? [];
}

function assertCitationsBelongTo(message, documentId, missing) {
  const citations = citationsOf(message);
  assert(citations.length > 0, `${missing}: no citations`);
  for (const citation of citations) {
    assert(citation.documentId === documentId, `${missing}: citation names ${citation.documentId}`);
    assert(citation.verified === true, `${missing}: citation not verified`);
  }
}

async function main() {
  const health = await json(await fetch(`${base}/api/health`).then((r) => r));
  assert(health?.ok === true && health?.rag?.ok === true, `API/RAG not healthy: ${JSON.stringify(health)}`);
  log("API and RAG health ok");

  const alice = new Client("alice");
  const bob = new Client("bob");
  await alice.register("isolation-alice");
  await bob.register("isolation-bob");

  const alicePdf = makePdf(ALICE_TEXT);
  const bobPdf = makePdf(BOB_TEXT);
  const aliceDoc = await alice.upload("alice-flood.pdf", alicePdf);
  const bobDoc = await bob.upload("bob-rice.pdf", bobPdf);
  await alice.waitForReady(aliceDoc);
  await bob.waitForReady(bobDoc);
  log("both documents ready");

  const aliceConv = await alice.createConversation([aliceDoc]);
  const bobConv = await bob.createConversation([bobDoc]);

  // 1. User A can search PDF A (streaming path).
  const aliceStream = await alice.askStream(
    aliceConv,
    "What was the 24-hour rainfall depth at Tistung?",
  );
  const aliceTurn = aliceStream.assistantMessage;
  assert(aliceTurn, "stream done event has no assistant message");
  assert(aliceTurn.status === "verified", `1: alice status ${aliceTurn.status}`);
  assertCitationsBelongTo(aliceTurn, aliceDoc, "1");
  assert(aliceTurn.content.includes("540"), "1: alice answer lacks the 540 mm fact");
  log("1. user A searches PDF A (verified, streamed)");

  // 2. User B can search PDF B.
  const bobAsk = await bob.ask(bobConv, "What happened to rice yields in Chitwan?");
  assert(bobAsk.status === 201, `2: bob ask status ${bobAsk.status}`);
  const bobTurn = bobAsk.payload.assistantMessage;
  assert(bobTurn.status === "verified", `2: bob status ${bobTurn.status}`);
  assertCitationsBelongTo(bobTurn, bobDoc, "2");
  log("2. user B searches PDF B (verified)");

  // 3. User A cannot retrieve PDF B.
  const allAlice = await alice.createConversation(undefined);
  const aliceProbe = await alice.ask(
    allAlice,
    "What do the agricultural notes say about rice yields and fertiliser subsidies?",
  );
  assert(aliceProbe.status === 201, `3: alice probe status ${aliceProbe.status}`);
  const aliceProbeMessage = aliceProbe.payload.assistantMessage;
  assert(
    citationsOf(aliceProbeMessage).every((citation) => citation.documentId !== bobDoc),
    "3: alice answer cited Bob's document",
  );
  // The model may echo the question's own words in a refusal, so the leak check looks
  // for a fact that only appears in Bob's PDF, not for a phrase from the question.
  assert(
    !aliceProbeMessage.content.includes("Chitwan"),
    "3: alice answer leaked Bob's content",
  );
  const attach = await alice.call("/api/conversations", {
    method: "POST",
    body: { documentIds: [bobDoc] },
  });
  assert(attach.status === 400, `3: attaching Bob's document returned ${attach.status}`);
  log("3. user A cannot retrieve PDF B (scope stays Alice's)");

  // 4. User B cannot retrieve PDF A.
  const allBob = await bob.createConversation(undefined);
  const bobProbe = await bob.ask(allBob, "What was the 24-hour rainfall depth at Tistung?");
  assert(bobProbe.status === 201, `4: bob probe status ${bobProbe.status}`);
  const bobProbeMessage = bobProbe.payload.assistantMessage;
  assert(
    citationsOf(bobProbeMessage).every((citation) => citation.documentId !== aliceDoc),
    "4: bob answer cited Alice's document",
  );
  assert(!bobProbeMessage.content.includes("540 mm"), "4: bob answer leaked Alice's content");
  log("4. user B cannot retrieve PDF A (scope stays Bob's)");

  // 5. User A cannot access User B's PDF endpoint.
  for (const path of [`/api/documents/${bobDoc}`, `/api/documents/${bobDoc}/file`]) {
    const response = await alice.call(path);
    assert(response.status === 404, `5: alice GET ${path} returned ${response.status}`);
  }
  const bobFile = await bob.call(`/api/documents/${bobDoc}/file`);
  assert(bobFile.status === 200, `5: bob own file returned ${bobFile.status}`);
  log("5. user A gets 404 for Bob's document and PDF file");

  // 6. User A cannot read User B's conversation.
  assert((await alice.call(`/api/conversations/${bobConv}`)).status === 404, "6: GET conversation");
  assert(
    (await alice.call(`/api/conversations/${bobConv}/messages`)).status === 404,
    "6: GET messages",
  );
  assert(
    (
      await alice.call(`/api/conversations/${bobConv}`, {
        method: "PATCH",
        body: { title: "Hijacked" },
      })
    ).status === 404,
    "6: PATCH conversation",
  );
  assert(
    (
      await alice.call(`/api/conversations/${bobConv}/messages`, {
        method: "POST",
        body: { question: "Let me in" },
      })
    ).status === 404,
    "6: POST message",
  );
  assert(
    (await alice.call(`/api/conversations/${bobConv}`, { method: "DELETE" })).status === 404,
    "6: DELETE conversation",
  );
  const bobMessages = await json(await bob.call(`/api/conversations/${bobConv}/messages`));
  assert(bobMessages.messages.length === 2, `6: bob messages count ${bobMessages.messages.length}`);
  log("6. user A cannot read, rename, post to or delete Bob's conversation");

  // 7. User A cannot delete User B's document.
  const crossDelete = await alice.call(`/api/documents/${bobDoc}`, { method: "DELETE" });
  assert(crossDelete.status === 404, `7: cross delete returned ${crossDelete.status}`);
  const bobList = await json(await bob.call("/api/documents"));
  assert(bobList.documents.some((item) => item._id === bobDoc), "7: bob document vanished");
  assert((await bob.call(`/api/documents/${bobDoc}/file`)).status === 200, "7: bob file vanished");
  log("7. user A cannot delete Bob's document or its PDF");

  // 8. User A's answer cache cannot return User B's information. The same question is
  // asked by both users; each answer may be verified or a refusal, but it must never
  // carry the other user's facts or cite the other user's document.
  const sharedQuestion = "What were the findings?";
  const aliceCache = await alice.ask(aliceConv, sharedQuestion);
  assert(aliceCache.status === 201, `8: alice cache ask status ${aliceCache.status}`);
  const aliceCacheTurn = aliceCache.payload.assistantMessage;
  assert(
    citationsOf(aliceCacheTurn).every((citation) => citation.documentId === aliceDoc),
    "8: alice answer cited a foreign document",
  );
  const bobCache = await bob.ask(bobConv, sharedQuestion);
  assert(bobCache.status === 201, `8: bob cache ask status ${bobCache.status}`);
  const bobCacheTurn = bobCache.payload.assistantMessage;
  assert(
    citationsOf(bobCacheTurn).every((citation) => citation.documentId === bobDoc),
    "8: bob answer cited a foreign document",
  );
  assert(!bobCacheTurn.content.includes("540"), "8: bob received Alice's cached fact");
  assert(!aliceCacheTurn.content.includes("Chitwan"), "8: alice received Bob's cached fact");
  log("8. same question answered independently per user (no shared cache)");

  // 10. Citations point to the correct user's document, persisted as such.
  const aliceHistory = await json(await alice.call(`/api/conversations/${aliceConv}/messages`));
  for (const message of aliceHistory.messages) {
    for (const citation of citationsOf(message)) {
      assert(citation.documentId === aliceDoc, "10: alice persisted a foreign citation");
    }
  }
  const bobHistory = await json(await bob.call(`/api/conversations/${bobConv}/messages`));
  for (const message of bobHistory.messages) {
    for (const citation of citationsOf(message)) {
      assert(citation.documentId === bobDoc, "10: bob persisted a foreign citation");
    }
  }
  log("10. every stored citation points to its owner's document");

  // 9. Deleted documents disappear from retrieval.
  const deleteOwn = await alice.call(`/api/documents/${aliceDoc}`, { method: "DELETE" });
  assert(deleteOwn.status === 204, `9: alice own delete status ${deleteOwn.status}`);
  const afterDelete = await alice.ask(aliceConv, "What was the rainfall depth?");
  assert(afterDelete.status === 409, `9: ask after delete returned ${afterDelete.status}`);
  const bobUnaffected = await bob.call(`/api/documents/${bobDoc}/file`);
  assert(bobUnaffected.status === 200, "9: bob's document was affected by alice's delete");
  log("9. deleted document disappears from retrieval and leaves Bob untouched");

  console.log(`\nISOLATION SMOKE PASSED (${steps.length} steps)`);
}

main().catch((error) => {
  console.error(`\nISOLATION SMOKE FAILED: ${error.message}`);
  process.exit(1);
});
