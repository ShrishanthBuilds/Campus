import { Router } from "express";
import { z } from "zod";
import { success, type AiAssistantChatResponse } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { validate, validated } from "../lib/validation.js";
import { runAiAssistantChat } from "../services/ai-assistant.js";
import type { AiRouterService } from "../services/ai-router.js";
import type { PushNotificationAdapter } from "../services/notifications.js";

export interface AiAssistantRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly aiRouter?: AiRouterService;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly hiddenDailyLimit?: number;
  readonly now?: () => Date;
}

const chatBodySchema = z.object({
  message: z.string().trim().min(1).max(3000),
  mode: z.enum(["general", "assignment_builder"]).optional(),
  classId: z.string().uuid().optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(3000),
      }),
    )
    .max(12)
    .optional(),
  voiceMode: z.boolean().optional(),
});

export function createAiAssistantRouter(options: AiAssistantRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);

  router.post(
    "/ai/assistant/chat",
    requireAuth(),
    csrf,
    validate({ body: chatBodySchema }),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        if (!authReq.principal) {
          authReq.principal = await resolvePrincipal(options.prisma, authReq.auth!.userId);
        }
        const { body } = validated<{ body: z.infer<typeof chatBodySchema> }>(req);

        const outcome = await runAiAssistantChat(
          {
            prisma: options.prisma,
            ...(options.aiRouter ? { aiRouter: options.aiRouter } : {}),
            ...(options.pushAdapter ? { pushAdapter: options.pushAdapter } : {}),
            ...(options.hiddenDailyLimit !== undefined
              ? { hiddenDailyLimit: options.hiddenDailyLimit }
              : {}),
            ...(options.now ? { now: options.now } : {}),
          },
          authReq.principal,
          {
            message: body.message,
            ...(body.mode ? { mode: body.mode } : {}),
            ...(body.classId ? { classId: body.classId } : {}),
            ...(body.history ? { history: body.history } : {}),
            ...(body.voiceMode !== undefined ? { voiceMode: body.voiceMode } : {}),
          },
        );

        const payload: AiAssistantChatResponse = {
          reply: outcome.reply,
          warningLevel: outcome.warningLevel,
          warningMessage: outcome.warningMessage,
          action: outcome.action,
        };
        res.status(200).json(success(payload));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
