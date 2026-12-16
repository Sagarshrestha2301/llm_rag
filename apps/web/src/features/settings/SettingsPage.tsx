import { useMutation, useQuery } from "@tanstack/react-query";
import { LogOut, ShieldAlert, Trash2, UserCircle } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/button";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from "../../components/ui/card";
import { FieldError, Input, Label } from "../../components/ui/field";
import { apiRequest, errorMessage } from "../../lib/api";
import { formatRelativeTime } from "../../lib/utils";
import { useAuth } from "../auth/auth";
import type { UsageResponse } from "../../types";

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
        <h1 className="text-2xl font-semibold text-slate-900">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">Account details, usage and data controls.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCircle className="h-4 w-4 text-indigo-600" /> Profile
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Name</p>
              <p className="mt-0.5 font-medium text-slate-900">{user.name}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Email</p>
              <p className="mt-0.5 font-medium text-slate-900">{user.email}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Role</p>
              <Badge tone={user.role === "admin" ? "indigo" : "slate"} className="mt-1">
                {user.role}
              </Badge>
            </div>
            <div className="pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  void logout().then(() => navigate("/login", { replace: true }));
                }}
              >
                <LogOut className="h-4 w-4" /> Sign out
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
          </CardHeader>
          <CardContent>
            {usageQuery.isPending && <Skeleton className="h-20 w-full" />}
            {usageQuery.isError && <Alert>{errorMessage(usageQuery.error)}</Alert>}
            {usageQuery.isSuccess && (
              <div className="space-y-4 text-sm">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Requests</p>
                    <p className="mt-1 text-lg font-semibold">{usageQuery.data.usage.requests}</p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Prompt tokens</p>
                    <p className="mt-1 text-lg font-semibold">
                      {usageQuery.data.usage.promptTokens.toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Completion tokens</p>
                    <p className="mt-1 text-lg font-semibold">
                      {usageQuery.data.usage.completionTokens.toLocaleString()}
                    </p>
                  </div>
                </div>
                {usageQuery.data.recent.length > 0 && (
                  <ul className="divide-y divide-slate-100">
                    {usageQuery.data.recent.slice(0, 5).map((record) => (
                      <li key={record.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                        <span className="text-slate-600">
                          {record.kind} {record.model ? `· ${record.model}` : ""}
                        </span>
                        <span className="text-slate-500">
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

      <Card className="border-rose-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-700">
            <ShieldAlert className="h-4 w-4" /> Delete account and data
          </CardTitle>
          <p className="text-sm text-slate-600">
            Permanently deletes your account, uploaded PDFs, extracted page text, vector index, answer cache,
            conversations and usage history. This cannot be undone.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <Alert>{error}</Alert>}
          {!confirming ? (
            <Button variant="destructive" onClick={() => setConfirming(true)}>
              <Trash2 className="h-4 w-4" /> Delete my account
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
              <div className="flex items-center gap-2">
                <Button
                  variant="destructive"
                  loading={deleteAccount.isPending}
                  onClick={onDelete}
                >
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
