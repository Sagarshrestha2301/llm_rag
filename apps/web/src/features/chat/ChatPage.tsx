import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, FileSearch, Loader2, Menu, Plus, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { RagarMark } from "../../components/brand/Brand";
import { Button, buttonVariants } from "../../components/ui/button";
import { Alert, Badge, EmptyState, Skeleton } from "../../components/ui/card";
import { Sheet } from "../../components/ui/sheet";
import { errorMessage } from "../../lib/api";
import { useDialogFocus } from "../../lib/useDialogFocus";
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
        <Link to="/chat" onClick={onNavigate} className={buttonVariants({ className: "w-full" })}>
          <Plus className="h-4 w-4" aria-hidden="true" /> New conversation
        </Link>
      </div>
      <div className="ragar-scroll flex-1 overflow-y-auto px-2 pb-3">
        {conversationsQuery.isPending && (
          <div className="space-y-2 p-1">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-3/4" />
          </div>
        )}
        {conversationsQuery.isError && (
          <p className="p-2 text-xs text-danger-700">{errorMessage(conversationsQuery.error)}</p>
        )}
        {conversationsQuery.isSuccess && conversationsQuery.data.length === 0 && (
          <p className="px-3 py-2 text-xs text-fg-subtle">No conversations yet.</p>
        )}
        <ul className="space-y-0.5" aria-label="Conversations">
          {conversationsQuery.data?.map((conversation) => {
            const active = conversation._id === activeId;
            return (
              <li key={conversation._id} className="group flex items-center gap-1">
                <Link
                  to={`/chat/${conversation._id}`}
                  onClick={onNavigate}
                  className={`min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-sm transition-[background-color,color] duration-[120ms] ${
                    active
                      ? "bg-raised font-medium text-fg-strong ring-1 ring-line"
                      : "text-fg-muted hover:bg-sunken hover:text-fg"
                  }`}
                >
                  {conversation.title || "Untitled conversation"}
                </Link>
                <button
                  type="button"
                  aria-label={`Delete conversation ${conversation.title}`}
                  onClick={() => void onDelete(conversation._id)}
                  className="rounded-md p-1.5 text-fg-subtle transition-colors hover:bg-danger-50 hover:text-danger-700 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
  const mobileSidebarRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(mobileSidebar, mobileSidebarRef, () => setMobileSidebar(false));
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
            onReset: () => {
              setPending((current) => (current ? { ...current, text: "" } : current));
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
    <div className="flex h-[calc(100dvh-6rem)] min-h-0 overflow-hidden rounded-xl border border-line bg-raised lg:h-[calc(100dvh-3rem)]">
      <aside className="hidden w-72 shrink-0 border-r border-line bg-surface/70 md:block">
        <ConversationSidebar activeId={conversationId} />
      </aside>

      {mobileSidebar && (
        <div
          ref={mobileSidebarRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label="Conversations"
          className="fixed inset-0 z-40 flex focus:outline-none md:hidden"
        >
          <button
            type="button"
            aria-label="Close conversation list"
            className="sheet-scrim absolute inset-0 bg-ink-950/50"
            onClick={() => setMobileSidebar(false)}
          />
          <aside className="sheet-panel relative z-10 flex h-full w-72 flex-col bg-raised shadow-sheet">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-sm font-semibold text-fg-strong">Conversations</span>
              <Button variant="ghost" size="icon" onClick={() => setMobileSidebar(false)} aria-label="Close">
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            <ConversationSidebar activeId={conversationId} onNavigate={() => setMobileSidebar(false)} />
          </aside>
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-raised px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileSidebar(true)}
              aria-label="Open conversations"
              aria-haspopup="dialog"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>
            <div className="min-w-0">
              <h1 className="break-words text-sm font-semibold leading-tight text-fg-strong">
                {conversationId ? conversationQuery.data?.title ?? "Conversation" : "New conversation"}
              </h1>
              <p className="break-words text-xs leading-tight text-fg-subtle">
                {conversationId ? `Scope: ${scopeLabel}` : "Choose documents and ask a question"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="outline" onClick={() => setScopeOpen(true)}>
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> Scope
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
                  className="text-danger-700 hover:bg-danger-50 hover:text-danger-700"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Clear
                </Button>
              ))}
          </div>
        </header>

        <div className="ragar-scroll flex-1 space-y-6 overflow-y-auto bg-surface/50 p-4 sm:p-6">
          <div className="mx-auto max-w-3xl space-y-6">
            {!conversationId && (
              <div className="space-y-4 py-2">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-[-0.01em] text-fg-strong">
                    Ask your documents a question
                  </h2>
                  <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-fg-muted">
                    Pick a document scope below, then ask anything. Answers include verified page-level
                    citations you can open in the PDF.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent">
                    {newChatDocIds.length === 0 ? "All ready documents" : `${newChatDocIds.length} selected`}
                  </Badge>
                  <Button size="sm" variant="link" onClick={() => setScopeOpen(true)}>
                    Change document scope
                  </Button>
                </div>
                {documents.filter((doc) => doc.status === "ready").length === 0 && (
                  <Alert tone="warning" title="No ready documents">
                    Upload a PDF from the{" "}
                    <Link to="/documents" className="font-semibold underline underline-offset-2">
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
                icon={<FileSearch className="h-7 w-7" />}
                title="No messages yet"
                description="Ask a question about the documents in this conversation's scope."
              />
            )}

            {messages.map((message, index) => (
              <MessageBubble key={message._id ?? `message-${index}`} message={message} />
            ))}

            {pending && (
              <div className="space-y-4">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-abyss-900 px-4 py-2.5 text-sm leading-relaxed text-mist-50">
                    <p className="whitespace-pre-wrap break-words">{pending.question}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <div
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-abyss-900 text-tide-300"
                    aria-hidden="true"
                  >
                    <RagarMark className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {pending.streaming && !pending.text && (
                      <div
                        role="status"
                        className="inline-flex items-center gap-2 rounded-2xl rounded-tl-md border border-line bg-raised px-4 py-2.5 text-sm text-fg-muted"
                      >
                        <Loader2 className="h-4 w-4 animate-spin text-tide-600 dark:text-tide-300" aria-hidden="true" />
                        Searching your documents…
                      </div>
                    )}
                    {pending.text && (
                      <div
                        className={`rounded-2xl rounded-tl-md bg-raised px-4 py-3 text-[15px] leading-relaxed text-fg ${
                          pending.streaming ? "border border-dashed border-line-strong" : "border border-line"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {pending.text}
                          {pending.streaming && (
                            <span
                              aria-hidden="true"
                              className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-tide-500 align-middle"
                            />
                          )}
                        </p>
                      </div>
                    )}
                    {pending.streaming && pending.text && (
                      <p role="status" className="flex items-center gap-1.5 text-xs text-fg-subtle">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-tide-600 dark:text-tide-300" aria-hidden="true" />
                        Draft answer. Checking each quotation against the page…
                      </p>
                    )}
                    {pending.error && (
                      <Alert>
                        <div className="flex items-start justify-between gap-3">
                          <span className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {pending.error}
                          </span>
                          <button
                            type="button"
                            className="text-xs font-semibold underline underline-offset-2"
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
