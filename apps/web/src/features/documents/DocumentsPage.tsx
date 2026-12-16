import { FileText, Eye, RefreshCw, Trash2, Upload, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { Alert, Card, EmptyState, Skeleton } from "../../components/ui/card";
import { errorMessage } from "../../lib/api";
import { formatBytes, formatRelativeTime } from "../../lib/utils";
import { useCitationViewer } from "../pdf/CitationViewer";
import { useDeleteDocument, useDocuments } from "./api";
import { StatusBadge } from "./StatusBadge";
import { UploadPanel } from "./UploadPanel";
import type { DocumentRecord } from "../../types";

function DocumentRow({ document }: { document: DocumentRecord }) {
  const { openCitation } = useCitationViewer();
  const remove = useDeleteDocument();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  const onDelete = async () => {
    setError("");
    try {
      await remove.mutateAsync(document.id);
      setConfirming(false);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  };

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
          <FileText className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{document.name}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <StatusBadge status={document.status} />
            <span>{formatBytes(document.size)}</span>
            {document.status === "ready" && (
              <span>
                {document.pageCount} {document.pageCount === 1 ? "page" : "pages"} · {document.chunkCount} chunks
              </span>
            )}
            <span>Uploaded {formatRelativeTime(document.createdAt)}</span>
          </div>
          {document.status === "failed" && document.error && (
            <p className="mt-1 text-xs text-rose-600">{document.error}</p>
          )}
          {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={document.status !== "ready"}
          onClick={() =>
            openCitation({ documentId: document.id, documentName: document.name, page: 1 })
          }
        >
          <Eye className="h-3.5 w-3.5" /> View PDF
        </Button>
        {confirming ? (
          <>
            <Button size="sm" variant="destructive" loading={remove.isPending} onClick={() => void onDelete()}>
              Confirm delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
        )}
      </div>
    </li>
  );
}

export function DocumentsPage() {
  const documentsQuery = useDocuments();
  const [showUpload, setShowUpload] = useState(false);
  const documents = documentsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Documents</h1>
          <p className="mt-1 text-sm text-slate-500">
            Upload PDFs and track processing. Only you can see your documents.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => void documentsQuery.refetch()} aria-label="Refresh documents">
            <RefreshCw className={`h-4 w-4 ${documentsQuery.isFetching ? "animate-spin" : ""}`} />
          </Button>
          <Button onClick={() => setShowUpload((value) => !value)}>
            <Upload className="h-4 w-4" /> {showUpload ? "Hide upload" : "Upload PDFs"}
          </Button>
        </div>
      </div>

      {showUpload && (
        <Card className="p-5">
          <UploadPanel />
        </Card>
      )}

      {documentsQuery.isPending && (
        <Card className="space-y-3 p-5">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-2/3" />
        </Card>
      )}

      {documentsQuery.isError && (
        <Alert title="Could not load documents">{errorMessage(documentsQuery.error)}</Alert>
      )}

      {documentsQuery.isSuccess && documents.length === 0 && (
        <EmptyState
          icon={<FileText className="h-8 w-8" />}
          title="No documents yet"
          description="Upload your first PDF to start asking grounded questions with page-level citations."
          action={
            <Button onClick={() => setShowUpload(true)}>
              <Upload className="h-4 w-4" /> Upload your first PDF
            </Button>
          }
        />
      )}

      {documents.length > 0 && (
        <Card>
          <ul className="divide-y divide-slate-200" aria-label="Uploaded documents">
            {documents.map((document) => (
              <DocumentRow key={document.id} document={document} />
            ))}
          </ul>
        </Card>
      )}

      {documents.some((doc) => doc.status === "pending" || doc.status === "processing") && (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing status refreshes automatically.
        </p>
      )}

      <p className="text-xs text-slate-500">
        Ready to ask questions?{" "}
        <Link to="/chat" className="font-medium text-indigo-600 hover:underline">
          Open the chat workspace
        </Link>
        .
      </p>
    </div>
  );
}
