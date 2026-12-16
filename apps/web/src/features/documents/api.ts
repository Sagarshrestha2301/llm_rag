import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "../../lib/api";
import type { DocumentRecord } from "../../types";

export const documentsKey = ["documents"] as const;

export function useDocuments() {
  return useQuery({
    queryKey: documentsKey,
    queryFn: async () => (await apiRequest<{ documents: DocumentRecord[] }>("/api/documents")).documents,
    refetchInterval: (query) => {
      const data = query.state.data as DocumentRecord[] | undefined;
      const active = data?.some((doc) => doc.status === "pending" || doc.status === "processing");
      return active ? 2000 : false;
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (documentId: string) =>
      apiRequest<void>(`/api/documents/${documentId}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: documentsKey });
      void queryClient.invalidateQueries({ queryKey: ["conversations"] });
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
  });
}

export function isProcessing(status: string): boolean {
  return status === "pending" || status === "processing";
}
