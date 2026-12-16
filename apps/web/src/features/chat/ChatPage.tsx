import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bot,
  FileSearch,
  Loader2,
  Menu,
  MessageSquare,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { Alert, Badge, EmptyState, Skeleton } from "../../components/ui/card";
import { Sheet } from "../../components/ui/sheet";
import { errorMessage } from "../../lib/api";
import { streamChat } from "../../lib/stream";
import type { Message } from "../../types";
import { useDocuments } from "../documents/api";
import {
  conversationsKey,
  messagesKey,
  useConversation,
  useConversations,
  useCreateConversation,
  useDeleteConversation,
  useMessages,
  useUpdateConversation,
} from "./api";
import { Composer } from "./Composer";
import { DocumentScopePicker } from "./DocumentScopePicker";
import { MessageBubble } from "./MessageBubble";

interface PendingTurn {
  question: string;
  text: string;
  streaming: boolean;
  error?: string;
}

function ConversationSidebar({
  activeId,
  onNavigate,
}: {
  activeId?: string;
  onNavigate?: () => void;
}) {
  const conversationsQuery = useConversations();
  const remove = useDeleteConversation();
  const navigate = useNavigate();

  const onDelete = async (id: string) => {
    await remove.mutateAsync(id);
    if (id === activeId) {
      navigate("/chat");
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="p-3">
        <Link
          to="/chat"
          onClick={onNavigate}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 text-sm font-medium text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" /> New conversation
        </Link>
      </div>
      <div className="dm-scroll flex-1 overflow-y-auto px-2 pb-3">
        {conversationsQuery.isPending && (
          <div className="space-y-2 p-1">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-3/4" />
          </div>
        )}
        {conversationsQuery.isError && (
          <p className="p-2 text-xs text-rose-600">{errorMessage(conversationsQuery.error)}</p>
        )}
        {conversationsQuery.isSuccess && conversationsQuery.data.length === 0 && (
          <p className="p-3 text-xs text-slate-500">No conversations yet.</p>
        )}
        <ul className="space-y-1" aria-label="Conversations">
          {conversationsQuery.data?.map((conversation) => {
            const active = conversation._id === activeId;
            return (
              <li key={conversation._id} className="group flex items-center gap-1">
                <Link
                  to={`/chat/${conversation._id}`}
                  onClick={onNavigate}
                  className={`min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm ${
                    active
                      ? "bg-indigo-50 font-medium text-indigo-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {conversation.title || "Untitled conversation"}
                </Link>
                <button
                  type="button"
                  aria-label={`Delete conversation ${conversation.title}`}
                  onClick={() => void onDelete(conversation._id)}
                  className="rounded-md p-1.5 text-slate-400 opacity-100 hover:bg-rose-50 hover:text-rose-600 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function ChatPage() {
  const { conversationId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const documentsQuery = useDocuments();
  const documents = documentsQuery.data ?? [];
  const conversationQuery = useConversation(conversationId);
  const messagesQuery = useMessages(conversationId);
  const createConversation = useCreateConversation();
  const updateConversation = useUpdateConversation(conversationId ?? "");
  const deleteConversation = useDeleteConversation();

  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newChatDocIds, setNewChatDocIds] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingTurn | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const autoSentRef = useRef<string | null>(null);

  const clearWatchers = useCallback(() => {
    for (const timer of timersRef.current) {
      window.clearInterval(timer);
      window.clearTimeout(timer);
    }
    timersRef.current = [];
  }, []);

  const invalidateConversation = useCallback(
    (id: string) => {
      void queryClient.invalidateQueries({ queryKey: messagesKey(id) });
      void queryClient.invalidateQueries({ queryKey: ["conversation", id] });
      void queryClient.invalidateQueries({ queryKey: conversationsKey });
      void queryClient.invalidateQueries({ queryKey: ["usage"] });
    },
    [queryClient],
  );

  /** After a client-side abort the server still completes and persists the turn. Poll for it. */
  const watchForPersistedTurn = useCallback(
    (id: string, previousCount: number) => {
      let attempts = 0;
      const timer = window.setInterval(async () => {
        attempts += 1;
        await queryClient.invalidateQueries({ queryKey: messagesKey(id) });
        const current = queryClient.getQueryData<Message[]>(messagesKey(id)) ?? [];
        if (current.length > previousCount || attempts >= 10) {
          window.clearInterval(timer);
          void queryClient.invalidateQueries({ queryKey: conversationsKey });
        }
      }, 2500);
      timersRef.current.push(timer);
    },
    [queryClient],
  );

  const runStream = useCallback(
    async (id: string, question: string) => {
      if (pendingRef.current) {
        return;
      }
      pendingRef.current = true;
      const controller = new AbortController();
      abortRef.current = controller;
      const previousCount =
        queryClient.getQueryData<Message[]>(messagesKey(id))?.length ?? 0;
      setPending({ question, text: "", streaming: true });
      let settled = false;

      try {
        await streamChat(
          id,
          question,
          {
            onToken: (text) => {
              setPending((current) => (current ? { ...current, text: current.text + text } : current));
            },
            onDone: (payload) => {
              settled = true;
              queryClient.setQueryData<Message[]>(messagesKey(id), (existing) => {
                const base = existing ?? [];
                const filtered = base.filter(
                  (item) =>
                    item._id !== payload.userMessage._id && item._id !== payload.assistantMessage._id,
                );
                return [...filtered, payload.userMessage, payload.assistantMessage];
              });
              queryClient.setQueryData(["conversation", id], payload.conversation);
              setPending(null);
              // Confirm the cached turn against the server in case the initial messages fetch
              // resolved while the stream was still running.
              void queryClient.invalidateQueries({ queryKey: messagesKey(id) });
              void queryClient.invalidateQueries({ queryKey: conversationsKey });
              void queryClient.invalidateQueries({ queryKey: ["usage"] });
            },
            onError: (message) => {
              settled = true;
              setPending((current) =>
                current ? { ...current, streaming: false, error: message } : current,
              );
            },
          },
          controller.signal,
        );
        if (!settled) {
          setPending((current) =>
            current && current.streaming
              ? { ...current, streaming: false, error: "The connection closed before an answer arrived" }
              : current,
          );
          invalidateConversation(id);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          setPending(null);
          invalidateConversation(id);
          watchForPersistedTurn(id, previousCount);
        } else {
          setPending((current) =>
            current
              ? { ...current, streaming: false, error: errorMessage(error) }
              : { question, text: "", streaming: false, error: errorMessage(error) },
          );
        }
      } finally {
        pendingRef.current = false;
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [invalidateConversation, queryClient, watchForPersistedTurn],
  );

  // Abort and reset when switching conversations.
  useEffect(() => {
    setPending(null);
    setScopeOpen(false);
    setConfirmDelete(false);
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      pendingRef.current = false;
      clearWatchers();
    };
  }, [conversationId, clearWatchers]);

  // A question sent from the "new conversation" view is streamed once the conversation exists.
  const stateQuestion = (location.state as { pendingQuestion?: string } | null)?.pendingQuestion;
  useEffect(() => {
    if (!conversationId || !stateQuestion) {
      return;
    }
    if (autoSentRef.current === `${conversationId}:${stateQuestion}`) {
      return;
    }
    autoSentRef.current = `${conversationId}:${stateQuestion}`;
    navigate(`/chat/${conversationId}`, { replace: true, state: null });
    void runStream(conversationId, stateQuestion);
  }, [conversationId, stateQuestion, navigate, runStream]);

  const messages = messagesQuery.data ?? [];
  const scopeIds = conversationQuery.data?.documentIds ?? [];
  const scopeLabel =
    scopeIds.length === 0
      ? `All ready documents${documents.length ? ` (${documents.filter((d) => d.status === "ready").length})` : ""}`
      : `${scopeIds.length} ${scopeIds.length === 1 ? "document" : "documents"}`;

  const handleNewChatSend = async (question: string) => {
    try {
      const conversation = await createConversation.mutateAsync({ documentIds: newChatDocIds });
      navigate(`/chat/${conversation._id}`, { replace: true, state: { pendingQuestion: question } });
    } catch (error) {
      setPending({ question, text: "", streaming: false, error: errorMessage(error) });
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleApplyScope = async (ids: string[]) => {
    if (!conversationId) {
      return;
    }
    try {
      await updateConversation.mutateAsync({ documentIds: ids });
      setScopeOpen(false);
    } catch {
      // mutation error is surfaced by the disabled state; keep sheet open
    }
  };

  const handleDeleteConversation = async () => {
    if (!conversationId) {
      return;
    }
    await deleteConversation.mutateAsync(conversationId);
    navigate("/chat", { replace: true });
  };

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:h-[calc(100vh-6rem)]">
      <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-slate-50/60 md:block">
        <ConversationSidebar activeId={conversationId} />
      </aside>

      {mobileSidebar && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            aria-label="Close conversation list"
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setMobileSidebar(false)}
          />
          <aside className="relative z-10 flex h-full w-72 flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <span className="text-sm font-semibold">Conversations</span>
              <Button variant="ghost" size="icon" onClick={() => setMobileSidebar(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <ConversationSidebar activeId={conversationId} onNavigate={() => setMobileSidebar(false)} />
          </aside>
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileSidebar(true)}
              aria-label="Open conversations"
            >
              <Menu className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900">
                {conversationId ? conversationQuery.data?.title ?? "Conversation" : "New conversation"}
              </h1>
              <p className="truncate text-xs text-slate-500">
                {conversationId ? `Scope: ${scopeLabel}` : "Choose documents and ask a question"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="outline" onClick={() => setScopeOpen(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" /> Scope
            </Button>
            {conversationId &&
              (confirmDelete ? (
                <>
                  <Button
                    size="sm"
                    variant="destructive"
                    loading={deleteConversation.isPending}
                    onClick={() => void handleDeleteConversation()}
                  >
                    Confirm clear
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-rose-600 hover:bg-rose-50"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </Button>
              ))}
          </div>
        </header>

        <div className="dm-scroll flex-1 space-y-6 overflow-y-auto bg-slate-50/40 p-4 sm:p-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {!conversationId && (
              <div className="space-y-4">
                <EmptyState
                  icon={<MessageSquare className="h-8 w-8" />}
                  title="Ask your documents a question"
                  description="Pick a document scope below, then ask anything. Answers include verified page-level citations you can open in the PDF."
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="indigo">{newChatDocIds.length === 0 ? "All ready documents" : `${newChatDocIds.length} selected`}</Badge>
                  <Button size="sm" variant="link" onClick={() => setScopeOpen(true)}>
                    Change document scope
                  </Button>
                </div>
                {documents.filter((doc) => doc.status === "ready").length === 0 && (
                  <Alert tone="amber" title="No ready documents">
                    Upload a PDF from the{" "}
                    <Link to="/documents" className="font-semibold underline">
                      Documents page
                    </Link>{" "}
                    and wait until its status is Ready.
                  </Alert>
                )}
              </div>
            )}

            {conversationId && messagesQuery.isPending && (
              <div className="space-y-4">
                <Skeleton className="h-16 w-2/3" />
                <Skeleton className="ml-auto h-12 w-1/2" />
                <Skeleton className="h-24 w-3/4" />
              </div>
            )}

            {conversationId && messagesQuery.isError && (
              <Alert title="Could not load messages">{errorMessage(messagesQuery.error)}</Alert>
            )}

            {conversationId && messagesQuery.isSuccess && messages.length === 0 && !pending && (
              <EmptyState
                icon={<FileSearch className="h-8 w-8" />}
                title="No messages yet"
                description="Ask a question about the documents in this conversation's scope."
              />
            )}

            {messages.map((message, index) => (
              <MessageBubble key={message._id ?? `message-${index}`} message={message} />
            ))}

            {pending && (
              <div className="space-y-4">
                <div className="flex justify-end gap-3">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-slate-900 px-4 py-2.5 text-sm leading-relaxed text-white">
                    <p className="whitespace-pre-wrap break-words">{pending.question}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 max-w-[85%] space-y-2">
                    {pending.streaming && !pending.text && (
                      <div
                        role="status"
                        className="flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600"
                      >
                        <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                        Searching your documents…
                      </div>
                    )}
                    {pending.text && (
                      <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-sm leading-relaxed text-slate-800">
                        <p className="whitespace-pre-wrap break-words">
                          {pending.text}
                          {pending.streaming && (
                            <span aria-hidden="true" className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-indigo-500 align-middle" />
                          )}
                        </p>
                      </div>
                    )}
                    {pending.error && (
                      <Alert>
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" /> {pending.error}
                          </span>
                          <button
                            type="button"
                            className="text-xs font-semibold underline"
                            onClick={() => setPending(null)}
                            aria-label="Dismiss error"
                          >
                            Dismiss
                          </button>
                        </div>
                      </Alert>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {conversationId ? (
          <Composer
            onSend={(question) => void runStream(conversationId, question)}
            onStop={handleStop}
            streaming={Boolean(pending?.streaming)}
            disabled={Boolean(pending?.streaming)}
          />
        ) : (
          <Composer
            onSend={(question) => void handleNewChatSend(question)}
            streaming={false}
            disabled={createConversation.isPending}
            placeholder={
              documents.some((doc) => doc.status === "ready")
                ? "Ask a question about your documents…"
                : "Upload and process a document first…"
            }
          />
        )}
      </section>

      <Sheet
        open={scopeOpen}
        onClose={() => setScopeOpen(false)}
        title={conversationId ? "Conversation document scope" : "Choose documents for this chat"}
        description={
          conversationId
            ? "Changing scope affects the next question in this conversation."
            : "Select which ready documents this conversation can use."
        }
        side="right"
        className="max-w-md"
      >
        <div className="p-5">
          {conversationId ? (
            <DocumentScopePicker
              documents={documents}
              selectedIds={scopeIds}
              onApply={(ids) => void handleApplyScope(ids)}
              applying={updateConversation.isPending}
            />
          ) : (
            <DocumentScopePicker
              documents={documents}
              selectedIds={newChatDocIds}
              onApply={(ids) => {
                setNewChatDocIds(ids);
                setScopeOpen(false);
              }}
              applying={false}
            />
          )}
        </div>
      </Sheet>
    </div>
  );
}
