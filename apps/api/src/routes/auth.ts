import { Router } from "express";
import { clearSessionCookie, requireAuth, requireCsrf, setSessionCookie } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../schemas/index.js";
import {
  destroySession,
  login,
  register,
  requireUser,
  rotateCsrf,
} from "../services/authService.js";
import { unauthorized } from "../errors.js";

export const authRouter = Router();

function view(user: { _id: unknown; email: string; name: string; role: string }) {
  return { id: String(user._id), email: user.email, name: user.name, role: user.role };
}

authRouter.post("/register", validateBody(registerSchema), async (request, response) => {
  const { userId, session } = await register(request.body);
  const user = await requireUser(userId);
  setSessionCookie(response, session.token);
  response.status(201).json({ user: view(user), csrfToken: session.csrfToken });
});

authRouter.post("/login", validateBody(loginSchema), async (request, response) => {
  const result = await login(request.body.email, request.body.password);
  if (!result) {
    throw unauthorized("Email or password is incorrect");
  }
  const user = await requireUser(result.userId);
  setSessionCookie(response, result.session.token);
  response.json({ user: view(user), csrfToken: result.session.csrfToken });
});

authRouter.post("/logout", requireAuth, requireCsrf, async (request, response) => {
  await destroySession(request.auth!.sessionId);
  clearSessionCookie(response);
  response.status(204).end();
});

authRouter.get("/session", async (request, response) => {
  if (!request.auth) {
    response.json({ user: null });
    return;
  }
  const user = await requireUser(request.auth.userId);
  const csrfToken = await rotateCsrf(request.auth.sessionId);
  response.json({ user: view(user), csrfToken });
});

authRouter.get("/me", requireAuth, async (request, response) => {
  const user = await requireUser(request.auth!.userId);
  const csrfToken = await rotateCsrf(request.auth!.sessionId);
  response.json({ user: view(user), csrfToken });
});
