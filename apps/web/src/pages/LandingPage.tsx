import { BadgeCheck, FileText, Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BrandLockup } from "../components/brand/Brand";
import { buttonVariants } from "../components/ui/button";
import { Badge } from "../components/ui/card";
import { useAuth } from "../features/auth/auth";
import { cn } from "../lib/utils";

/*
 * Landing page direction (see apps/web/DESIGN.md):
 * World: a hydrographer's chart table at night. Ink-dark water, cool chart paper,
 * one sonar teal accent, brass reserved for page evidence.
 * Signature: the page rail. Every cited passage sits beside its document's page ticks.
 */

const navLinks = [
  { href: "#evidence", label: "Evidence" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#zero-nonsense", label: "Zero nonsense" },
];

const evidencePoints = [
  {
    title: "Hybrid retrieval",
    body: "Keyword search and vector search run together over your documents, then a reranker puts the most useful passages first.",
  },
  {
    title: "Quote check in code",
    body: "The backend confirms each quotation exists on the cited page, character for character. The model never grades its own answer.",
  },
  {
    title: "Open the page",
    body: "Click a citation and the original PDF opens at that page, with the quoted passage shown beside it.",
  },
];

const steps = [
  {
    title: "Upload PDFs",
    body: "Drop in reports, papers or manuals. Files are validated and stored privately for your account.",
  },
  {
    title: "Parse and index",
    body: "Text, tables and scanned pages are extracted, chunked, embedded and indexed in the background while status updates live.",
  },
  {
    title: "Ask in scope",
    body: "Use all ready documents or pick a subset for each conversation. Answers stream from hybrid search over that scope only.",
  },
  {
    title: "Check the page",
    body: "Open any citation to read the cited PDF page and the verified quotation side by side.",
  },
];

const limits = [
  {
    title: "Only your documents",
    body: "No web lookups and no outside knowledge. Answers come from the PDFs in scope, and nowhere else.",
  },
  {
    title: "Verified or flagged",
    body: "A quotation that fails the check is marked unverified. It is never dressed up as proof.",
  },
  {
    title: "Separate per account",
    body: "Your files, vector index and answer cache are isolated from every other user.",
  },
];

const specimen = {
  question: "What was the 24-hour rainfall depth at Tistung in July 1970?",
  answer: "The 24-hour rainfall depth at Tistung was 540 mm, recorded in July 1970 [1].",
  quote: "The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970.",
  document: "Flood_Damage_East_Rapti_1970.pdf",
  pages: [1, 2, 3],
  cited: 1,
};

function PageRail({
  pages,
  cited,
  className,
  tone = "light",
}: {
  pages: number[];
  cited: number;
  className?: string;
  tone?: "light" | "dark";
}) {
  return (
    <ol
      aria-hidden="true"
      className={cn("flex shrink-0 flex-col gap-1.5 font-mono text-[11px] leading-none", className)}
    >
      {pages.map((page) => {
        const active = page === cited;
        return (
          <li
            key={page}
            className={cn(
              "flex items-center gap-1.5",
              active
                ? "font-semibold text-brass-500"
                : tone === "dark"
                  ? "text-mist-300"
                  : "text-ink-400",
            )}
          >
            <span
              className={cn(
                "h-px flex-1",
                active ? "h-[3px] bg-brass-400" : tone === "dark" ? "bg-abyss-600" : "bg-ink-300",
              )}
            />
            <span className="w-2 text-right">{page}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ContourLines() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[65%] w-full"
      preserveAspectRatio="none"
      viewBox="0 0 1200 520"
      fill="none"
    >
      <g stroke="var(--color-abyss-700)" strokeWidth="1">
        <path d="M-40 90 C 220 40, 430 150, 700 92 S 1030 30, 1260 100" />
        <path d="M-40 170 C 240 110, 450 230, 720 168 S 1040 105, 1260 180" />
        <path d="M-40 255 C 220 190, 470 320, 740 252 S 1060 190, 1260 265" />
        <path d="M-40 345 C 260 275, 460 410, 760 340 S 1070 275, 1260 350" />
        <path d="M-40 435 C 230 365, 490 500, 760 428 S 1080 365, 1260 440" />
      </g>
    </svg>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const primaryTo = user ? "/dashboard" : "/register";
  const primaryLabel = user ? "Open workspace" : "Create an account";

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  return (
    <div className="min-h-full bg-ink-50">
      <div data-surface="dark" className="relative overflow-hidden bg-abyss-900">
        <ContourLines />

        <header className="relative mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-6 py-5 lg:px-8">
          <BrandLockup to="/" surface="dark" />
          <nav className="hidden items-center gap-7 md:flex" aria-label="Primary">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded text-sm text-mist-100 transition-colors hover:text-mist-50"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-4 md:flex">
            {user ? (
              <Link to="/dashboard" className={buttonVariants({ variant: "inverse", size: "sm" })}>
                Open workspace
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded text-sm font-medium text-mist-100 transition-colors hover:text-mist-50"
                >
                  Sign in
                </Link>
                <Link to="/register" className={buttonVariants({ variant: "inverse", size: "sm" })}>
                  Create an account
                </Link>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="rounded-lg p-2 text-mist-100 transition-colors hover:bg-abyss-800 hover:text-mist-50 md:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>

        <section className="relative mx-auto grid max-w-[1240px] gap-14 px-6 pb-20 pt-10 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:items-center lg:gap-16 lg:px-8 lg:pb-28 lg:pt-20">
          <div>
            <h1 className="text-[42px] font-semibold leading-[0.98] tracking-[-0.03em] text-mist-50 sm:text-6xl lg:text-[76px]">
              <span className="block">Ask your PDFs.</span>
              <span className="block">Get the page.</span>
            </h1>
            <p className="mt-6 text-[17px] font-medium text-tide-200">
              Your documents. Your knowledge. Zero nonsense.
            </p>
            <p className="mt-4 max-w-[35rem] text-[17px] leading-relaxed text-mist-100 sm:text-lg">
              RAGar reads your documents, finds the passages that answer the question, and quotes them
              with the page number attached.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link to={primaryTo} className={buttonVariants({ variant: "inverse", size: "lg" })}>
                {primaryLabel}
              </Link>
              {!user && (
                <Link
                  to="/login"
                  className="rounded text-[15px] font-medium text-tide-200 underline-offset-4 transition-colors hover:text-tide-100 hover:underline"
                >
                  Sign in to your workspace
                </Link>
              )}
            </div>
          </div>

          <figure className="relative" data-ui>
            <div className="rounded-2xl border border-abyss-600 bg-abyss-950/70 p-4 sm:p-6">
              <div className="flex items-baseline justify-between gap-3 pb-4">
                <span className="text-[13px] font-medium text-mist-100">A sample answer</span>
                <span className="font-mono text-[11px] text-mist-200">evaluation set</span>
              </div>
              <div className="flex gap-4 sm:gap-5">
                <div className="flex flex-col items-center pt-1">
                  <span className="mb-2 font-mono text-[10px] text-mist-200">p.</span>
                  <PageRail pages={specimen.pages} cited={specimen.cited} tone="dark" />
                </div>
                <div className="min-w-0 flex-1 rounded-xl bg-paper p-5 text-ink-900 sm:p-6">
                  <p className="text-[13px] leading-relaxed text-ink-600">{specimen.question}</p>
                  <p className="mt-3 text-[17px] leading-[1.55] text-ink-950">{specimen.answer}</p>
                  <div className="mt-5 rounded-lg border border-brass-300 bg-brass-50 p-3.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
                        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verified by code
                      </span>
                      <span className="ml-auto rounded bg-brass-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-900">
                        p. 1
                      </span>
                    </div>
                    <p className="mt-1.5 truncate font-mono text-[11px] text-ink-600">
                      {specimen.document}
                    </p>
                    <p className="mt-2 text-[13px] leading-relaxed text-ink-800">
                      “{specimen.quote}”
                    </p>
                  </div>
                </div>
              </div>
            </div>
            <figcaption className="mt-3 px-1 text-[13px] leading-relaxed text-mist-200">
              One question from the repository's evaluation set, answered from a three-page report.
            </figcaption>
          </figure>
        </section>
      </div>

      {menuOpen && (
        <div
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Site menu"
          data-surface="dark"
          className="fixed inset-0 z-50 flex flex-col bg-abyss-950 md:hidden"
        >
          <div className="flex items-center justify-between px-6 py-5">
            <BrandLockup surface="dark" />
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Close menu"
              autoFocus
              className="rounded-lg p-2 text-mist-100 transition-colors hover:bg-abyss-800 hover:text-mist-50"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <nav className="flex flex-col px-6 pt-4" aria-label="Mobile">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="border-b border-abyss-800 py-4 text-[22px] font-medium tracking-[-0.01em] text-mist-50"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-auto space-y-3 px-6 pb-10">
            <Link
              to={primaryTo}
              onClick={() => setMenuOpen(false)}
              className={buttonVariants({ variant: "inverse", size: "lg", className: "w-full" })}
            >
              {primaryLabel}
            </Link>
            {!user && (
              <Link
                to="/login"
                onClick={() => setMenuOpen(false)}
                className={buttonVariants({
                  variant: "outlineDark",
                  size: "lg",
                  className: "w-full",
                })}
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      )}

      <main>
        <section id="evidence" className="scroll-mt-4 border-b border-ink-200 bg-ink-50">
          <div className="mx-auto max-w-[1240px] px-6 py-20 lg:px-8 lg:py-28">
            <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-5">
                <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.02em] text-ink-950 sm:text-[40px]">
                  The page is part of the answer.
                </h2>
                <p className="mt-5 max-w-md text-[17px] leading-relaxed text-ink-600">
                  A fluent paragraph proves nothing on its own. RAGar attaches the document, the page
                  and the exact quotation to every answer, then checks the quotation against the page
                  text.
                </p>
                <ul className="mt-10 divide-y divide-ink-200 border-y border-ink-200">
                  {evidencePoints.map((point) => (
                    <li key={point.title} className="py-5">
                      <h3 className="text-[15px] font-semibold text-ink-950">{point.title}</h3>
                      <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-ink-600">
                        {point.body}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-7">
                <figure className="rounded-2xl border border-ink-200 bg-white p-6 sm:p-10">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-200 pb-5">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Verified quotation
                    </span>
                    <span className="truncate font-mono text-[12px] text-ink-600">
                      {specimen.document}
                    </span>
                    <span className="ml-auto inline-flex shrink-0 items-center gap-2 font-mono text-[12px] text-ink-600">
                      <span className="h-[3px] w-5 bg-brass-500" aria-hidden="true" />
                      p. 1 of 3
                    </span>
                  </div>
                  <blockquote className="mt-7 text-[22px] font-medium leading-[1.4] tracking-[-0.01em] text-ink-950 sm:text-[27px]">
                    “{specimen.quote}”
                  </blockquote>
                  <figcaption className="mt-8 flex flex-col gap-3 border-t border-ink-200 pt-5 text-[13px] leading-relaxed text-ink-600 sm:flex-row sm:items-center sm:justify-between">
                    <span>Checked character for character against the text extracted from page 1.</span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[12px] text-ink-600">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />3 pages
                    </span>
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="scroll-mt-4 border-b border-ink-200 bg-white">
          <div className="mx-auto max-w-[1240px] px-6 py-20 lg:px-8 lg:py-24">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.02em] text-ink-950 sm:text-[40px]">
                From upload to checked answer.
              </h2>
              <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-ink-600">
                Four steps, each one visible in the workspace.
              </p>
            </div>
            <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((step, index) => (
                <li key={step.title} className="border-t border-ink-300 pt-5">
                  <span className="font-mono text-[12px] text-tide-700">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold tracking-[-0.01em] text-ink-950">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-ink-600">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="zero-nonsense"
          data-surface="dark"
          className="scroll-mt-4 bg-abyss-900"
        >
          <div className="mx-auto max-w-[1240px] px-6 py-20 lg:px-8 lg:py-28">
            <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-6">
                <h2 className="text-3xl font-semibold leading-[1.08] tracking-[-0.02em] text-mist-50 sm:text-[40px]">
                  When it isn't there, it says so.
                </h2>
                <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-mist-100">
                  RAGar does not fill gaps with guesses. If the retrieved passages do not support an
                  answer, it tells you it couldn't find it in your documents. Every claim that does come
                  back is tied to a quotation the backend checked against the cited page.
                </p>
                <ul className="mt-10 space-y-6">
                  {limits.map((item) => (
                    <li key={item.title} className="flex gap-4">
                      <span className="mt-2.5 h-px w-5 shrink-0 bg-brass-400" aria-hidden="true" />
                      <div>
                        <h3 className="text-[15px] font-semibold text-mist-50">{item.title}</h3>
                        <p className="mt-1 max-w-md text-[15px] leading-relaxed text-mist-200">
                          {item.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <figure className="lg:col-span-6">
                <div className="rounded-2xl border border-abyss-600 bg-abyss-800 p-5 sm:p-8">
                  <p className="text-[15px] leading-relaxed text-mist-200">
                    “What was the rainfall depth in Kathmandu in 1982?”
                  </p>
                  <div className="mt-5 rounded-xl bg-paper p-5 text-ink-900 sm:p-6">
                    <p className="text-[17px] leading-relaxed text-ink-950">
                      I couldn't find that in your documents.
                    </p>
                    <div className="mt-4">
                      <Badge tone="warning">Not found in your documents</Badge>
                    </div>
                    <p className="mt-3 text-[13px] leading-relaxed text-ink-600">
                      No citation, no invented answer.
                    </p>
                  </div>
                </div>
                <figcaption className="mt-3 px-1 text-[13px] leading-relaxed text-mist-200">
                  The refusal state in the chat workspace. It is a normal answer, not an error.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>
      </main>

      <footer data-surface="dark" className="bg-abyss-950">
        <div className="mx-auto max-w-[1240px] px-6 pt-16 lg:px-8">
          <div className="flex flex-col justify-between gap-8 pb-12 sm:flex-row sm:items-start">
            <div>
              <BrandLockup surface="dark" />
              <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-mist-200">
                Your documents. Your knowledge. Zero nonsense.
              </p>
            </div>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-8 gap-y-3 text-sm text-mist-100">
              {navLinks.map((link) => (
                <a key={link.href} href={link.href} className="rounded transition-colors hover:text-mist-50">
                  {link.label}
                </a>
              ))}
              <a
                href="https://github.com/Sagarshrestha2301/llm_rag"
                target="_blank"
                rel="noreferrer"
                className="rounded transition-colors hover:text-mist-50"
              >
                Source on GitHub
              </a>
            </nav>
          </div>
          <div className="overflow-hidden pb-5" aria-hidden="true">
            <p className="select-none text-[22vw] font-semibold leading-[0.78] tracking-[-0.05em] text-abyss-700">
              RAGar
            </p>
          </div>
          <div className="border-t border-abyss-700 py-6 text-[13px] text-mist-200">
            The Ocean of Intelligence
          </div>
        </div>
      </footer>
    </div>
  );
}
