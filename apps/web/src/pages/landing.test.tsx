import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderAt, testUser } from "../test/utils";
import { LandingPage } from "./LandingPage";

describe("LandingPage", () => {
  it("presents the RAGar identity and a real verified specimen", () => {
    renderAt({ path: "/", element: <LandingPage />, user: null });

    expect(screen.getByRole("heading", { level: 1, name: /Ask your PDFs\.\s*Get the page\./ })).toBeInTheDocument();
    expect(screen.getAllByText("Your documents. Your knowledge. Zero nonsense.").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/The Ocean of Intelligence/).length).toBeGreaterThan(0);

    // The specimen is the repository's own evaluation question, answer and verified quote.
    expect(screen.getByText("What was the 24-hour rainfall depth at Tistung in July 1970?")).toBeInTheDocument();
    expect(screen.getByText(/540 mm, recorded in July 1970 \[1\]/)).toBeInTheDocument();
    expect(screen.getAllByText("Verified by code").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Flood_Damage_East_Rapti_1970.pdf").length).toBeGreaterThan(0);
    expect(screen.getByText(/I couldn't find that in your documents\./)).toBeInTheDocument();
    expect(screen.getByText("Not found in your documents")).toBeInTheDocument();
  });

  it("links the primary actions to real routes for visitors and signed-in users", () => {
    const { unmount } = renderAt({ path: "/", element: <LandingPage />, user: null });

    const registerLinks = screen.getAllByRole("link", { name: "Create an account" });
    expect(registerLinks.length).toBeGreaterThan(0);
    for (const link of registerLinks) {
      expect(link).toHaveAttribute("href", "/register");
    }
    expect(screen.getAllByRole("link", { name: "Sign in" })[0]).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: /Sign in to your workspace/ })).toHaveAttribute("href", "/login");
    for (const id of ["evidence", "how-it-works", "zero-nonsense"]) {
      expect(document.getElementById(id)).not.toBeNull();
    }
    unmount();

    renderAt({ path: "/", element: <LandingPage />, user: testUser });
    const workspaceLinks = screen.getAllByRole("link", { name: "Open workspace" });
    expect(workspaceLinks.length).toBeGreaterThan(0);
    for (const link of workspaceLinks) {
      expect(link).toHaveAttribute("href", "/dashboard");
    }
    expect(screen.queryByRole("link", { name: /Sign in to your workspace/ })).not.toBeInTheDocument();
  });

  it("opens and closes the mobile site menu with Escape", async () => {
    const user = userEvent.setup();
    renderAt({ path: "/", element: <LandingPage />, user: null });

    await user.click(screen.getByRole("button", { name: "Open menu" }));
    const dialog = screen.getByRole("dialog", { name: "Site menu" });
    expect(dialog).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Site menu" })).not.toBeInTheDocument();
  });

  it("exposes the source repository link", () => {
    renderAt({ path: "/", element: <LandingPage />, user: null });
    const source = screen.getByRole("link", { name: "Source on GitHub" });
    expect(source).toHaveAttribute("href", "https://github.com/Sagarshrestha2301/llm_rag");
    expect(source).toHaveAttribute("rel", "noreferrer");
  });
});
