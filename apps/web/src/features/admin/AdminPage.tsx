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
        <Skeleton className="h-8 w-40" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
      </div>
    );
  }

  if (statsQuery.isError) {
    if (statsQuery.error instanceof ApiError && statsQuery.error.status === 403) {
      return (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="Administrator access required"
          description="This area is only available to accounts with the admin role."
        />
      );
    }
    return <Alert title="Could not load admin statistics">{errorMessage(statsQuery.error)}</Alert>;
  }

  const stats = statsQuery.data;
  const cards = [
    { label: "Users", value: stats.users, icon: <Users className="h-4 w-4" /> },
    { label: "Documents", value: stats.documents, icon: <FileText className="h-4 w-4" /> },
    { label: "Conversations", value: stats.conversations, icon: <MessageSquare className="h-4 w-4" /> },
    { label: "Messages", value: stats.messages, icon: <Database className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Admin</h1>
        <p className="mt-1 text-sm text-slate-500">Platform-wide totals across all accounts.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <Card key={card.label} className="p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{card.label}</p>
              <span className="text-indigo-600">{card.icon}</span>
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{card.value.toLocaleString()}</p>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Activity className="h-4 w-4 text-indigo-600" /> Model usage
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
          <div>
            <p className="text-xs text-slate-500">Chat requests</p>
            <p className="mt-1 text-lg font-semibold">{stats.usage.requests.toLocaleString()}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Prompt tokens</p>
            <p className="mt-1 text-lg font-semibold">{stats.usage.promptTokens.toLocaleString()}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Completion tokens</p>
            <p className="mt-1 text-lg font-semibold">{stats.usage.completionTokens.toLocaleString()}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
