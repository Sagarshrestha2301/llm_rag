import { Router } from "express";
import { clearSessionCookie, requireAuth, requireCsrf } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { deleteAccountSchema } from "../schemas/index.js";
import { deleteAccount } from "../services/accountService.js";

export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.delete("/", requireCsrf, validateBody(deleteAccountSchema), async (request, response) => {
  await deleteAccount(request.auth!.userId, request.body.password);
  clearSessionCookie(response);
  response.status(204).end();
});
