import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { setCsrfToken } from "../../lib/api";
import { empty, json, mockApi, renderAt, testUser } from "../../test/utils";
import { AdminPage } from "../admin/AdminPage";
import { SettingsPage } from "./SettingsPage";

describe("SettingsPage", () => {
  it("shows the profile, usage totals and recent usage rows", async () => {
    mockApi({
      "GET /api/usage": () =>
        json({
          usage: { requests: 3, promptTokens: 300, completionTokens: 30 },
          recent: [
            {
              id: "u1",
              kind: "chat",
              model: "qwen3.5:4b",
              promptTokens: 100,
              completionTokens: 10,
              createdAt: new Date().toISOString(),
            },
          ],
        }),
    });
    renderAt({ path: "/settings", element: <SettingsPage /> });

    expect(await screen.findByText("Alice")).toBeInTheDocument();
    expect(screen.getByText("alice@example.com")).toBeInTheDocument();
    expect(await screen.findByText("Questions asked")).toBeInTheDocument();
    expect(await screen.findByText("Question")).toBeInTheDocument();
    expect(screen.getByText("just now")).toBeInTheDocument();
  });

  it("requires the current password before deleting the account", async () => {
    const user = userEvent.setup();
    setCsrfToken("csrf-account");
    const { calls } = mockApi({
      "GET /api/usage": () =>
        json({ usage: { requests: 0, promptTokens: 0, completionTokens: 0 }, recent: [] }),
      "DELETE /api/account": () => empty(204),
      "POST /api/auth/logout": () => empty(204),
    });
    renderAt({
      path: "/settings",
      element: <SettingsPage />,
      extraRoutes: [{ path: "/", element: <div>Landing After Delete</div> }],
    });

    await screen.findByText("Alice");
    await user.click(screen.getByRole("button", { name: /Delete my account/ }));
    await user.click(screen.getByRole("button", { name: /Permanently delete everything/ }));
    expect(await screen.findByText("Enter your password to confirm")).toBeInTheDocument();
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);

    await user.type(screen.getByLabelText("Confirm your password"), "Password12345");
    await user.click(screen.getByRole("button", { name: /Permanently delete everything/ }));

    expect(await screen.findByText("Landing After Delete")).toBeInTheDocument();
    const deleteCall = calls.find((call) => call.method === "DELETE");
    expect(deleteCall?.path).toBe("/api/account");
    expect(deleteCall?.body).toEqual({ password: "Password12345" });
    expect(deleteCall?.headers.get("X-CSRF-Token")).toBe("csrf-account");
    await waitFor(() =>
      expect(calls.some((call) => call.path === "/api/auth/logout")).toBe(true),
    );
  });

  it("shows the API error when the password is wrong", async () => {
    const user = userEvent.setup();
    mockApi({
      "GET /api/usage": () =>
        json({ usage: { requests: 0, promptTokens: 0, completionTokens: 0 }, recent: [] }),
      "DELETE /api/account": () =>
        json({ error: { code: "invalid_request", message: "Current password is incorrect" } }, 400),
    });
    renderAt({ path: "/settings", element: <SettingsPage /> });

    await screen.findByText("Alice");
    await user.click(screen.getByRole("button", { name: /Delete my account/ }));
    await user.type(screen.getByLabelText("Confirm your password"), "WrongPassword1");
    await user.click(screen.getByRole("button", { name: /Permanently delete everything/ }));

    expect(await screen.findAllByText("Current password is incorrect")).not.toHaveLength(0);
  });
});

describe("AdminPage", () => {
  it("renders global statistics for an admin", async () => {
    mockApi({
      "GET /api/admin/stats": () =>
        json({
          stats: {
            users: 4,
            documents: 12,
            conversations: 7,
            messages: 21,
            usage: { requests: 9, promptTokens: 1000, completionTokens: 200 },
          },
        }),
    });
    renderAt({
      path: "/admin",
      element: <AdminPage />,
      user: { ...testUser, role: "admin" },
    });

    expect(await screen.findByText("Users")).toBeInTheDocument();
    expect(screen.getByText("1,000")).toBeInTheDocument();
    expect(screen.getByText("21")).toBeInTheDocument();
  });

  it("explains that admin access is required for normal users", async () => {
    mockApi({
      "GET /api/admin/stats": () =>
        json({ error: { code: "forbidden", message: "Administrator access required" } }, 403),
    });
    renderAt({ path: "/admin", element: <AdminPage /> });
    expect(await screen.findByText("Administrator access required")).toBeInTheDocument();
  });
});
