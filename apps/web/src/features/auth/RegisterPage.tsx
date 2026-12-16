import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Alert } from "../../components/ui/card";
import { FieldError, Input, Label } from "../../components/ui/field";
import { errorMessage } from "../../lib/api";
import { AuthShell } from "./AuthShell";
import { useAuth } from "./auth";

const registerSchema = z
  .object({
    name: z.string().trim().min(1, "Enter your name").max(120),
    email: z.string().trim().email("Enter a valid email address"),
    password: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(200, "Use at most 200 characters")
      .refine((value) => /[A-Za-z]/.test(value) && /[0-9]/.test(value), {
        message: "Include at least one letter and one number",
      }),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError("");
    try {
      await registerUser({ name: values.name, email: values.email, password: values.password });
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setFormError(errorMessage(error));
    }
  });

  return (
    <AuthShell
      headline="Turn your PDFs into answers you can check."
      points={[
        "Ask questions in plain language",
        "Open the exact page behind every claim",
        "Your documents stay separate from every other account",
      ]}
    >
      <h1 className="text-3xl font-semibold leading-tight tracking-[-0.02em] text-ink-950">
        Create your account
      </h1>
      <p className="mt-2 text-sm text-ink-600">
        Already registered?{" "}
        <Link to="/login" className="rounded font-medium text-tide-700 underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>

      <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
        {formError && <Alert>{formError}</Alert>}
        <div>
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? "name-error" : undefined}
            {...register("name")}
          />
          <FieldError id="name-error" message={errors.name?.message} />
        </div>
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
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? "password-error" : "password-hint"}
            {...register("password")}
          />
          <p id="password-hint" className="mt-1.5 text-[13px] text-ink-500">
            At least 10 characters, with a letter and a number.
          </p>
          <FieldError id="password-error" message={errors.password?.message} />
        </div>
        <div>
          <Label htmlFor="confirmPassword">Confirm password</Label>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            aria-describedby={errors.confirmPassword ? "confirm-error" : undefined}
            {...register("confirmPassword")}
          />
          <FieldError id="confirm-error" message={errors.confirmPassword?.message} />
        </div>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          Create account
        </Button>
      </form>

      <p className="mt-8 text-[13px] text-ink-500 lg:hidden">
        Your documents. Your knowledge. Zero nonsense.
      </p>
    </AuthShell>
  );
}
