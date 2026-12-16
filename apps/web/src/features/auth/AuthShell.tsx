import type { ReactNode } from "react";
import { BrandLockup } from "../../components/brand/Brand";

interface AuthShellProps {
  headline: string;
  points: string[];
  children: ReactNode;
}

/** Split auth frame: abyss field with the product's claim on the left, the form on chart paper. */
export function AuthShell({ headline, points, children }: AuthShellProps) {
  return (
    <div className="grid min-h-full bg-ink-50 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      <aside
        data-surface="dark"
        className="relative hidden flex-col justify-between overflow-hidden bg-abyss-900 p-10 lg:flex xl:p-14"
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] w-full"
          preserveAspectRatio="none"
          viewBox="0 0 700 420"
          fill="none"
        >
          <g stroke="var(--color-abyss-700)" strokeWidth="1">
            <path d="M-20 90 C 140 40, 280 130, 460 82 S 640 40, 740 96" />
            <path d="M-20 170 C 150 110, 300 210, 480 162 S 650 120, 740 176" />
            <path d="M-20 255 C 140 195, 310 300, 480 250 S 660 210, 740 262" />
            <path d="M-20 335 C 160 275, 320 380, 500 330 S 670 290, 740 340" />
          </g>
        </svg>

        <BrandLockup to="/" surface="dark" className="relative" />

        <div className="relative py-10">
          <p className="max-w-md text-[32px] font-semibold leading-[1.1] tracking-[-0.02em] text-mist-50 xl:text-[38px]">
            {headline}
          </p>
          <ul className="mt-8 space-y-4">
            {points.map((point) => (
              <li key={point} className="flex gap-3 text-[15px] leading-relaxed text-mist-100">
                <span className="mt-2.5 h-px w-4 shrink-0 bg-brass-400" aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[13px] text-mist-200">
          Your documents. Your knowledge. Zero nonsense.
        </p>
      </aside>

      <main className="flex flex-col items-center justify-center px-6 py-10 sm:px-10 sm:py-14">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <BrandLockup to="/" />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
