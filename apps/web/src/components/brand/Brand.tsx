import { Link } from "react-router-dom";
import { cn } from "../../lib/utils";

/**
 * RAGar's mark: two sounding waves with a brass mark for the page evidence.
 * Drawn in currentColor so it reads on light and dark surfaces; the dot is brass everywhere.
 */
export function RagarMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={className}>
      <path
        d="M3.5 12.2c2.8-2.8 5.5-2.8 8.3 0s5.5 2.8 8.3 0 4.4-2.4 7.4-0.4"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M3.5 19.4c2.8-2.8 5.5-2.8 8.3 0s5.5 2.8 8.3 0 4.4-2.4 7.4-0.4"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.62"
      />
      <circle cx="25.2" cy="25.4" r="2.1" fill="var(--color-brass-400)" />
    </svg>
  );
}

interface BrandLockupProps {
  to?: string;
  onClick?: () => void;
  surface?: "light" | "dark";
  showTagline?: boolean;
  size?: "md" | "sm";
  className?: string;
}

/** Mark, name and tagline in one lockup. RAGar is always written with that casing. */
export function BrandLockup({
  to,
  onClick,
  surface = "light",
  showTagline = true,
  size = "md",
  className,
}: BrandLockupProps) {
  const dark = surface === "dark";
  const content = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-[10px]",
          size === "md" ? "h-9 w-9" : "h-8 w-8",
          dark
            ? "bg-abyss-950 text-tide-300 ring-1 ring-tide-300/25"
            : "bg-abyss-900 text-tide-300",
        )}
      >
        <RagarMark className={size === "md" ? "h-5 w-5" : "h-[18px] w-[18px]"} />
      </span>
      <span className="flex min-w-0 flex-col leading-none">
        <span
          className={cn(
            "font-semibold tracking-[-0.02em]",
            size === "md" ? "text-[19px]" : "text-base",
            dark ? "text-ink-50" : "text-ink-950",
          )}
        >
          RAGar
        </span>
        {showTagline && (
          <span
            className={cn(
              "mt-1 truncate text-[11px] font-medium tracking-[0.01em]",
              dark ? "text-mist-200" : "text-ink-500",
            )}
          >
            The Ocean of Intelligence
          </span>
        )}
      </span>
    </>
  );

  const shared = cn("inline-flex items-center gap-2.5", className);

  if (to) {
    return (
      <Link to={to} onClick={onClick} className={cn(shared, "rounded-lg")}>
        {content}
      </Link>
    );
  }
  return <span className={shared}>{content}</span>;
}
