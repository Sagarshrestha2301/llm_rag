import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { Providers, makeQueryClient, testUser } from "../../test/utils";
import { AppShell } from "./AppShell";

function renderShell({
  user = testUser,
  route = "/documents",
}: {
  user?: typeof testUser;
  route?: string;
} = {}) {
  return render(
    <Providers queryClient={makeQueryClient()} user={user} initialEntries={[route]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/documents" element={<div>Documents screen</div>} />
          <Route path="/dashboard" element={<div>Dashboard screen</div>} />
        </Route>
      </Routes>
    </Providers>,
  );
}

describe("AppShell", () => {
  it("shows the brand lockup, the signed-in identity and the workspace navigation", () => {
    renderShell();

    expect(screen.getByText("Documents screen")).toBeInTheDocument();
    expect(screen.getAllByText("RAGar").length).toBeGreaterThan(0);
    expect(screen.getAllByText("The Ocean of Intelligence").length).toBeGreaterThan(0);
    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign out/ })).toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      "Dashboard",
      "Documents",
      "Chat",
      "Settings",
    ]);
    expect(nav.querySelector('a[href="/documents"]')).toHaveAttribute("aria-current", "page");
    expect(nav.querySelector('a[href="/admin"]')).toBeNull();
  });

  it("adds the Admin entry for administrators only", () => {
    renderShell({ user: { ...testUser, role: "admin" } });
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const adminLink = nav.querySelector('a[href="/admin"]');
    expect(adminLink).not.toBeNull();
    expect(adminLink?.textContent).toContain("Admin");
  });

  it("opens and closes the mobile navigation drawer", async () => {
    const user = userEvent.setup();
    renderShell();

    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    const scrim = screen.getByRole("button", { name: "Close navigation" });
    expect(scrim).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Close navigation" })).not.toBeInTheDocument();
  });
});
