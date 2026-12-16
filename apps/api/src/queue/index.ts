import { Queue } from "bullmq";
import { env } from "../config.js";
import { logger } from "../logger.js";
import { processDocumentJob, type DocumentJobPayload } from "../jobs/documentProcessor.js";
import { createRedisConnection } from "./connection.js";

export const DOCUMENT_QUEUE = "document-processing";

let queue: Queue<DocumentJobPayload> | null = null;

function redisQueue(): Queue<DocumentJobPayload> {
  if (!queue) {
    queue = new Queue<DocumentJobPayload>(DOCUMENT_QUEUE, {
      connection: createRedisConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    });
  }
  return queue;
}

/**
 * `redis` is the production path: durable, survives restarts, retried by the worker.
 * `inline` runs after the current tick in the API process and exists so development and
 * tests work without Redis. It is not durable, and a crash loses the job - the reason it
 * is not the production default.
 */
export async function enqueueDocumentProcessing(payload: DocumentJobPayload): Promise<void> {
  if (env.QUEUE_DRIVER === "inline") {
    setImmediate(() => {
      void processDocumentJob(payload).catch((error: unknown) => {
        logger.error({ err: error, ...payload }, "inline document processing failed");
      });
    });
    return;
  }
  await redisQueue().add("process", payload, { jobId: payload.documentId });
}

export async function closeQueue(): Promise<void> {
  if (queue) {
    await queue.close();
    queue = null;
  }
}
