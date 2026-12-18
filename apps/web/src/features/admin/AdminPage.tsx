import { useQuery } from "@tanstack/react-query";
import { Activity, Database, FileText, MessageSquare, Users } from "lucide-react";
import { Alert, Card, EmptyState, Skeleton } from "../../components/ui/card";
import { ApiError, apiRequest, errorMessage } from "../../lib/api";
import type { AdminStats } from "../../types";

export function AdminPage() {
  const statsQuery = useQuery({
    queryKey: ["admin", "stats"],
    queryFn: async () => (await apiRequest<{ stats: AdminStats }>("/api/admin/stats")).stats,
    retry: false,
  });

  if (statsQuery.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-[92px] w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (statsQuery.isError) {
    if (statsQuery.error instanceof ApiError && statsQuery.error.status === 403) {
      return (
        <div className="mx-auto max-w-xl py-10">
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title="Administrator access required"
            description="This area is only available to accounts with the admin role."
          />
        </div>
      );
    }
    return <Alert title="Could not load admin statistics">{errorMessage(statsQuery.error)}</Alert>;
  }

  const stats = statsQuery.data;
  const cards = [
    { label: "Users", value: stats.users, icon: <Users className="h-4 w-4" aria-hidden="true" /> },
    { label: "Documents", value: stats.documents, icon: <FileText className="h-4 w-4" aria-hidden="true" /> },
    {
      label: "Conversations",
      value: stats.conversations,
      icon: <MessageSquare className="h-4 w-4" aria-hidden="true" />,
    },
    { label: "Messages", value: stats.messages, icon: <Database className="h-4 w-4" aria-hidden="true" /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-fg-strong">Admin</h1>
        <p className="mt-1 text-sm text-fg-muted">Platform-wide totals across all accounts.</p>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="bg-raised px-5 py-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-fg-muted">{card.label}</p>
              <span className="text-fg-subtle">{card.icon}</span>
            </div>
            <p className="mt-1.5 text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-fg-strong">
              {card.value.toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      <Card>
        <div className="flex items-center gap-2 border-b border-line px-6 py-4 text-sm font-semibold text-fg-strong">
          <Activity className="h-4 w-4 text-fg-subtle" aria-hidden="true" /> Model usage
        </div>
        <div className="grid gap-5 px-6 py-5 sm:grid-cols-3">
          <div>
            <p className="text-[13px] text-fg-muted">Chat requests</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-fg-strong">
              {stats.usage.requests.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[13px] text-fg-muted">Prompt tokens</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-fg-strong">
              {stats.usage.promptTokens.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[13px] text-fg-muted">Completion tokens</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-fg-strong">
              {stats.usage.completionTokens.toLocaleString()}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
