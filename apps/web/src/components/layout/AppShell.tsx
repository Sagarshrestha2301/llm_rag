import {
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Shield,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/auth";
import { CitationViewerProvider } from "../../features/pdf/CitationViewer";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { cn } from "../../lib/utils";
import { BrandLockup } from "../brand/Brand";
import { PageTransition } from "../motion";
import { ThemeToggle } from "../theme/ThemeToggle";
import { Button } from "../ui/button";

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/chat", label: "Chat", icon: MessageSquare },
  { to: "/settings", label: "Settings", icon: Settings },
];

function initials(name?: string) {
  if (!name) {
    return "R";
  }
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function NavContent({
  onNavigate,
  pillId,
}: {
  onNavigate?: () => void;
  pillId: string;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const items =
    user?.role === "admin" ? [...navItems, { to: "/admin", label: "Admin", icon: Shield }] : navItems;

  const onLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-2 pt-6">
        <BrandLockup to="/dashboard" onClick={onNavigate} />
      </div>
      <nav className="flex-1 space-y-1 px-3 pt-5" aria-label="Main navigation">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-[color,background-color] duration-150",
                isActive
                  ? "font-semibold text-fg-strong"
                  : "font-medium text-fg-muted hover:bg-sunken hover:text-fg",
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive &&
                  (reduced ? (
                    <span
                      className="absolute inset-0 rounded-lg bg-raised ring-1 ring-line"
                      aria-hidden="true"
                    />
                  ) : (
                    <motion.span
                      layoutId={pillId}
                      className="absolute inset-0 rounded-lg bg-raised ring-1 ring-line"
                      transition={{ type: "spring", stiffness: 520, damping: 42 }}
                      aria-hidden="true"
                    />
                  ))}
                <item.icon
                  className={cn(
                    "relative h-4 w-4 shrink-0",
                    isActive ? "text-accent" : "text-fg-subtle",
                  )}
                  aria-hidden="true"
                />
                <span className="relative flex-1 truncate">{item.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="border-t border-line p-3">
        <div className="mb-3 flex items-center gap-3 px-2 pt-1">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-abyss-800 text-xs font-semibold text-tide-200"
            aria-hidden="true"
          >
            {initials(user?.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-fg-strong">{user?.name}</p>
            <p className="truncate text-xs text-fg-subtle">{user?.email}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 justify-start"
            onClick={() => void onLogout()}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(mobileOpen, drawerRef, () => setMobileOpen(false));

  return (
    <CitationViewerProvider>
      <div className="flex min-h-screen bg-surface">
        <aside className="fixed inset-y-0 left-0 z-20 hidden w-[252px] border-r border-line bg-surface lg:block">
          <NavContent pillId="nav-pill-desktop" />
        </aside>

        {mobileOpen && (
          <div
            ref={drawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="fixed inset-0 z-40 flex focus:outline-none lg:hidden"
          >
            <button
              type="button"
              aria-label="Close navigation"
              className="sheet-scrim absolute inset-0 bg-ink-950/50"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="sheet-panel relative z-10 flex h-full w-[280px] flex-col bg-surface shadow-sheet">
              <div className="flex justify-end px-3 pt-3">
                <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Close">
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="min-h-0 flex-1">
                <NavContent
                  pillId="nav-pill-mobile"
                  onNavigate={() => setMobileOpen(false)}
                />
              </div>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col lg:pl-[252px]">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-3 lg:hidden">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </Button>
              <BrandLockup to="/dashboard" size="sm" />
            </div>
            <ThemeToggle />
          </header>

          <main className="mx-auto w-full max-w-[1140px] flex-1 px-4 py-5 sm:px-6 lg:px-9 lg:py-7">
            <PageTransition routeKey={location.pathname}>
              <Outlet />
            </PageTransition>
          </main>
        </div>
      </div>
    </CitationViewerProvider>
  );
}
