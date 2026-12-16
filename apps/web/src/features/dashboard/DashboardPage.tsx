import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Database, FolderOpen, MessageSquare, Plus, Upload } from "lucide-react";
import { Link } from "react-router-dom";
import { Button, buttonVariants } from "../../components/ui/button";
import { Alert, Card, CardContent, CardHeader, CardTitle, EmptyState, Skeleton } from "../../components/ui/card";
import { apiRequest, errorMessage } from "../../lib/api";
import { formatBytes, formatRelativeTime } from "../../lib/utils";
import type { UsageResponse } from "../../types";
import { useConversations } from "../chat/api";
import { useDocuments } from "../documents/api";
import { StatusBadge } from "../documents/StatusBadge";

function LedgerCell({
  label,
  value,
  sub,
  tone = "default",
  className = "",
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "danger" | "accent";
  className?: string;
}) {
  const valueTone =
    tone === "danger" && Number(value) > 0
      ? "text-danger-700"
      : tone === "accent" && Number(value) > 0
        ? "text-tide-700"
        : "text-ink-950";
  return (
    <div data-stat={label} className={`bg-white px-5 py-4 ${className}`}>
      <p className="text-[13px] font-medium text-ink-600">{label}</p>
      <p className={`mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${valueTone}`}>
        {value}
      </p>
      {sub && <p className="mt-1.5 text-xs text-ink-500">{sub}</p>}
    </div>
  );
}

export function DashboardPage() {
  const documentsQuery = useDocuments();
  const conversationsQuery = useConversations();
  const usageQuery = useQuery({
    queryKey: ["usage"],
    queryFn: () => apiRequest<UsageResponse>("/api/usage"),
  });

  const documents = documentsQuery.data ?? [];
  const conversations = conversationsQuery.data ?? [];
  const ready = documents.filter((doc) => doc.status === "ready").length;
  const processing = documents.filter((doc) => doc.status === "pending" || doc.status === "processing").length;
  const failed = documents.filter((doc) => doc.status === "failed").length;
  const storage = documents.reduce((total, doc) => total + (doc.size ?? 0), 0);

  if (documentsQuery.isPending || conversationsQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-44" />
        <Skeleton className="h-[92px] w-full" />
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-72 w-full lg:col-span-7" />
          <Skeleton className="h-72 w-full lg:col-span-5" />
        </div>
      </div>
    );
  }

  if (documentsQuery.isError || conversationsQuery.isError) {
    return (
      <Alert title="Could not load your dashboard">
        {errorMessage(documentsQuery.error ?? conversationsQuery.error)}
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink-950">Dashboard</h1>
          <p className="mt-1 text-sm text-ink-600">Your document workspace at a glance.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/documents" className={buttonVariants({ variant: "outline" })}>
            <Upload className="h-4 w-4" aria-hidden="true" /> Upload PDFs
          </Link>
          <Link to="/chat" className={buttonVariants({ variant: "default" })}>
            <Plus className="h-4 w-4" aria-hidden="true" /> New chat
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ink-200 bg-ink-200 sm:grid-cols-3 lg:grid-cols-5">
        <LedgerCell label="Documents" value={documents.length} />
        <LedgerCell label="Ready" value={ready} tone="accent" />
        <LedgerCell label="Processing" value={processing} tone="accent" />
        <LedgerCell label="Failed" value={failed} tone="danger" />
        <LedgerCell
          className="col-span-2 lg:col-span-1"
          label="Storage used"
          value={formatBytes(storage)}
          sub={`${usageQuery.data?.usage.requests ?? 0} chat requests`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="min-w-0 lg:col-span-7">
          <CardHeader className="flex-row items-center justify-between gap-4">
            <CardTitle>Recent documents</CardTitle>
            <Link
              to="/documents"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-tide-700 hover:text-tide-800"
            >
              View all <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {documents.length === 0 ? (
              <EmptyState
                className="border-0 px-0 py-6"
                icon={<FolderOpen className="h-7 w-7" />}
                title="No documents yet"
                description="Upload a PDF to get started."
                action={
                  <Link to="/documents" className={buttonVariants({ size: "sm" })}>
                    Go to documents
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-ink-100">
                {documents.slice(0, 5).map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink-900">{doc.name}</p>
                      <p className="mt-0.5 text-xs text-ink-500">
                        {formatBytes(doc.size)} · {formatRelativeTime(doc.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={doc.status} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0 lg:col-span-5">
          <CardHeader className="flex-row items-center justify-between gap-4">
            <CardTitle>Recent conversations</CardTitle>
            <Link
              to="/chat"
              className="inline-flex items-center gap-1 text-[13px] font-medium text-tide-700 hover:text-tide-800"
            >
              Open chat <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </CardHeader>
          <CardContent>
            {conversations.length === 0 ? (
              <EmptyState
                className="border-0 px-0 py-6"
                icon={<MessageSquare className="h-7 w-7" />}
                title="No conversations yet"
                description="Ask your first question about your documents."
                action={
                  <Link to="/chat" className={buttonVariants({ size: "sm" })}>
                    Start a conversation
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-ink-100">
                {conversations.slice(0, 5).map((conversation) => (
                  <li key={conversation._id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <Link
                      to={`/chat/${conversation._id}`}
                      className="min-w-0 flex-1 truncate text-sm font-medium text-ink-900 transition-colors hover:text-tide-700"
                    >
                      {conversation.title}
                    </Link>
                    <span className="shrink-0 text-xs text-ink-500">
                      {formatRelativeTime(conversation.lastMessageAt ?? conversation.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-ink-950">
            <Database className="h-4 w-4 text-ink-400" aria-hidden="true" /> System status
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void usageQuery.refetch()}
            aria-label="Refresh usage"
          >
            Refresh
          </Button>
        </div>
        <div className="border-t border-ink-100 px-6 py-4 text-sm text-ink-700">
          {usageQuery.isError ? (
            <span className="text-danger-700">{errorMessage(usageQuery.error)}</span>
          ) : usageQuery.data ? (
            <div className="flex flex-wrap gap-x-8 gap-y-1 tabular-nums">
              <span>Requests: {usageQuery.data.usage.requests}</span>
              <span>Prompt tokens: {usageQuery.data.usage.promptTokens.toLocaleString()}</span>
              <span>Completion tokens: {usageQuery.data.usage.completionTokens.toLocaleString()}</span>
            </div>
          ) : (
            <Skeleton className="h-5 w-64" />
          )}
        </div>
      </Card>
    </div>
  );
}
