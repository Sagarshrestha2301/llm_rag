import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "../features/auth/auth";
import type { User } from "../types";

export interface RecordedCall {
  method: string;
  path: string;
  headers: Headers;
  body: unknown;
}

type HandlerResult = Response | Promise<Response>;
type Handler = (call: RecordedCall, url: URL) => HandlerResult;

/**
 * Route table keyed by "METHOD /path". Unknown routes fail loudly so a test cannot pass
 * by accident against an unmocked endpoint.
 */
export function mockApi(routes: Record<string, Handler>): {
  calls: RecordedCall[];
  fetchMock: ReturnType<typeof vi.fn>;
} {
  const calls: RecordedCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, "http://localhost");
    const method = (init.method ?? "GET").toUpperCase();
    const path = url.pathname;
    let body: unknown = undefined;
    if (typeof init.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const call: RecordedCall = { method, path, headers: new Headers(init.headers), body };
    calls.push(call);
    const handler = routes[`${method} ${path}`];
    if (!handler) {
      throw new Error(`Unexpected fetch: ${method} ${path}`);
    }
    return handler(call, url);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function empty(status = 204): Response {
  return new Response(null, { status });
}

export interface SseFrame {
  event: string;
  data: unknown;
}

export function sse(frames: SseFrame[]): Response {
  const text = frames
    .map((frame) => `event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`)
    .join("");
  const encoder = new TextEncoder();
  // Split the payload across two chunks to exercise the incremental parser.
  const middle = Math.floor(text.length / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(text.slice(0, middle)));
      controller.enqueue(encoder.encode(text.slice(middle)));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}

export const testUser: User = {
  id: "6650f1c2a4b8c9d1e2f3a4b5",
  email: "alice@example.com",
  name: "Alice",
  role: "user",
};

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  });
}

export function Providers({
  children,
  queryClient,
  user,
  initialEntries = ["/"],
}: {
  children: ReactNode;
  queryClient: QueryClient;
  user: User | null;
  initialEntries?: string[];
}) {
  queryClient.setQueryData(["auth", "me"], user);
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <AuthProvider>{children}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

/** Render a single component at a route with optional sibling routes for navigation checks. */
export function renderAt({
  path,
  route = path,
  element,
  extraRoutes = [],
  user = testUser,
  queryClient = makeQueryClient(),
}: {
  path: string;
  route?: string;
  element: ReactNode;
  extraRoutes?: Array<{ path: string; element: ReactNode }>;
  user?: User | null;
  queryClient?: QueryClient;
}) {
  return render(
    <Providers queryClient={queryClient} user={user} initialEntries={[route]}>
      <Routes>
        <Route path={path} element={element} />
        {extraRoutes.map((extra) => (
          <Route key={extra.path} path={extra.path} element={extra.element} />
        ))}
      </Routes>
    </Providers>,
  );
}
