import { Router } from "express";
import mongoose from "mongoose";
import { requireAuth } from "../middleware/auth.js";
import { UsageRecord } from "../models/index.js";

export const usageRouter = Router();
usageRouter.use(requireAuth);

usageRouter.get("/", async (request, response) => {
  const owner = new mongoose.Types.ObjectId(request.auth!.userId);
  const [totals] = await UsageRecord.aggregate<{
    requests: number;
    promptTokens: number;
    completionTokens: number;
  }>([
    { $match: { owner } },
    {
      $group: {
        _id: null,
        requests: { $sum: 1 },
        promptTokens: { $sum: "$promptTokens" },
        completionTokens: { $sum: "$completionTokens" },
      },
    },
  ]);

  const recent = await UsageRecord.find({ owner }).sort({ createdAt: -1 }).limit(50).lean();
  response.json({
    usage: {
      requests: totals?.requests ?? 0,
      promptTokens: totals?.promptTokens ?? 0,
      completionTokens: totals?.completionTokens ?? 0,
    },
    recent: recent.map((record) => ({
      id: String(record._id),
      kind: record.kind,
      model: record.model ?? "",
      promptTokens: record.promptTokens ?? 0,
      completionTokens: record.completionTokens ?? 0,
      createdAt: record.createdAt,
    })),
  });
});
