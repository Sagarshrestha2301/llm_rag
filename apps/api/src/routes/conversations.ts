import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import {
  createConversationSchema,
  sendMessageSchema,
  updateConversationSchema,
} from "../schemas/index.js";
import {
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  listMessages,
  updateConversation,
} from "../services/conversationService.js";
import {
  persistAnswer,
  prepareChat,
  sendMessage,
} from "../services/chatService.js";
import * as rag from "../services/ragClient.js";
import { upstream } from "../errors.js";

export const conversationsRouter = Router();

const chatLimiter = rateLimit({
  windowMs: 60_000,
  limit: env.CHAT_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  skip: () => env.NODE_ENV === "test",
});

conversationsRouter.use(requireAuth);

conversationsRouter.get("/", async (request, response) => {
  const conversations = await listConversations(request.auth!.userId);
  response.json({ conversations });
});

conversationsRouter.post(
  "/",
  requireCsrf,
  validateBody(createConversationSchema),
  async (request, response) => {
    const conversation = await createConversation(request.auth!.userId, request.body);
    response.status(201).json({ conversation });
  },
);

conversationsRouter.get("/:id", async (request, response) => {
  const conversation = await getConversation(request.auth!.userId, (request.params as { id: string }).id);
  response.json({ conversation });
});

conversationsRouter.patch(
  "/:id",
  requireCsrf,
  validateBody(updateConversationSchema),
  async (request, response) => {
    const conversation = await updateConversation(
      request.auth!.userId,
      (request.params as { id: string }).id,
      request.body,
    );
    response.json({ conversation });
  },
);

conversationsRouter.delete("/:id", requireCsrf, async (request, response) => {
  await deleteConversation(request.auth!.userId, (request.params as { id: string }).id);
  response.status(204).end();
});

conversationsRouter.get("/:id/messages", async (request, response) => {
  const messages = await listMessages(request.auth!.userId, (request.params as { id: string }).id);
  response.json({ messages });
});

conversationsRouter.post(
  "/:id/messages",
  requireCsrf,
  chatLimiter,
  validateBody(sendMessageSchema),
  async (request, response) => {
    const result = await sendMessage(
      request.auth!.userId,
      (request.params as { id: string }).id,
      request.body.question,
    );
    response.status(201).json(result);
  },
);

/**
 * Server-sent events over POST. `EventSource` cannot send a CSRF header, so the browser
 * client uses `fetch` with a readable stream. Ownership and readiness are resolved before
 * the stream opens, which keeps 404/409 as ordinary JSON errors.
 */
conversationsRouter.post(
  "/:id/messages/stream",
  requireCsrf,
  chatLimiter,
  validateBody(sendMessageSchema),
  async (request, response) => {
    const owner = request.auth!.userId;
    const conversationId = (request.params as { id: string }).id;
    const question = request.body.question;
    const prepared = await prepareChat(owner, conversationId);

    response.status(200);
    response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader("Connection", "keep-alive");
    response.setHeader("X-Accel-Buffering", "no");
    response.flushHeaders();

    const send = (event: string, data: unknown): void => {
      if (response.writableEnded) {
        return;
      }
      response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    send("start", { conversationId });

    const state: { final: rag.RagAnswer | null; failure: string } = {
      final: null,
      failure: "",
    };
    try {
      await rag.streamChat(
        {
          userId: owner,
          question,
          history: prepared.history,
          documentIds: prepared.documentIds,
        },
        (event) => {
          if (event.event === "token") {
            send("token", { text: event.text });
          } else if (event.event === "reset") {
            send("reset", {});
          } else if (event.event === "done") {
            state.final = event.payload;
          } else if (event.event === "error") {
            state.failure = event.message;
          }
        },
      );
      if (state.failure) {
        throw upstream(state.failure);
      }
      const final = state.final;
      if (!final) {
        throw upstream("The document engine ended without an answer");
      }
      const persisted = await persistAnswer(
        owner,
        prepared.conversation,
        question,
        final,
        prepared.documentIds,
      );
      send("done", persisted);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The answer could not be completed";
      send("error", { message });
    } finally {
      if (!response.writableEnded) {
        response.end();
      }
    }
  },
);
