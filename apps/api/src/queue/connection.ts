import { Redis } from "ioredis";
import { env } from "../config.js";

/**
 * BullMQ needs `maxRetriesPerRequest: null` on blocking connections. BullMQ accepts an
 * ioredis instance directly, so each queue and worker gets its own connection.
 */
export function createRedisConnection(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}
