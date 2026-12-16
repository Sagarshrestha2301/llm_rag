import { useMutation, useQuery } from "@tanstack/react-query";
import { LogOut, ShieldAlert, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/button";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from "../../components/ui/card";
import { FieldError, Input, Label } from "../../components/ui/field";
import { apiRequest, errorMessage } from "../../lib/api";
import { formatRelativeTime } from "../../lib/utils";
import type { UsageResponse } from "../../types";
import { useAuth } from "../auth/auth";

function ProfileRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-ink-100 pb-3 last:border-0 last:pb-0">
      <dt className="text-[13px] text-ink-600">{label}</dt>
      <dd className="min-w-0 truncate text-sm font-medium text-ink-950">{children}</dd>
    </div>
  );
}

export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [error, setError] = useState("");

  const usageQuery = useQuery({
    queryKey: ["usage"],
    queryFn: () => apiRequest<UsageResponse>("/api/usage"),
  });

  const deleteAccount = useMutation({
    mutationFn: (currentPassword: string) =>
      apiRequest<void>("/api/account", { method: "DELETE", body: { password: currentPassword } }),
    onSuccess: () => {
      void logout().catch(() => undefined);
      navigate("/", { replace: true });
    },
    onError: (deleteError) => {
      setError(errorMessage(deleteError));
    },
  });

  if (!user) {
    return null;
  }

  const onDelete = () => {
    if (!password) {
      setValidationError("Enter your password to confirm");
      setError("");
      return;
    }
    setValidationError("");
    setError("");
    deleteAccount.mutate(password);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink-950">Settings</h1>
        <p className="mt-1 text-sm text-ink-600">Account details, usage and data controls.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>The identity attached to your workspace.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <dl className="space-y-3 text-sm">
              <ProfileRow label="Name">{user.name}</ProfileRow>
              <ProfileRow label="Email">{user.email}</ProfileRow>
              <ProfileRow label="Role">
                <Badge tone={user.role === "admin" ? "accent" : "neutral"}>{user.role}</Badge>
              </ProfileRow>
            </dl>
            <Button
              variant="outline"
              onClick={() => {
                void logout().then(() => navigate("/login", { replace: true }));
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>Requests and tokens recorded for your account.</CardDescription>
          </CardHeader>
          <CardContent>
            {usageQuery.isPending && <Skeleton className="h-24 w-full" />}
            {usageQuery.isError && <Alert>{errorMessage(usageQuery.error)}</Alert>}
            {usageQuery.isSuccess && (
              <div className="space-y-5">
                <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-ink-200 bg-ink-200">
                  <div className="bg-white px-3 py-3">
                    <p className="text-xs text-ink-600">Requests</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink-950">
                      {usageQuery.data.usage.requests}
                    </p>
                  </div>
                  <div className="bg-white px-3 py-3">
                    <p className="text-xs text-ink-600">Prompt tokens</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink-950">
                      {usageQuery.data.usage.promptTokens.toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-white px-3 py-3">
                    <p className="text-xs text-ink-600">Completion tokens</p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-ink-950">
                      {usageQuery.data.usage.completionTokens.toLocaleString()}
                    </p>
                  </div>
                </div>
                {usageQuery.data.recent.length > 0 && (
                  <ul className="divide-y divide-ink-100" aria-label="Recent usage">
                    {usageQuery.data.recent.slice(0, 5).map((record) => (
                      <li key={record.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                        <span className="text-ink-700">
                          {record.kind} {record.model ? `· ${record.model}` : ""}
                        </span>
                        <span className="text-ink-500 tabular-nums">
                          {record.promptTokens + record.completionTokens} tokens ·{" "}
                          {formatRelativeTime(record.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="border-danger-100">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-danger-700">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" /> Delete account and data
          </CardTitle>
          <CardDescription>
            Permanently deletes your account, uploaded PDFs, extracted page text, vector index, answer cache,
            conversations and usage history. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <Alert>{error}</Alert>}
          {!confirming ? (
            <Button variant="destructive" onClick={() => setConfirming(true)}>
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete my account
            </Button>
          ) : (
            <div className="max-w-sm space-y-3">
              <div>
                <Label htmlFor="delete-password">Confirm your password</Label>
                <Input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setValidationError("");
                  }}
                  aria-invalid={Boolean(validationError || error)}
                  aria-describedby={validationError ? "delete-password-error" : undefined}
                />
                <FieldError id="delete-password-error" message={validationError} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="destructive" loading={deleteAccount.isPending} onClick={onDelete}>
                  Permanently delete everything
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setConfirming(false);
                    setPassword("");
                    setValidationError("");
                    setError("");
                  }}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
