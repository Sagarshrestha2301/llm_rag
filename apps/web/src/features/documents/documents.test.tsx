import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "../../lib/api";
import { empty, json, mockApi, renderAt } from "../../test/utils";
import { CitationViewerProvider } from "../pdf/CitationViewer";
import { DocumentsPage } from "./DocumentsPage";
import { UploadPanel } from "./UploadPanel";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { makeQueryClient } from "../../test/utils";

const readyDoc = {
  _id: "d1",
  id: "d1",
  name: "flood.pdf",
  size: 2048,
  sha256: "a".repeat(64),
  pageCount: 3,
  chunkCount: 11,
  status: "ready",
  error: "",
  indexedAt: "2026-12-16T10:00:00.000Z",
  createdAt: "2026-12-16T10:00:00.000Z",
  updatedAt: "2026-12-16T10:00:00.000Z",
};

const failedDoc = {
  ...readyDoc,
  _id: "d2",
  id: "d2",
  name: "broken.pdf",
  status: "failed",
  error: "The file could not be parsed as a PDF",
  pageCount: 0,
  chunkCount: 0,
};

function renderDocuments() {
  return renderAt({
    path: "/documents",
    element: (
      <CitationViewerProvider>
        <DocumentsPage />
      </CitationViewerProvider>
    ),
  });
}

describe("DocumentsPage", () => {
  it("shows page and chunk counts for ready documents and the error for failed ones", async () => {
    mockApi({
      "GET /api/documents": () => json({ documents: [readyDoc, failedDoc] }),
    });
    renderDocuments();

    expect(await screen.findByText("flood.pdf")).toBeInTheDocument();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText(/3 pages · 11 chunks/)).toBeInTheDocument();
    expect(screen.getByText("broken.pdf")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("The file could not be parsed as a PDF")).toBeInTheDocument();
  });

  it("shows an empty state when the user has no documents", async () => {
    mockApi({ "GET /api/documents": () => json({ documents: [] }) });
    renderDocuments();
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
  });

  it("shows an error state when loading fails", async () => {
    mockApi({
      "GET /api/documents": () =>
        json({ error: { code: "upstream_error", message: "Database is unavailable" } }, 502),
    });
    renderDocuments();
    expect(await screen.findByText("Could not load documents")).toBeInTheDocument();
    expect(screen.getByText("Database is unavailable")).toBeInTheDocument();
  });

  it("deletes a document only after confirmation and sends the CSRF header", async () => {
    const user = userEvent.setup();
    setCsrfToken("csrf-docs");
    let deleted = false;
    const { calls } = mockApi({
      "GET /api/documents": () => json({ documents: deleted ? [] : [readyDoc] }),
      "DELETE /api/documents/d1": () => {
        deleted = true;
        return empty(204);
      },
    });
    renderDocuments();

    await screen.findByText("flood.pdf");
    await user.click(screen.getByRole("button", { name: /Delete/ }));
    // Not deleted yet — confirmation is required.
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    await user.click(screen.getByRole("button", { name: "Confirm delete" }));

    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
    const deleteCall = calls.find((call) => call.method === "DELETE");
    expect(deleteCall?.path).toBe("/api/documents/d1");
    expect(deleteCall?.headers.get("X-CSRF-Token")).toBe("csrf-docs");
  });

  it("surfaces a delete failure without removing the row", async () => {
    const user = userEvent.setup();
    setCsrfToken("csrf-docs");
    mockApi({
      "GET /api/documents": () => json({ documents: [readyDoc] }),
      "DELETE /api/documents/d1": () =>
        json({ error: { code: "upstream_error", message: "Could not delete right now" } }, 502),
    });
    renderDocuments();

    await screen.findByText("flood.pdf");
    await user.click(screen.getByRole("button", { name: /Delete/ }));
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));

    expect(await screen.findByText("Could not delete right now")).toBeInTheDocument();
    expect(screen.getByText("flood.pdf")).toBeInTheDocument();
  });
});

class FakeXhr {
  static instances: FakeXhr[] = [];
  method = "";
  url = "";
  withCredentials = false;
  headers: Record<string, string> = {};
  status = 0;
  responseText = "";
  upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(key: string, value: string) {
    this.headers[key] = value;
  }
  send() {
    FakeXhr.instances.push(this);
    setTimeout(() => {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 });
      this.status = 202;
      this.responseText = JSON.stringify({
        document: { ...readyDoc, status: "pending" },
        jobId: "job-1",
        processing: true,
      });
      this.onload?.();
    }, 0);
  }
  abort() {
    this.onabort?.();
  }
}

describe("UploadPanel", () => {
  afterEach(() => {
    FakeXhr.instances = [];
    setCsrfToken("");
  });

  it("rejects non-PDF files before any upload starts", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const queryClient = makeQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <UploadPanel />
      </QueryClientProvider>,
    );

    const input = document.getElementById("document-upload-input") as HTMLInputElement;
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText(/notes.txt: Only PDF files are accepted/)).toBeInTheDocument();
    expect(FakeXhr.instances).toHaveLength(0);
  });

  it("uploads a PDF with progress and shows the success state", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    setCsrfToken("csrf-upload");
    const queryClient = makeQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <UploadPanel />
      </QueryClientProvider>,
    );

    const input = document.getElementById("document-upload-input") as HTMLInputElement;
    const file = new File(["%PDF-1.4 fake"], "report.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText("Uploaded. Preparing the document for search.")).toBeInTheDocument();
    const xhr = FakeXhr.instances[0];
    expect(xhr?.url).toContain("/api/documents");
    expect(xhr?.headers["X-CSRF-Token"]).toBe("csrf-upload");
    expect(xhr?.withCredentials).toBe(true);
  });

  it("shows an error with retry when the API rejects the upload", async () => {
    class RejectingXhr extends FakeXhr {
      send() {
        FakeXhr.instances.push(this);
        setTimeout(() => {
          this.status = 409;
          this.responseText = JSON.stringify({
            error: { code: "conflict", message: "You have already uploaded this PDF" },
          });
          this.onload?.();
        }, 0);
      }
    }
    vi.stubGlobal("XMLHttpRequest", RejectingXhr);
    const queryClient = makeQueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <UploadPanel />
      </QueryClientProvider>,
    );

    const input = document.getElementById("document-upload-input") as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["%PDF-1.4"], "dupe.pdf", { type: "application/pdf" })] },
    });

    expect(await screen.findByText("You have already uploaded this PDF")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry/ })).toBeInTheDocument();
    await waitFor(() => expect(FakeXhr.instances).toHaveLength(1));
  });
});
