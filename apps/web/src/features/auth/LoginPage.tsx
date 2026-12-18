import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Alert } from "../../components/ui/card";
import { FieldError, Input, Label, PasswordInput } from "../../components/ui/field";
import { errorMessage } from "../../lib/api";
import { AuthShell } from "./AuthShell";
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
    <AuthShell
      headline="Every answer cites the exact page. Every quotation is checked by code."
      points={[
        "Hybrid search over your own documents",
        "Page-level citations verified against the PDF",
        "Private workspaces per account",
      ]}
    >
      <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] text-fg-strong">
        Sign in
      </h1>
      <p className="mt-2 text-sm text-fg-muted">
        New here?{" "}
        <Link
          to="/register"
          className="rounded font-medium text-accent underline-offset-4 hover:underline"
        >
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
          <PasswordInput
            id="password"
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

      <p className="mt-8 text-[13px] text-fg-subtle lg:hidden">
        Every answer quotes the page it came from.
      </p>
    </AuthShell>
  );
}
