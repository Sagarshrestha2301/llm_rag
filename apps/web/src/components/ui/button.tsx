import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,border-color,color,scale] duration-[120ms] ease-out enabled:active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
  {
    variants: {
      variant: {
        default: "bg-accent text-on-accent hover:bg-accent-strong",
        secondary: "bg-sunken text-fg hover:bg-sunken-strong",
        outline: "border border-line-strong bg-raised text-fg hover:border-fg-subtle hover:bg-surface",
        ghost: "text-fg-muted hover:bg-sunken hover:text-fg",
        destructive: "bg-danger-600 text-white hover:bg-danger-700",
        link: "text-accent underline-offset-4 hover:underline",
        /* For use on abyss fields only (theme-independent dark surfaces). */
        inverse: "bg-tide-300 text-abyss-950 hover:bg-tide-200",
        outlineDark: "border border-abyss-600 text-ink-50 hover:border-tide-300 hover:text-tide-300",
      },
      size: {
        default: "h-10 px-4 text-sm",
        sm: "h-9 px-3 text-sm",
        lg: "h-12 px-6 text-base",
        /* 44px on touch screens, compact on pointer-precise screens. */
        icon: "h-11 w-11 sm:h-10 sm:w-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  loading = false,
  disabled,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  );
}
