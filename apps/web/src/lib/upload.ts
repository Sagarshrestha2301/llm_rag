import { apiUrl, ApiError, getCsrfToken, readError } from "./api";
import type { UploadResponse } from "../types";

export interface UploadProgressHandlers {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

/**
 * Multipart PDF upload via XMLHttpRequest so the browser reports real upload progress
 * (`fetch` has no upload progress event). Credentials and CSRF match the JSON client.
 */
export function uploadDocument(
  file: File,
  handlers: UploadProgressHandlers = {},
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl("/api/documents"));
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("X-CSRF-Token", getCsrfToken());

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && handlers.onProgress) {
        handlers.onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError(0, "network_error", "Upload failed: the API could not be reached."));
    };
    xhr.onabort = () => {
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    xhr.onload = async () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        handlers.onProgress?.(100);
        resolve(JSON.parse(xhr.responseText) as UploadResponse);
        return;
      }
      const response = new Response(xhr.responseText, { status: xhr.status });
      reject(await readError(response));
    };

    handlers.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}
