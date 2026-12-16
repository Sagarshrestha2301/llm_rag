import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { logger } from "./logger.js";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, "invalid_request", message, details);

export const unauthorized = (message = "Authentication required") =>
  new AppError(401, "unauthorized", message);

export const forbidden = (message = "You do not have access to this resource") =>
  new AppError(403, "forbidden", message);

export const notFound = (message = "Not found") => new AppError(404, "not_found", message);

export const conflict = (message: string) => new AppError(409, "conflict", message);

export const tooLarge = (message: string) => new AppError(413, "payload_too_large", message);

export const upstream = (message: string) => new AppError(502, "upstream_error", message);

export function errorHandler(
  error: unknown,
  request: Request,
  response: Response,
  _next: NextFunction,
): void {
  if (error instanceof AppError) {
    response.status(error.status).json({
      error: { code: error.code, message: error.message, details: error.details ?? undefined },
    });
    return;
  }

  if (error instanceof ZodError) {
    response.status(400).json({
      error: {
        code: "invalid_request",
        message: "Request validation failed",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
    });
    return;
  }

  const maybeMongo = error as { code?: number; keyValue?: Record<string, unknown> };
  if (maybeMongo?.code === 11000) {
    const field = Object.keys(maybeMongo.keyValue ?? {})[0] ?? "field";
    response.status(409).json({
      error: { code: "conflict", message: `A record with that ${field} already exists` },
    });
    return;
  }

  logger.error({ err: error, path: request.path }, "unhandled request error");
  response.status(500).json({
    error: { code: "internal_error", message: "An unexpected error occurred" },
  });
}
