import { Link, Navigate, Route, Routes } from "react-router-dom";
import { BrandLockup } from "./components/brand/Brand";
import { buttonVariants } from "./components/ui/button";
import { AppShell } from "./components/layout/AppShell";
import { LoginPage } from "./features/auth/LoginPage";
import { ProtectedRoute } from "./features/auth/ProtectedRoute";
import { RegisterPage } from "./features/auth/RegisterPage";
import { useAuth } from "./features/auth/auth";
import { AdminPage } from "./features/admin/AdminPage";
import { ChatPage } from "./features/chat/ChatPage";
import { DashboardPage } from "./features/dashboard/DashboardPage";
import { DocumentsPage } from "./features/documents/DocumentsPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import { LandingPage } from "./pages/LandingPage";

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <div className="min-h-full bg-surface" aria-busy="true" />;
  }
  if (user) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function NotFoundPage() {
  return (
    <div
      data-surface="dark"
      className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-abyss-900 px-6 py-16 text-center"
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[60%] w-full"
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

      <div className="relative flex w-full max-w-md flex-col items-center">
        <BrandLockup to="/" surface="dark" />
        <p className="mt-12 font-mono text-[13px] tracking-[0.08em] text-brass-400">404</p>
        <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-[-0.02em] text-mist-50">
          Page not found
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-mist-100">
          The page you are looking for does not exist.
        </p>
        <Link to="/" className={buttonVariants({ variant: "inverse", className: "mt-8" })}>
          Go home
        </Link>
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        }
      />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/chat/:conversationId" element={<ChatPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/admin" element={<AdminPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
