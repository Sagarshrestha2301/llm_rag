import { zodResolver } from "@hookform/resolvers/zod";
import { FileCheck2, Lock, Search } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Alert } from "../../components/ui/card";
import { FieldError, Input, Label } from "../../components/ui/field";
import { errorMessage } from "../../lib/api";
import { useAuth } from "./auth";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  const redirectTo =
    (location.state as { from?: string } | null)?.from && (location.state as { from?: string }).from !== "/login"
      ? (location.state as { from?: string }).from!
      : "/dashboard";

  const onSubmit = handleSubmit(async (values) => {
    setFormError("");
    try {
      await login(values);
      navigate(redirectTo, { replace: true });
    } catch (error) {
      setFormError(errorMessage(error));
    }
  });

  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-950 p-12 text-slate-300 lg:flex">
        <Link to="/" className="text-lg font-semibold text-white">
          DocuMind AI
        </Link>
        <div className="space-y-6">
          <h1 className="max-w-md text-3xl font-semibold leading-tight text-white">
            Every answer cites the exact page. Every quotation is checked by code.
          </h1>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <Search className="h-4 w-4 text-indigo-400" /> Hybrid search over your own documents
            </li>
            <li className="flex items-center gap-3">
              <FileCheck2 className="h-4 w-4 text-indigo-400" /> Page-level citations verified against the PDF
            </li>
            <li className="flex items-center gap-3">
              <Lock className="h-4 w-4 text-indigo-400" /> Private workspaces per account
            </li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">Multi-user document intelligence platform</p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold text-slate-900">Sign in</h1>
          <p className="mt-1 text-sm text-slate-500">
            Welcome back. New here?{" "}
            <Link to="/register" className="font-medium text-indigo-600 hover:underline">
              Create an account
            </Link>
          </p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            {formError && <Alert>{formError}</Alert>}
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "email-error" : undefined}
                {...register("email")}
              />
              <FieldError id="email-error" message={errors.email?.message} />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "password-error" : undefined}
                {...register("password")}
              />
              <FieldError id="password-error" message={errors.password?.message} />
            </div>
            <Button type="submit" className="w-full" loading={isSubmitting}>
              Sign in
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
