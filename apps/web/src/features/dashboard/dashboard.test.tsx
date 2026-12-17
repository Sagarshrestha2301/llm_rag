import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json, mockApi, renderAt } from "../../test/utils";
import { DashboardPage } from "./DashboardPage";

const docs = [
  {
    _id: "d1",
    id: "d1",
    name: "flood.pdf",
    size: 1024,
    sha256: "a".repeat(64),
    pageCount: 3,
    chunkCount: 10,
    status: "ready",
    createdAt: "2026-12-16T10:00:00.000Z",
    updatedAt: "2026-12-16T10:00:00.000Z",
  },
  {
    _id: "d2",
    id: "d2",
    name: "processing.pdf",
    size: 1024,
    sha256: "b".repeat(64),
    pageCount: 0,
    chunkCount: 0,
    status: "processing",
    createdAt: "2026-12-16T10:01:00.000Z",
    updatedAt: "2026-12-16T10:01:00.000Z",
  },
  {
    _id: "d3",
    id: "d3",
    name: "broken.pdf",
    size: 1024,
    sha256: "c".repeat(64),
    pageCount: 0,
    chunkCount: 0,
    status: "failed",
    error: "bad pdf",
    createdAt: "2026-12-16T10:02:00.000Z",
    updatedAt: "2026-12-16T10:02:00.000Z",
  },
];

const conversation = {
  _id: "c1",
  id: "c1",
  title: "Flood damage summary",
  allDocuments: true,
  documentIds: [],
  lastMessageAt: "2026-12-16T10:05:00.000Z",
  createdAt: "2026-12-16T10:04:00.000Z",
  updatedAt: "2026-12-16T10:05:00.000Z",
};

describe("DashboardPage", () => {
  it("computes statistics from real API data", async () => {
    mockApi({
      "GET /api/documents": () => json({ documents: docs }),
      "GET /api/conversations": () => json({ conversations: [conversation] }),
      "GET /api/usage": () =>
        json({ usage: { requests: 7, promptTokens: 1234, completionTokens: 56 }, recent: [] }),
    });
    renderAt({ path: "/dashboard", element: <DashboardPage /> });

    expect(await screen.findByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("flood.pdf")).toBeInTheDocument();
    expect(screen.getByText("Flood damage summary")).toBeInTheDocument();
    expect(screen.getByText("7 chat requests")).toBeInTheDocument();
    expect(screen.queryByText(/Prompt tokens/)).not.toBeInTheDocument();

    const stat = (label: string) => document.querySelector(`[data-stat="${label}"]`)?.textContent;
    expect(stat("Documents")).toContain("3");
    expect(stat("Ready")).toContain("1");
    expect(stat("Preparing")).toContain("1");
    expect(stat("Failed")).toContain("1");
  });

  it("shows empty states for a new account", async () => {
    mockApi({
      "GET /api/documents": () => json({ documents: [] }),
      "GET /api/conversations": () => json({ conversations: [] }),
      "GET /api/usage": () =>
        json({ usage: { requests: 0, promptTokens: 0, completionTokens: 0 }, recent: [] }),
    });
    renderAt({ path: "/dashboard", element: <DashboardPage /> });

    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
    expect(screen.getByText("No conversations yet")).toBeInTheDocument();
  });

  it("shows an error state when the API fails", async () => {
    mockApi({
      "GET /api/documents": () =>
        json({ error: { code: "upstream_error", message: "Database is unavailable" } }, 502),
      "GET /api/conversations": () => json({ conversations: [] }),
      "GET /api/usage": () =>
        json({ usage: { requests: 0, promptTokens: 0, completionTokens: 0 }, recent: [] }),
    });
    renderAt({ path: "/dashboard", element: <DashboardPage /> });
    expect(await screen.findByText("Could not load your dashboard")).toBeInTheDocument();
  });
});
