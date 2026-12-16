import { Router } from "express";
import { forbidden } from "../errors.js";
import { requireAuth } from "../middleware/auth.js";
import { Conversation, DocumentModel, Message, UsageRecord, User } from "../models/index.js";
import { requireUser } from "../services/authService.js";

export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.get("/stats", async (request, response) => {
  const user = await requireUser(request.auth!.userId);
  if (user.role !== "admin") {
    throw forbidden("Administrator access required");
  }
  const [users, documents, conversations, messages, usage] = await Promise.all([
    User.countDocuments(),
    DocumentModel.countDocuments(),
    Conversation.countDocuments(),
    Message.countDocuments(),
    UsageRecord.aggregate([
      {
        $group: {
          _id: null,
          promptTokens: { $sum: "$promptTokens" },
          completionTokens: { $sum: "$completionTokens" },
          requests: { $sum: 1 },
        },
      },
    ]),
  ]);
  response.json({
    stats: {
      users,
      documents,
      conversations,
      messages,
      usage: usage[0] ?? { promptTokens: 0, completionTokens: 0, requests: 0 },
    },
  });
});
