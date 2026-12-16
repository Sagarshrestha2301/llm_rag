import { afterEach, describe, expect, it, vi } from "vitest";

describe("config cookie settings", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("rejects SameSite=None without a secure cookie", async () => {
    vi.stubEnv("COOKIE_SAME_SITE", "none");
    vi.stubEnv("COOKIE_SECURE", "false");
    vi.resetModules();
    await expect(import("../src/config.js")).rejects.toThrow(
      "COOKIE_SAME_SITE=none requires COOKIE_SECURE=true",
    );
  });

  it("accepts SameSite=None with a secure cookie", async () => {
    vi.stubEnv("COOKIE_SAME_SITE", "none");
    vi.stubEnv("COOKIE_SECURE", "true");
    vi.resetModules();
    const { env } = await import("../src/config.js");
    expect(env.COOKIE_SAME_SITE).toBe("none");
    expect(env.COOKIE_SECURE).toBe(true);
  });
});
