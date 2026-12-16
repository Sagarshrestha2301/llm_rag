import type { CookieOptions, NextFunction, Request, Response } from "express";
import { env, sessionCookieName, sessionTtlMs } from "../config.js";
import { forbidden, unauthorized } from "../errors.js";
import { findSession, hashToken, sameToken } from "../services/authService.js";

export interface AuthContext {
  userId: string;
  sessionId: string;
  csrfHash: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: env.COOKIE_SAME_SITE,
  secure: env.COOKIE_SECURE,
  path: "/",
  maxAge: sessionTtlMs,
};

export function setSessionCookie(response: Response, token: string): void {
  response.cookie(sessionCookieName, token, cookieOptions);
}

export function clearSessionCookie(response: Response): void {
  response.clearCookie(sessionCookieName, { ...cookieOptions, maxAge: undefined });
}

export async function attachSession(
  request: Request,
  _response: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = request.cookies?.[sessionCookieName] as string | undefined;
    if (!token) {
      next();
      return;
    }
    const session = await findSession(token);
    if (!session) {
      next();
      return;
    }
    request.auth = {
      userId: String(session.user),
      sessionId: String(session._id),
      csrfHash: session.csrfHash,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(request: Request, _response: Response, next: NextFunction): void {
  if (!request.auth) {
    next(unauthorized());
    return;
  }
  next();
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireCsrf(request: Request, _response: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(request.method)) {
    next();
    return;
  }
  const auth = request.auth;
  if (!auth) {
    next(unauthorized());
    return;
  }
  const supplied = request.header("x-csrf-token") ?? "";
  if (!supplied) {
    next(forbidden("Missing CSRF token"));
    return;
  }
  if (!sameToken(hashToken(supplied), auth.csrfHash)) {
    next(forbidden("Invalid CSRF token"));
    return;
  }
  next();
}
