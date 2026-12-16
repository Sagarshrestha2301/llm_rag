import {
  ArrowRight,
  BadgeCheck,
  FileSearch,
  FileText,
  Lock,
  MessageSquareText,
  Quote,
  ShieldCheck,
  UploadCloud,
} from "lucide-react";
import { Link } from "react-router-dom";
import { buttonVariants } from "../components/ui/button";
import { Card } from "../components/ui/card";
import { useAuth } from "../features/auth/auth";

const features = [
  {
    icon: <UploadCloud className="h-5 w-5" />,
    title: "Upload your PDFs",
    body: "Drop in reports, papers or manuals. Processing runs in the background and shows live status.",
  },
  {
    icon: <FileSearch className="h-5 w-5" />,
    title: "Hybrid retrieval",
    body: "BM25 keyword search fused with dense vector search over your own documents only.",
  },
  {
    icon: <BadgeCheck className="h-5 w-5" />,
    title: "Verified citations",
    body: "Every quotation is checked character-for-character against the cited page by code, not by the model.",
  },
  {
    icon: <Quote className="h-5 w-5" />,
    title: "Open the exact page",
    body: "Click any citation to open the original PDF at the right page in the built-in viewer.",
  },
  {
    icon: <MessageSquareText className="h-5 w-5" />,
    title: "Grounded conversations",
    body: "Answers stream in real time, remember conversation context and refuse when evidence is missing.",
  },
  {
    icon: <Lock className="h-5 w-5" />,
    title: "Private workspaces",
    body: "Each account has its own storage, index, vectors and answer cache. Tenants never see each other's data.",
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const primaryTo = user ? "/dashboard" : "/register";
  const primaryLabel = user ? "Open dashboard" : "Create free account";

  return (
    <div className="min-h-full bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 text-lg font-semibold text-slate-900">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <FileText className="h-4 w-4" />
          </div>
          DocuMind AI
        </div>
        <nav className="flex items-center gap-2">
          {user ? (
            <Link to="/dashboard" className={buttonVariants({ variant: "default" })}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className={buttonVariants({ variant: "ghost" })}>
                Sign in
              </Link>
              <Link to="/register" className={buttonVariants({ variant: "default" })}>
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-12 text-center sm:pt-20">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            <ShieldCheck className="h-3.5 w-3.5" /> Evidence-grounded document intelligence
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold leading-tight tracking-tight text-slate-900 sm:text-5xl">
            Ask your PDFs anything. <br className="hidden sm:block" />
            Get answers with verified page citations.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600">
            DocuMind AI turns your documents into a private, searchable knowledge base. Every answer points
            to the exact document, page and quotation — and code verifies the quotation is really on that
            page.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link to={primaryTo} className={buttonVariants({ size: "lg" })}>
              {primaryLabel} <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/login" className={buttonVariants({ size: "lg", variant: "outline" })}>
              Sign in to your workspace
            </Link>
          </div>
        </section>

        <section className="border-y border-slate-200 bg-slate-50/70 py-16">
          <div className="mx-auto max-w-6xl px-6">
            <h2 className="text-center text-2xl font-semibold text-slate-900">
              Built for answers you can actually check
            </h2>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((feature) => (
                <Card key={feature.title} className="p-5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    {feature.icon}
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-slate-900">{feature.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{feature.body}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div>
              <h2 className="text-2xl font-semibold text-slate-900">How it works</h2>
              <ol className="mt-6 space-y-4 text-sm">
                {[
                  ["Create an account", "Sessions use secure HTTP-only cookies; passwords are hashed with bcrypt."],
                  ["Upload PDFs", "Files are validated, stored privately and indexed asynchronously."],
                  ["Ask questions", "Hybrid search finds the relevant passages; the model answers only from them."],
                  ["Inspect citations", "Open the cited page in the PDF viewer and read the verified quotation."],
                ].map(([title, body], index) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                      {index + 1}
                    </span>
                    <div>
                      <p className="font-semibold text-slate-900">{title}</p>
                      <p className="mt-0.5 text-slate-600">{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <Card className="space-y-3 bg-slate-950 p-6 text-slate-200">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Example answer</p>
              <p className="text-sm leading-relaxed">
                The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970{" "}
                <span className="rounded bg-indigo-500/25 px-1 font-semibold text-indigo-200">[1]</span>.
              </p>
              <div className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-xs">
                <div className="flex items-center gap-2 font-medium text-emerald-400">
                  <BadgeCheck className="h-3.5 w-3.5" /> Verified · Flood_Damage_East_Rapti_1970.pdf · Page 1
                </div>
                <p className="mt-2 italic leading-relaxed text-slate-300">
                  “The 24-hour rainfall depth of 540 mm at Tistung was recorded in July 1970.”
                </p>
              </div>
              <p className="text-[11px] text-slate-500">
                Exact-quotation verification runs independently of the language model.
              </p>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 py-8 text-center text-xs text-slate-500">
        DocuMind AI — multi-user LLM + RAG document intelligence platform
      </footer>
    </div>
  );
}
