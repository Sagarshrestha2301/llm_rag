import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { json, mockApi, renderAt, testUser } from "../../test/utils";
import { LoginPage } from "./LoginPage";
import { RegisterPage } from "./RegisterPage";

describe("LoginPage", () => {
  it("validates the email before calling the API", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({});
    renderAt({
      path: "/login",
      element: <LoginPage />,
      extraRoutes: [{ path: "/dashboard", element: <div>Dashboard Home</div> }],
      user: null,
    });

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.type(screen.getByLabelText("Password"), "whatever");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Enter a valid email address")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("signs in and navigates to the dashboard", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      "POST /api/auth/login": () => json({ user: testUser, csrfToken: "csrf-login" }),
    });
    renderAt({
      path: "/login",
      element: <LoginPage />,
      extraRoutes: [{ path: "/dashboard", element: <div>Dashboard Home</div> }],
      user: null,
    });

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "Password12345");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Dashboard Home")).toBeInTheDocument();
    const loginCall = calls.find((call) => call.path === "/api/auth/login");
    expect(loginCall?.body).toEqual({ email: "alice@example.com", password: "Password12345" });
  });

  it("shows the API error for wrong credentials", async () => {
    const user = userEvent.setup();
    mockApi({
      "POST /api/auth/login": () =>
        json({ error: { code: "unauthorized", message: "Email or password is incorrect" } }, 401),
    });
    renderAt({ path: "/login", element: <LoginPage />, user: null });

    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "WrongPassword1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Email or password is incorrect")).toBeInTheDocument();
  });

  it("lets the user show and hide the password", async () => {
    const user = userEvent.setup();
    mockApi({});
    renderAt({ path: "/login", element: <LoginPage />, user: null });

    const field = screen.getByLabelText("Password");
    expect(field).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(field).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field).toHaveAttribute("type", "password");
  });
});

describe("RegisterPage", () => {
  it("rejects mismatched and weak passwords", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({});
    renderAt({ path: "/register", element: <RegisterPage />, user: null });

    await user.type(screen.getByLabelText("Name"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.type(screen.getByLabelText("Confirm password"), "different");
    await user.click(screen.getByRole("button", { name: /Create account/ }));

    expect(await screen.findByText("Use at least 10 characters")).toBeInTheDocument();
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("registers only name, email and password and navigates to the dashboard", async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      "POST /api/auth/register": () => json({ user: testUser, csrfToken: "csrf-register" }, 201),
    });
    renderAt({
      path: "/register",
      element: <RegisterPage />,
      extraRoutes: [{ path: "/dashboard", element: <div>Dashboard Home</div> }],
      user: null,
    });

    await user.type(screen.getByLabelText("Name"), "Alice");
    await user.type(screen.getByLabelText("Email"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "Password12345");
    await user.type(screen.getByLabelText("Confirm password"), "Password12345");
    await user.click(screen.getByRole("button", { name: /Create account/ }));

    expect(await screen.findByText("Dashboard Home")).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find((item) => item.path === "/api/auth/register");
      expect(call?.body).toEqual({
        name: "Alice",
        email: "alice@example.com",
        password: "Password12345",
      });
    });
  });
});
