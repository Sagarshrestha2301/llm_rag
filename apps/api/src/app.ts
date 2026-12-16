import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { pinoHttp } from "pino-http";
import { corsOrigins, env } from "./config.js";
import { databaseState } from "./db.js";
import { AppError, errorHandler, notFound } from "./errors.js";
import { logger } from "./logger.js";
import { attachSession } from "./middleware/auth.js";
import { authRouter } from "./routes/auth.js";
import { accountRouter } from "./routes/account.js";
import { conversationsRouter } from "./routes/conversations.js";
import { documentsRouter } from "./routes/documents.js";
import { adminRouter } from "./routes/admin.js";
import { usageRouter } from "./routes/usage.js";
import * as rag from "./services/ragClient.js";

const skipLimits = () => env.NODE_ENV === "test";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new AppError(403, "origin_not_allowed", "Origin is not allowed"));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: env.NODE_ENV !== "test",
      genReqId: (request: { headers: Record<string, string | string[] | undefined> }) =>
        (request.headers["x-request-id"] as string) ?? randomUUID(),
    }),
  );

  app.use(
    "/api",
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      limit: env.RATE_LIMIT_MAX,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      skip: skipLimits,
    }),
  );
  app.use(attachSession);

  app.get("/api/health", async (_request, response) => {
    const database = databaseState();
    const engine = await rag.health();
    const ok = database === "connected";
    response.status(ok ? 200 : 503).json({
      ok,
      service: "documind-api",
      database,
      rag: engine,
      time: new Date().toISOString(),
    });
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: skipLimits,
  });

  app.use("/api/auth", authLimiter, authRouter);
  app.use("/api/account", accountRouter);
  app.use("/api/documents", documentsRouter);
  app.use("/api/conversations", conversationsRouter);
  app.use("/api/usage", usageRouter);
  app.use("/api/admin", adminRouter);

  app.use((_request, _response, next) => next(notFound("Route not found")));
  app.use(errorHandler);
  return app;
}
