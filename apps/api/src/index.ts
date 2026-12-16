import { createApp } from "./app.js";
import { env } from "./config.js";
import { connectDatabase, disconnectDatabase } from "./db.js";
import { logger } from "./logger.js";

async function main(): Promise<void> {
  await connectDatabase();
  const app = createApp();
  const server = app.listen(env.API_PORT, () => {
    logger.info({ port: env.API_PORT, environment: env.NODE_ENV }, "DocuMind API listening");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  logger.fatal({ err: error }, "failed to start");
  process.exit(1);
});
