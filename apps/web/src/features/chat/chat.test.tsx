import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { setCsrfToken } from "../../lib/api";
import { json, mockApi, renderAt, sse } from "../../test/utils";
import { CitationViewerProvider } from "../pdf/CitationViewer";
import { ChatPage } from "./ChatPage";

const conversation = {
  _id: "c1",
  id: "c1",
  title: "Rainfall question",
  allDocuments: true,
  documentIds: [],
  lastMessageAt: "2026-12-16T10:00:00.000Z",
  createdAt: "2026-12-16T09:59:00.000Z",
  updatedAt: "2026-12-16T10:00:00.000Z",
};

const documentRecord = {
  _id: "d1",
  id: "d1",
  name: "flood.pdf",
  size: 2048,
  sha256: "a".repeat(64),
  pageCount: 3,
  chunkCount: 11,
  status: "ready",
  error: "",
  createdAt: "2026-12-16T10:00:00.000Z",
  updatedAt: "2026-12-16T10:00:00.000Z",
};

const persistedTurn = {
  conversation: { ...conversation, title: "What was the 24-hour rainfall depth at Tistung?" },
  userMessage: {
    _id: "u1",
    role: "user",
    content: "What was the 24-hour rainfall depth at Tistung?",
    createdAt: "2026-12-16T10:00:00.000Z",
  },
  assistantMessage: {
    _id: "a1",
    role: "assistant",
    content: "The 24-hour rainfall depth at Tistung was 540 mm [1].",
    status: "verified",
    citations: [
      {
        n: 1,
        documentId: "d1",
        documentName: "flood.pdf",
        page: 2,
        quote: "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970.",
        verified: true,
      },
    ],
    createdAt: "2026-12-16T10:00:05.000Z",
  },
};

function renderChat(route: string) {
  const tree = (
    <CitationViewerProvider>
      <ChatPage />
    </CitationViewerProvider>
  );
  return renderAt({
    path: "/chat",
    route,
    element: tree,
    extraRoutes: [{ path: "/chat/:conversationId", element: tree }],
  });
}

describe("ChatPage", () => {
  afterEach(() => {
    setCsrfToken("");
  });

  it("renders conversation history with citations and opens the PDF viewer at the cited page", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      "GET /api/documents": () => json({ documents: [documentRecord] }),
      "GET /api/conversations": () => json({ conversations: [conversation] }),
      "GET /api/conversations/c1": () => json({ conversation }),
      "GET /api/conversations/c1/messages": () =>
        json({ messages: [persistedTurn.userMessage, persistedTurn.assistantMessage] }),
      "GET /api/documents/d1/file": () =>
        json({ error: { code: "not_found", message: "The PDF for this document is no longer stored" } }, 404),
    });
    renderChat("/chat/c1");

    expect(await screen.findByText("The 24-hour rainfall depth at Tistung was 540 mm [1].")).toBeInTheDocument();
    expect(screen.getByText("Quotations matched to page")).toBeInTheDocument();
    expect(screen.getByText("Quote found on page")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Open flood.pdf page 2 in PDF viewer/ }));

    const dialog = await screen.findByRole("dialog", { name: "flood.pdf" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId("pdf-page-indicator")).toHaveTextContent("Page 2");
    expect(
      screen.getByText("The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970."),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(calls.some((call) => call.path === "/api/documents/d1/file")).toBe(true);
    });
  });

  it("marks unverified citations explicitly and does not make them openable", async () => {
    mockApi({
      "GET /api/documents": () => json({ documents: [documentRecord] }),
      "GET /api/conversations": () => json({ conversations: [conversation] }),
      "GET /api/conversations/c1": () => json({ conversation }),
      "GET /api/conversations/c1/messages": () =>
        json({
          messages: [
            {
              _id: "a2",
              role: "assistant",
              content: "Unsupported answer [1].",
              status: "unverified",
              citations: [
                { n: 1, documentName: "flood.pdf", page: 3, quote: "Not on the page", verified: false },
              ],
              createdAt: "2026-12-16T10:00:05.000Z",
            },
          ],
        }),
    });
    renderChat("/chat/c1");

    expect(await screen.findByText("Quotation not confirmed")).toBeInTheDocument();
    expect(screen.getByText("Quote not confirmed")).toBeInTheDocument();
    expect(screen.getByText("Source could not be resolved")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /in PDF viewer/ })).not.toBeInTheDocument();
  });

  it("creates a conversation from a new chat and streams the answer", async () => {
    const user = userEvent.setup();
    setCsrfToken("csrf-stream");
    // Simulate the server persisting the turn as the stream finishes.
    let persistedMessages: unknown[] = [];
    const { calls } = mockApi({
      "GET /api/documents": () => json({ documents: [documentRecord] }),
      "GET /api/conversations": () => json({ conversations: [] }),
      "POST /api/conversations": () => json({ conversation }, 201),
      "GET /api/conversations/c1": () => json({ conversation }),
      "GET /api/conversations/c1/messages": () => json({ messages: persistedMessages }),
      "POST /api/conversations/c1/messages/stream": () => {
        persistedMessages = [persistedTurn.userMessage, persistedTurn.assistantMessage];
        return sse([
          { event: "start", data: { conversationId: "c1" } },
          { event: "token", data: { text: "The 24-hour rainfall depth " } },
          { event: "token", data: { text: "at Tistung was 540 mm [1]." } },
          { event: "done", data: persistedTurn },
        ]);
      },
      "POST /api/usage/refresh": () => json({}),
      "GET /api/usage": () =>
        json({ usage: { requests: 1, promptTokens: 10, completionTokens: 5 }, recent: [] }),
    });
    renderChat("/chat");

    const input = await screen.findByLabelText("Ask a question about your documents");
    await user.type(input, "What was the 24-hour rainfall depth at Tistung?");
    await user.click(screen.getByRole("button", { name: "Send question" }));

    expect(
      await screen.findByText("The 24-hour rainfall depth at Tistung was 540 mm [1]."),
    ).toBeInTheDocument();

    const createCall = calls.find((call) => call.method === "POST" && call.path === "/api/conversations");
    expect(createCall?.body).toEqual({ documentIds: [] });
    expect(createCall?.headers.get("X-CSRF-Token")).toBe("csrf-stream");

    const streamCall = calls.find((call) => call.path === "/api/conversations/c1/messages/stream");
    expect(streamCall?.headers.get("X-CSRF-Token")).toBe("csrf-stream");
    expect(streamCall?.body).toEqual({ question: "What was the 24-hour rainfall depth at Tistung?" });

    expect(await screen.findByText("Quotations matched to page")).toBeInTheDocument();
    expect(screen.getByText("Page 2")).toBeInTheDocument();
  });

  it("shows an error frame from the stream without persisting an assistant message", async () => {
    const user = userEvent.setup();
    mockApi({
      "GET /api/documents": () => json({ documents: [documentRecord] }),
      "GET /api/conversations": () => json({ conversations: [conversation] }),
      "GET /api/conversations/c1": () => json({ conversation }),
      "GET /api/conversations/c1/messages": () => json({ messages: [] }),
      "POST /api/conversations/c1/messages/stream": () =>
        sse([
          { event: "start", data: { conversationId: "c1" } },
          { event: "error", data: { message: "The document engine is unavailable" } },
        ]),
    });
    renderChat("/chat/c1");

    const input = await screen.findByLabelText("Ask a question about your documents");
    await user.type(input, "Any question");
    await user.click(screen.getByRole("button", { name: "Send question" }));

    expect(await screen.findByText("The document engine is unavailable")).toBeInTheDocument();
    // The failed question is shown but not persisted as an assistant answer.
    expect(screen.getByRole("button", { name: "Dismiss error" })).toBeInTheDocument();
  });

  it("shows the refusal answer for a not_found status", async () => {
    mockApi({
      "GET /api/documents": () => json({ documents: [documentRecord] }),
      "GET /api/conversations": () => json({ conversations: [conversation] }),
      "GET /api/conversations/c1": () => json({ conversation }),
      "GET /api/conversations/c1/messages": () =>
        json({
          messages: [
            {
              _id: "a3",
              role: "assistant",
              content: "I could not find that in your documents.",
              status: "not_found",
              citations: [],
              createdAt: "2026-12-16T10:00:05.000Z",
            },
          ],
        }),
    });
    renderChat("/chat/c1");
    expect(await screen.findByText("Not found in your documents")).toBeInTheDocument();
  });
});
