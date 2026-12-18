import { BadgeCheck, FileText, Menu, ShieldAlert, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BrandLockup } from "../components/brand/Brand";
import { buttonVariants } from "../components/ui/button";
import { Badge } from "../components/ui/card";
import { useAuth } from "../features/auth/auth";
import { cn } from "../lib/utils";

/*
 * Landing page: an editorial chart instrument. Deep ink water, chart paper, one sea-glass
 * accent and brass reserved for verified evidence. No decorative blur, gradients or reveals:
 * the sample answer and the photographs carry the page.
 */

const navLinks = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#evidence", label: "Evidence" },
  { href: "#zero-nonsense", label: "Zero nonsense" },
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

function PageRail({ pages, cited }: { pages: number[]; cited: number }) {
  return (
    <ol aria-hidden="true" className="flex shrink-0 flex-col gap-2 font-mono text-[11px] leading-none">
      {pages.map((page) => {
        const active = page === cited;
        return (
          <li
            key={page}
            className={cn(
              "flex items-center gap-2",
              active ? "font-semibold text-brass-500" : "text-ink-400",
            )}
          >
            <span
              className={cn(
                "h-px flex-1",
                active ? "h-[3px] rounded-full bg-brass-400" : "bg-ink-300",
              )}
            />
            <span className="w-2 text-right">{page}</span>
          </li>
        );
      })}
    </ol>
  );
}

function SpecimenCard() {
  return (
    <figure className="relative z-10 mx-3 -mt-16 rounded-xl border border-ink-200 bg-paper p-5 text-ink-900 shadow-float sm:mx-6 sm:p-6">
      <div className="flex items-baseline justify-between gap-3 border-b border-ink-200 pb-3.5">
        <span className="text-[13px] font-semibold text-ink-950">A sample answer</span>
        <span className="text-[11px] text-ink-500">evaluation set</span>
      </div>
      <div className="flex gap-4 pt-4 sm:gap-5">
        <div className="flex flex-col items-center pt-1">
          <span className="mb-2 text-[10px] text-ink-500">p.</span>
          <PageRail pages={specimen.pages} cited={specimen.cited} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-relaxed text-ink-600">{specimen.question}</p>
          <p className="mt-2.5 text-[17px] leading-[1.5] tracking-[-0.01em] text-ink-950">
            {specimen.answer}
          </p>
          <div className="mt-4 rounded-lg border border-brass-300 bg-brass-50 p-3.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Verified by code
              </span>
              <span className="ml-auto rounded-md bg-brass-100 px-1.5 py-0.5 text-[11px] font-medium text-ink-900">
                p. 1
              </span>
            </div>
            <p className="mt-1.5 truncate text-[11px] text-ink-600">{specimen.document}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-800">
              “{specimen.quote}”
            </p>
          </div>
        </div>
      </div>
    </figure>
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
    <div className="min-h-full bg-abyss-950">
      <div data-surface="dark" className="bg-abyss-950">
        <header className="relative z-20 mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-5 sm:px-8 lg:px-10">
          <BrandLockup to="/" surface="dark" />
          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-sm text-mist-100 transition-colors duration-150 hover:text-mist-50"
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
                  className="rounded-lg px-2 py-2 text-sm font-medium text-mist-100 transition-colors hover:text-mist-50"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className={buttonVariants({ variant: "inverse", size: "sm" })}
                >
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
            className="rounded-lg p-2.5 text-mist-100 transition-colors hover:bg-abyss-800 hover:text-mist-50 md:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <section className="relative z-10 mx-auto grid max-w-[1280px] gap-14 px-5 pb-24 pt-8 sm:px-8 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)] lg:items-center lg:gap-12 lg:px-10 lg:pb-28 lg:pt-12">
          <div>
            <h1 className="font-display text-[clamp(3.1rem,7vw,5.8rem)] font-medium leading-[0.94] tracking-[-0.04em] text-mist-50">
              <span className="block">Ask your PDFs.</span>
              <span className="block">Get the page.</span>
            </h1>

            <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-mist-100/90 sm:text-lg">
              RAGar reads your documents, finds the passages that answer the question, and quotes
              them with the page number attached. Code checks every quote against the page.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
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

          <div className="relative">
            <img
              src="/images/chart-table.jpg"
              alt="A folded nautical chart, brass dividers and a magnifying glass on a dark desk under a lamp."
              width={1392}
              height={752}
              decoding="async"
              fetchPriority="high"
              className="aspect-[4/3] w-full rounded-xl border border-white/10 object-cover"
            />
            <SpecimenCard />
            <figcaption className="mx-2 mt-4 text-[13px] leading-relaxed text-mist-200">
              One question from the repository's evaluation set, answered from a three-page report.
            </figcaption>
          </div>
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
              className="rounded-lg p-2.5 text-mist-100 transition-colors hover:bg-abyss-800 hover:text-mist-50"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <nav className="flex flex-col px-6 pt-4" aria-label="Mobile">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="border-b border-abyss-800 py-4 font-display text-[26px] font-medium tracking-[-0.02em] text-mist-50"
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
                className={buttonVariants({ variant: "outlineDark", size: "lg", className: "w-full" })}
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      )}

      <main>
        <section id="how-it-works" className="scroll-mt-6 bg-abyss-950">
          <div className="mx-auto max-w-[1280px] px-5 pb-24 sm:px-8 lg:px-10 lg:pb-28">
            <div className="border-t border-abyss-700 pt-16 sm:pt-20">
              <div className="flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
                <div className="max-w-2xl">
                  <h2 className="font-display text-[clamp(2rem,4vw,3.2rem)] font-medium leading-[1.04] tracking-[-0.03em] text-mist-50">
                    From upload to checked answer.
                  </h2>
                  <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-mist-200">
                    Four steps, each one visible in the workspace. No black box between your file
                    and the answer.
                  </p>
                </div>
                <Link
                  to={primaryTo}
                  className="text-sm font-medium text-tide-200 underline-offset-4 hover:text-tide-100 hover:underline"
                >
                  {user ? "Open workspace" : "Try it with a PDF"}
                </Link>
              </div>

              <ol className="mt-12 grid gap-x-14 gap-y-9 sm:grid-cols-2">
                {steps.map((step, index) => (
                  <li key={step.title} className="flex gap-5">
                    <span
                      aria-hidden="true"
                      className="font-display text-[26px] font-medium leading-none text-brass-400"
                    >
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="text-lg font-semibold tracking-[-0.01em] text-mist-50">
                        {step.title}
                      </h3>
                      <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-mist-200">
                        {step.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>

              <div className="mt-14 grid gap-8 border-t border-abyss-700 pt-8 lg:grid-cols-2 lg:gap-16">
                <div>
                  <h3 className="text-[15px] font-semibold text-mist-50">The check runs in backend code</h3>
                  <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-mist-200">
                    After the model writes an answer, the server looks up each citation and checks
                    that the quoted words appear on that page. A failed check means the answer is
                    marked unverified, not shown as proof.
                  </p>
                </div>
                <div>
                  <pre className="overflow-x-auto rounded-lg border border-abyss-700 bg-abyss-1000 p-4 font-mono text-[12px] leading-relaxed text-mist-100">
                    <span className="text-tide-300">verify</span>(quote, page){"\n"}
                    {"  "}→ found on page 1
                  </pre>
                  <p className="mt-3 max-w-lg text-[13px] leading-relaxed text-mist-200">
                    On the 40-question evaluation set, every returned quotation traced to its cited
                    page. That set is a regression baseline, not a claim of perfect reasoning.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="evidence" className="scroll-mt-6 bg-ink-50">
          <div className="mx-auto max-w-[1280px] px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
            <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-5">
                <h2 className="font-display text-[clamp(2rem,4vw,3.2rem)] font-medium leading-[1.04] tracking-[-0.03em] text-ink-950">
                  The page is part of the answer.
                </h2>
                <p className="mt-5 max-w-md text-[17px] leading-relaxed text-ink-600">
                  A fluent paragraph proves nothing on its own. RAGar attaches the document, the
                  page and the exact quotation to every answer, then checks the quotation against
                  the page text.
                </p>
                <ul className="mt-10 divide-y divide-ink-200 border-y border-ink-200">
                  {evidencePoints.map((point) => (
                    <li key={point.title} className="flex gap-4 py-5">
                      <span
                        className="mt-2.5 h-[3px] w-6 shrink-0 rounded-full bg-brass-500"
                        aria-hidden="true"
                      />
                      <div>
                        <h3 className="text-[15px] font-semibold text-ink-950">{point.title}</h3>
                        <p className="mt-1.5 max-w-md text-[15px] leading-relaxed text-ink-600">
                          {point.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-7">
                <figure className="rounded-xl border border-ink-200 bg-white p-6 sm:p-10">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-200 pb-5">
                    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-success-700">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Verified quotation
                    </span>
                    <span className="truncate font-mono text-[12px] text-ink-600">
                      {specimen.document}
                    </span>
                    <span className="ml-auto inline-flex shrink-0 items-center gap-2 font-mono text-[12px] text-ink-600">
                      <span className="h-[3px] w-5 rounded-full bg-brass-500" aria-hidden="true" />
                      p. 1 of 3
                    </span>
                  </div>
                  <blockquote className="mt-8 font-display text-[26px] font-medium leading-[1.32] tracking-[-0.02em] text-ink-950 sm:text-[34px]">
                    “{specimen.quote}”
                  </blockquote>
                  <figcaption className="mt-8 flex flex-col gap-3 border-t border-ink-200 pt-5 text-[13px] leading-relaxed text-ink-600 sm:flex-row sm:items-center sm:justify-between">
                    <span>Checked character for character against the text extracted from page 1.</span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[12px] text-ink-600">
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />3 pages
                    </span>
                  </figcaption>
                </figure>

                <figure className="mt-6">
                  <img
                    src="/images/reading-report.jpg"
                    alt="Two hands holding open a printed report on a dark desk."
                    width={1184}
                    height={880}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[16/9] w-full rounded-xl border border-ink-200 object-cover"
                  />
                  <figcaption className="mt-3 text-[13px] leading-relaxed text-ink-600">
                    Every answer keeps the passage next to the page it came from.
                  </figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        <section
          id="zero-nonsense"
          data-surface="dark"
          className="scroll-mt-6 bg-abyss-900"
        >
          <div className="mx-auto max-w-[1280px] px-5 py-24 sm:px-8 lg:px-10 lg:py-28">
            <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-6">
                <h2 className="font-display text-[clamp(2rem,4vw,3.2rem)] font-medium leading-[1.04] tracking-[-0.03em] text-mist-50">
                  When it isn't there, it says so.
                </h2>
                <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-mist-100/90">
                  RAGar does not fill gaps with guesses. If the retrieved passages do not support
                  an answer, it tells you it couldn't find it in your documents. Every claim that
                  does come back is tied to a quotation the backend checked against the cited page.
                </p>
                <ul className="mt-10 space-y-6">
                  {limits.map((item) => (
                    <li key={item.title} className="flex gap-4">
                      <span
                        className="mt-2.5 h-[3px] w-5 shrink-0 rounded-full bg-brass-400"
                        aria-hidden="true"
                      />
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

              <div className="lg:col-span-6">
                <div className="rounded-xl border border-abyss-700 bg-abyss-800 p-5 sm:p-8">
                  <p className="text-[15px] leading-relaxed text-mist-200">
                    “What was the rainfall depth in Kathmandu in 1982?”
                  </p>
                  <div className="mt-5 rounded-lg bg-paper p-5 text-ink-900 sm:p-6">
                    <div className="flex items-center gap-2 text-[12px] text-ink-500">
                      <span className="h-px w-5 bg-ink-300" aria-hidden="true" />
                      searched your documents
                    </div>
                    <p className="mt-3 text-[18px] leading-relaxed text-ink-950">
                      I couldn't find that in your documents.
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Badge tone="warning">
                        <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                        Not found in your documents
                      </Badge>
                      <span className="text-[13px] text-ink-600">No citation, no invented answer.</span>
                    </div>
                  </div>
                  <p className="mt-4 px-1 text-[13px] leading-relaxed text-mist-200">
                    The refusal state in the chat workspace. It is a normal answer, not an error.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer data-surface="dark" className="bg-abyss-950">
        <div className="mx-auto max-w-[1280px] px-5 pt-16 sm:px-8 lg:px-10">
          <div className="flex flex-col justify-between gap-8 pb-12 sm:flex-row sm:items-start">
            <div>
              <BrandLockup surface="dark" />
              <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-mist-200">
                Ask questions about your PDFs and get answers that quote the page.
              </p>
            </div>
            <nav aria-label="Footer" className="flex flex-wrap gap-x-8 gap-y-3 text-sm text-mist-100">
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded transition-colors hover:text-mist-50"
                >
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
            Private document search with checked page citations.
          </div>
        </div>
      </footer>
    </div>
  );
}
