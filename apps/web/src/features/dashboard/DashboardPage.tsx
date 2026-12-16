import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Files,
  FolderOpen,
  HardDrive,
  Loader2,
  MessageSquare,
  Plus,
  Upload,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button, buttonVariants } from "../../components/ui/button";
import { Alert, Card, CardContent, CardHeader, CardTitle, EmptyState, Skeleton } from "../../components/ui/card";
import { apiRequest, errorMessage } from "../../lib/api";
import { formatBytes, formatRelativeTime } from "../../lib/utils";
import { useConversations } from "../chat/api";
import { useDocuments } from "../documents/api";
import { StatusBadge } from "../documents/StatusBadge";
import type { UsageResponse } from "../../types";

function StatCard({
  label,
  value,
  sub,
  icon,
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: ReactNode;
  tone: "indigo" | "emerald" | "sky" | "rose" | "slate";
}) {
  const tones: Record<string, string> = {
    indigo: "bg-indigo-50 text-indigo-600",
    emerald: "bg-emerald-50 text-emerald-600",
    sky: "bg-sky-50 text-sky-600",
    rose: "bg-rose-50 text-rose-600",
    slate: "bg-slate-100 text-slate-600",
  };
  return (
    <Card data-stat={label}>
      <div className="flex items-start justify-between gap-3 p-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
          {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
        </div>
        <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${tones[tone]}`}>{icon}</div>
      </div>
    </Card>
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
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-64 w-full" />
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">Your document workspace at a glance.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/documents" className={buttonVariants({ variant: "outline" })}>
            <Upload className="h-4 w-4" /> Upload PDFs
          </Link>
          <Link to="/chat" className={buttonVariants({ variant: "default" })}>
            <Plus className="h-4 w-4" /> New chat
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Documents" value={documents.length} icon={<Files className="h-4 w-4" />} tone="indigo" />
        <StatCard label="Ready" value={ready} icon={<CheckCircle2 className="h-4 w-4" />} tone="emerald" />
        <StatCard
          label="Processing"
          value={processing}
          icon={<Loader2 className={`h-4 w-4 ${processing > 0 ? "animate-spin" : ""}`} />}
          tone="sky"
        />
        <StatCard label="Failed" value={failed} icon={<AlertCircle className="h-4 w-4" />} tone="rose" />
        <StatCard
          label="Storage used"
          value={formatBytes(storage)}
          sub={`${usageQuery.data?.usage.requests ?? 0} chat requests`}
          icon={<HardDrive className="h-4 w-4" />}
          tone="slate"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent documents</CardTitle>
            <Link to="/documents" className="text-xs font-medium text-indigo-600 hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {documents.length === 0 ? (
              <EmptyState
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
              <ul className="divide-y divide-slate-100">
                {documents.slice(0, 5).map((doc) => (
                  <li key={doc.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">{doc.name}</p>
                      <p className="text-xs text-slate-500">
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

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Recent conversations</CardTitle>
            <Link to="/chat" className="text-xs font-medium text-indigo-600 hover:underline">
              Open chat
            </Link>
          </CardHeader>
          <CardContent>
            {conversations.length === 0 ? (
              <EmptyState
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
              <ul className="divide-y divide-slate-100">
                {conversations.slice(0, 5).map((conversation) => (
                  <li key={conversation._id} className="flex items-center justify-between gap-3 py-3">
                    <Link
                      to={`/chat/${conversation._id}`}
                      className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 hover:text-indigo-600"
                    >
                      {conversation.title}
                    </Link>
                    <span className="shrink-0 text-xs text-slate-500">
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
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>System status</CardTitle>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void usageQuery.refetch()}
            aria-label="Refresh usage"
          >
            <Database className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>
        <CardContent className="text-sm text-slate-600">
          {usageQuery.isError ? (
            <span className="text-rose-600">{errorMessage(usageQuery.error)}</span>
          ) : usageQuery.data ? (
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span>Requests: {usageQuery.data.usage.requests}</span>
              <span>Prompt tokens: {usageQuery.data.usage.promptTokens.toLocaleString()}</span>
              <span>Completion tokens: {usageQuery.data.usage.completionTokens.toLocaleString()}</span>
            </div>
          ) : (
            <Skeleton className="h-5 w-64" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
