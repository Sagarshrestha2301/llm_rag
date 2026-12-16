import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileUp, RefreshCw, UploadCloud, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { errorMessage } from "../../lib/api";
import { uploadDocument } from "../../lib/upload";
import { formatBytes } from "../../lib/utils";
import { documentsKey } from "./api";

interface UploadItem {
  id: string;
  file: File;
  progress: number;
  state: "uploading" | "done" | "error";
  error?: string;
  documentId?: string;
}

function validateFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return "Only PDF files are accepted";
  }
  if (file.size === 0) {
    return "The file is empty";
  }
  return null;
}

export function UploadPanel({ onUploaded }: { onUploaded?: () => void }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);

  const updateItem = (id: string, patch: Partial<UploadItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const runUpload = async (item: UploadItem) => {
    updateItem(item.id, { state: "uploading", progress: 0, error: undefined });
    try {
      const result = await uploadDocument(item.file, {
        onProgress: (progress) => updateItem(item.id, { progress }),
      });
      updateItem(item.id, { state: "done", progress: 100, documentId: result.document.id });
      void queryClient.invalidateQueries({ queryKey: documentsKey });
      onUploaded?.();
    } catch (error) {
      updateItem(item.id, { state: "error", error: errorMessage(error) });
    }
  };

  const handleFiles = (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    const nextRejected: string[] = [];
    const nextItems: UploadItem[] = [];
    for (const file of files) {
      const problem = validateFile(file);
      if (problem) {
        nextRejected.push(`${file.name}: ${problem}`);
        continue;
      }
      nextItems.push({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
        file,
        progress: 0,
        state: "uploading",
      });
    }
    setRejected(nextRejected);
    if (nextItems.length > 0) {
      setItems((current) => [...nextItems, ...current]);
      for (const item of nextItems) {
        void runUpload(item);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length > 0) {
            handleFiles(event.dataTransfer.files);
          }
        }}
        className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
          dragging ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-slate-50/60"
        }`}
      >
        <UploadCloud className="h-8 w-8 text-indigo-500" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-slate-800">Drag and drop PDF files here</p>
          <p className="mt-1 text-xs text-slate-500">
            Or choose one or more PDFs from your computer. Each file is processed in the background.
          </p>
        </div>
        <input
          ref={inputRef}
          id="document-upload-input"
          type="file"
          accept="application/pdf,.pdf"
          multiple
          className="sr-only"
          onChange={(event) => {
            if (event.target.files?.length) {
              handleFiles(event.target.files);
            }
            event.target.value = "";
          }}
        />
        <Button variant="outline" onClick={() => inputRef.current?.click()}>
          <FileUp className="h-4 w-4" /> Choose PDFs
        </Button>
      </div>

      {rejected.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {rejected.map((message) => (
            <p key={message}>{message}</p>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <ul className="space-y-2" aria-label="Upload results">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">{item.file.name}</p>
                <p className="text-xs text-slate-500">{formatBytes(item.file.size)}</p>
              </div>
              <div className="flex items-center gap-3">
                {item.state === "uploading" && (
                  <div className="flex items-center gap-2">
                    <div
                      className="h-2 w-32 overflow-hidden rounded-full bg-slate-200"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={item.progress}
                      aria-label={`Uploading ${item.file.name}`}
                    >
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                    <span className="w-10 text-right text-xs text-slate-500">{item.progress}%</span>
                  </div>
                )}
                {item.state === "done" && (
                  <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Uploaded — processing queued
                  </span>
                )}
                {item.state === "error" && (
                  <div className="flex items-center gap-2">
                    <span className="flex items-center gap-1 text-xs font-medium text-rose-700">
                      <XCircle className="h-4 w-4" /> {item.error}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => void runUpload(item)}>
                      <RefreshCw className="h-3 w-3" /> Retry
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
