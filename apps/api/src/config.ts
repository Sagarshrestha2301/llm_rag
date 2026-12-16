import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

// The repository root `.env` is the shared file; `apps/api/.env` may override it.
loadEnv({ path: [path.resolve(process.cwd(), "../../.env"), path.resolve(process.cwd(), ".env")] });

// Anchored to the repository root so `npm run dev` from `apps/api` shares the same
// storage directory as the RAG engine, whatever the working directory is.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const bool = (fallback: "true" | "false") =>
  z.enum(["true", "false"]).default(fallback).transform((value) => value === "true");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  PUBLIC_WEB_URL: z.string().url().default("http://localhost:5173"),

  MONGODB_URI: z.string().min(1).default("mongodb://127.0.0.1:27017/ragar"),

  SESSION_SECRET: z.string().min(32).default("development-only-session-secret-change-me"),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  COOKIE_SECURE: bool("false"),
  // "none" is required when the frontend and API are on different sites (e.g. Vercel +
  // a separate API host); it requires COOKIE_SECURE=true. Same-site subdomains can use lax.
  COOKIE_SAME_SITE: z.enum(["lax", "none"]).default("lax"),
  CORS_ORIGINS: z.string().default("http://localhost:5173"),

  RAG_SERVICE_URL: z.string().url().default("http://127.0.0.1:8001"),
  RAG_SERVICE_TOKEN: z.string().min(8).default("dev-internal-token-change-me"),
  RAG_TIMEOUT_MS: z.coerce.number().int().min(1000).default(300_000),

  STORAGE_DRIVER: z.enum(["local", "r2"]).default("local"),
  STORAGE_ROOT: z.string().default(path.join(repoRoot, "storage")),
  UPLOAD_MAX_BYTES: z.coerce.number().int().min(1024).default(26_214_400),
  DOCUMENT_QUOTA: z.coerce.number().int().min(1).default(100),
  STORAGE_QUOTA_BYTES: z.coerce.number().int().min(1024).default(524_288_000),
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET: z.string().optional(),
  R2_ENDPOINT: z.string().url().optional(),

  REDIS_URL: z.string().default("redis://127.0.0.1:6379/0"),
  QUEUE_DRIVER: z.enum(["redis", "inline"]).default("inline"),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
});

export type Env = z.infer<typeof EnvSchema>;

function parseEnv(): Env {
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (parsed.data.COOKIE_SAME_SITE === "none" && !parsed.data.COOKIE_SECURE) {
    throw new Error("COOKIE_SAME_SITE=none requires COOKIE_SECURE=true");
  }
  if (parsed.data.NODE_ENV === "production") {
    if (parsed.data.SESSION_SECRET.startsWith("development-only")) {
      throw new Error("SESSION_SECRET must be set in production");
    }
    if (!parsed.data.COOKIE_SECURE) {
      throw new Error("COOKIE_SECURE must be true in production");
    }
    if (parsed.data.RAG_SERVICE_TOKEN === "dev-internal-token-change-me") {
      throw new Error("RAG_SERVICE_TOKEN must be set in production");
    }
    if (parsed.data.STORAGE_DRIVER === "r2") {
      for (const key of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const) {
        if (!parsed.data[key]) {
          throw new Error(`${key} must be set when STORAGE_DRIVER=r2`);
        }
      }
    }
  }
  return parsed.data;
}

export const env = parseEnv();

export const corsOrigins = env.CORS_ORIGINS.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export const sessionCookieName = "ragar_session";
export const sessionTtlMs = env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
