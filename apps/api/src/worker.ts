import { connectDatabase, disconnectDatabase } from "./db.js";
import { logger } from "./logger.js";
import { startDocumentWorker } from "./queue/worker.js";

async function main(): Promise<void> {
  await connectDatabase();
  const worker = startDocumentWorker();
  logger.info({ queue: "document-processing" }, "document worker listening");

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "worker shutting down");
    await worker.close();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  logger.fatal({ err: error }, "worker failed to start");
  process.exit(1);
});
