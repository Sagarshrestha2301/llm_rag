import { Worker } from "bullmq";
import { env } from "../config.js";
import { processDocumentJob, type DocumentJobPayload } from "../jobs/documentProcessor.js";
import { logger } from "../logger.js";
import { DOCUMENT_QUEUE } from "./index.js";
import { createRedisConnection } from "./connection.js";

export function startDocumentWorker(): Worker<DocumentJobPayload> {
  const worker = new Worker<DocumentJobPayload>(
    DOCUMENT_QUEUE,
    async (job) => {
      logger.info({ jobId: job.id, attempts: job.attemptsMade + 1 }, "processing document");
      await processDocumentJob(job.data);
    },
    {
      connection: createRedisConnection(),
      concurrency: env.WORKER_CONCURRENCY,
    },
  );

  worker.on("failed", (job, error) => {
    logger.error({ jobId: job?.id, err: error }, "document job failed");
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "document worker connection error");
  });
  return worker;
}
