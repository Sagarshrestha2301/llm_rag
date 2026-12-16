import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      MONGODB_URI: "mongodb://127.0.0.1:27017/documind_test",
      SESSION_SECRET: "test-session-secret-that-is-long-enough-32",
      RAG_SERVICE_TOKEN: "test-service-token",
      RAG_SERVICE_URL: "http://127.0.0.1:8999",
      BCRYPT_ROUNDS: "10",
      STORAGE_ROOT: "./.test-storage",
      REDIS_URL: "redis://127.0.0.1:6379/15",
      LOG_LEVEL: "silent",
    },
    hookTimeout: 30_000,
    testTimeout: 30_000,
    pool: "forks",
    fileParallelism: false,
  },
});
