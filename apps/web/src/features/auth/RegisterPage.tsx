import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, FileCheck2, Lock, Search } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { z } from "zod";
import { Button } from "../../components/ui/button";
import { Alert } from "../../components/ui/card";
import { FieldError, Input, Label } from "../../components/ui/field";
import { errorMessage } from "../../lib/api";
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
    <div className="grid min-h-full lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-950 p-12 text-slate-300 lg:flex">
        <Link to="/" className="text-lg font-semibold text-white">
          DocuMind AI
        </Link>
        <div className="space-y-6">
          <h1 className="max-w-md text-3xl font-semibold leading-tight text-white">
            Turn your PDFs into a searchable, citable knowledge base.
          </h1>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <Search className="h-4 w-4 text-indigo-400" /> Ask questions in natural language
            </li>
            <li className="flex items-center gap-3">
              <FileCheck2 className="h-4 w-4 text-indigo-400" /> Open the exact page behind every claim
            </li>
            <li className="flex items-center gap-3">
              <Lock className="h-4 w-4 text-indigo-400" /> Your documents are never shared with other users
            </li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">Multi-user document intelligence platform</p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold text-slate-900">Create your account</h1>
          <p className="mt-1 text-sm text-slate-500">
            Already registered?{" "}
            <Link to="/login" className="font-medium text-indigo-600 hover:underline">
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
              <p id="password-hint" className="mt-1.5 text-xs text-slate-500">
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
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Create account
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
