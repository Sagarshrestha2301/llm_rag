import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

/* One edge at rest: a hairline border, no resting shadow. */
export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-xl border border-ink-200 bg-white", className)} {...props} />;
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1 p-6 pb-4", className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn("text-base font-semibold tracking-[-0.01em] text-ink-950", className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm leading-relaxed text-ink-600", className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-6 pt-0", className)} {...props} />;
}

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "accent" | "evidence";

const badgeTones: Record<BadgeTone, string> = {
  neutral: "border-ink-200 bg-ink-50 text-ink-700",
  success: "border-success-100 bg-success-100 text-success-700",
  warning: "border-warn-100 bg-warn-100 text-warn-700",
  danger: "border-danger-100 bg-danger-100 text-danger-700",
  accent: "border-tide-200 bg-tide-50 text-tide-700",
  evidence: "border-brass-300 bg-brass-100 text-ink-900",
};

export function Badge({
  className,
  tone = "neutral",
  title,
  children,
}: {
  className?: string;
  tone?: BadgeTone;
  title?: string;
  children: ReactNode;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium leading-5",
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/* Flat loading placeholder; no shimmer. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("rounded-lg bg-ink-100", className)} />;
}

const alertTones = {
  danger: "border-danger-100 bg-danger-50 text-danger-700",
  warning: "border-warn-100 bg-warn-50 text-warn-700",
  success: "border-success-100 bg-success-50 text-success-700",
  accent: "border-tide-200 bg-tide-50 text-tide-800",
} as const;

export function Alert({
  tone = "danger",
  title,
  children,
  className,
}: {
  tone?: keyof typeof alertTones;
  title?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn("rounded-xl border px-4 py-3 text-sm leading-relaxed", alertTones[tone], className)}
    >
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn(title && "mt-0.5")}>{children}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-ink-200 bg-white px-6 py-12 text-center",
        className,
      )}
    >
      {icon && <div className="mb-1 text-ink-400">{icon}</div>}
      <p className="text-base font-semibold text-ink-950">{title}</p>
      {description && <p className="max-w-sm text-sm leading-relaxed text-ink-600">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
