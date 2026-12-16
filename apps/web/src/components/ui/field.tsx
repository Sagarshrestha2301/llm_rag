import type { InputHTMLAttributes, LabelHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

const fieldBase =
  "flex w-full rounded-lg border border-ink-400 bg-white px-3 text-base text-ink-900 transition-colors placeholder:text-ink-500 hover:border-ink-500 focus:border-tide-600 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tide-600 aria-invalid:border-danger-600 disabled:cursor-not-allowed disabled:bg-ink-50 disabled:text-ink-500 sm:text-sm";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(fieldBase, "h-11 py-2 sm:h-10", className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(fieldBase, "min-h-20 py-2.5", className)} {...props} />;
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("mb-1.5 block text-[13px] font-medium text-ink-800", className)}
      {...props}
    />
  );
}

export function FieldError({ id, message }: { id?: string; message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <p id={id} role="alert" className="mt-1.5 text-[13px] font-medium text-danger-700">
      {message}
    </p>
  );
}
