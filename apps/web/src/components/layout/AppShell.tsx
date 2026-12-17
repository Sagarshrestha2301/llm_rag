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
import { useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/auth";
import { CitationViewerProvider } from "../../features/pdf/CitationViewer";
import { useDialogFocus } from "../../lib/useDialogFocus";
import { cn } from "../../lib/utils";
import { BrandLockup } from "../brand/Brand";
import { Button } from "../ui/button";

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/chat", label: "Chat", icon: MessageSquare },
  { to: "/settings", label: "Settings", icon: Settings },
];

function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const items = user?.role === "admin" ? [...navItems, { to: "/admin", label: "Admin", icon: Shield }] : navItems;

  const onLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-2 pt-5">
        <BrandLockup to="/dashboard" onClick={onNavigate} />
      </div>
      <nav className="flex-1 space-y-0.5 px-3 pt-4" aria-label="Main navigation">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-[background-color,color] duration-150",
                isActive
                  ? "bg-white font-semibold text-ink-950 ring-1 ring-ink-200"
                  : "font-medium text-ink-600 hover:bg-ink-100/80 hover:text-ink-900",
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  className={cn("h-4 w-4 shrink-0", isActive ? "text-tide-700" : "text-ink-500")}
                  aria-hidden="true"
                />
                <span className="flex-1 truncate">{item.label}</span>
                {isActive && <span className="h-1.5 w-1.5 rounded-full bg-brass-500" aria-hidden="true" />}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-ink-200 p-3">
        <div className="mb-2 px-2 pt-1">
          <p className="truncate text-sm font-medium text-ink-900">{user?.name}</p>
          <p className="truncate text-xs text-ink-500">{user?.email}</p>
        </div>
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={() => void onLogout()}>
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </Button>
      </div>
    </div>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(mobileOpen, drawerRef, () => setMobileOpen(false));

  return (
    <CitationViewerProvider>
      <div className="flex min-h-screen bg-ink-50">
        <aside className="fixed inset-y-0 left-0 hidden w-[248px] border-r border-ink-200 bg-ink-50 lg:block">
          <NavContent />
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
            <aside className="sheet-panel relative z-10 flex h-full w-[272px] flex-col bg-ink-50 shadow-sheet">
              <div className="flex justify-end px-3 pt-3">
                <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Close">
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="min-h-0 flex-1">
                <NavContent onNavigate={() => setMobileOpen(false)} />
              </div>
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col lg:pl-[248px]">
          <header className="flex items-center gap-2 border-b border-ink-200 bg-ink-50 px-3 py-3 lg:hidden">
            <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" aria-hidden="true" />
            </Button>
            <BrandLockup to="/dashboard" size="sm" />
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
            <Outlet />
          </main>
        </div>
      </div>
    </CitationViewerProvider>
  );
}
