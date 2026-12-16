import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "../../lib/api";
import type { Conversation, Message } from "../../types";

export const conversationsKey = ["conversations"] as const;
export const messagesKey = (conversationId: string) => ["messages", conversationId] as const;

export function useConversations() {
  return useQuery({
    queryKey: conversationsKey,
    queryFn: async () =>
      (await apiRequest<{ conversations: Conversation[] }>("/api/conversations")).conversations,
  });
}

export function useConversation(conversationId: string | undefined) {
  return useQuery({
    queryKey: ["conversation", conversationId],
    enabled: Boolean(conversationId),
    queryFn: async () =>
      (await apiRequest<{ conversation: Conversation }>(`/api/conversations/${conversationId}`)).conversation,
  });
}

export function useMessages(conversationId: string | undefined) {
  return useQuery({
    queryKey: messagesKey(conversationId ?? ""),
    enabled: Boolean(conversationId),
    queryFn: async () =>
      (await apiRequest<{ messages: Message[] }>(`/api/conversations/${conversationId}/messages`)).messages,
  });
}

export function useCreateConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { title?: string; documentIds?: string[] }) =>
      (
        await apiRequest<{ conversation: Conversation }>("/api/conversations", {
          method: "POST",
          body: input,
        })
      ).conversation,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: conversationsKey });
    },
  });
}

export function useUpdateConversation(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: { title?: string; documentIds?: string[] }) =>
      (
        await apiRequest<{ conversation: Conversation }>(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          body: patch,
        })
      ).conversation,
    onSuccess: (conversation) => {
      queryClient.setQueryData(["conversation", conversationId], conversation);
      void queryClient.invalidateQueries({ queryKey: conversationsKey });
    },
  });
}

export function useDeleteConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (conversationId: string) =>
      apiRequest<void>(`/api/conversations/${conversationId}`, { method: "DELETE" }),
    onSuccess: (_data, conversationId) => {
      queryClient.removeQueries({ queryKey: messagesKey(conversationId) });
      queryClient.removeQueries({ queryKey: ["conversation", conversationId] });
      void queryClient.invalidateQueries({ queryKey: conversationsKey });
    },
  });
}
