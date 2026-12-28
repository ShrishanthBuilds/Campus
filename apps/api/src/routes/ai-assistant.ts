import { Router } from "express";
import { z } from "zod";
import { decryptAiSecret, loadAiCredentialsMasterKey } from "@smartcampus/config";
import { success, type AiAssistantChatResponse } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { enforceUserQuota } from "../lib/quotas.js";
import { validate, validated } from "../lib/validation.js";
import { runAiAssistantChat } from "../services/ai-assistant.js";
import type { AiRouterService } from "../services/ai-router.js";
import type { PushNotificationAdapter } from "../services/notifications.js";

const GROQ_TTS_VOICES = ["autumn", "diana", "hannah", "austin", "daniel", "troy"] as const;
const GROQ_TTS_MODEL = "canopylabs/orpheus-v1-english";
const GROQ_TTS_TIMEOUT_MS = 12_000;
const MAX_TTS_AUDIO_BYTES = 8 * 1024 * 1024;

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

const ttsBodySchema = z.object({
  text: z.string().trim().min(1).max(1000),
  voice: z.enum(GROQ_TTS_VOICES).optional(),
});

async function resolveGroqTtsApiKey(prisma: PrismaClient): Promise<string | null> {
  const envKey = process.env["GROQ_API_KEY"]?.trim();
  try {
    const provider = await prisma.aiProviderConfig?.findFirst?.({
      where: { providerType: "groq", isActive: true },
      orderBy: [{ isVerified: "desc" }, { createdAt: "asc" }],
      include: {
        keys: {
          where: { isActive: true, healthStatus: { not: "invalid" } },
          orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
          take: 1,
        },
      },
    });
    const encrypted = provider?.keys?.[0]?.encryptedSecret;
    if (encrypted) {
      const masterKey = loadAiCredentialsMasterKey();
      const decrypted = decryptAiSecret(encrypted, masterKey).trim();
      if (decrypted) return decrypted;
    }
  } catch {
    // Fall back silently to env var or browser TTS if DB key cannot be decrypted
  }
  return envKey && envKey.length > 0 ? envKey : null;
}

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

  router.post(
    "/ai/assistant/tts",
    requireAuth(),
    csrf,
    validate({ body: ttsBodySchema }),
    async (req, res, next) => {
      try {
        const authReq = req as AuthenticatedRequest;
        await enforceUserQuota(options.prisma, {
          userId: authReq.auth!.userId,
          scope: "ai_task",
          maxPerDay: 150,
        });

        const groqKey = await resolveGroqTtsApiKey(options.prisma);
        if (!groqKey) {
          res.status(204).end();
          return;
        }

        const { body } = validated<{ body: z.infer<typeof ttsBodySchema> }>(req);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), GROQ_TTS_TIMEOUT_MS);
        try {
          const upstream = await fetch("https://api.groq.com/openai/v1/audio/speech", {
            method: "POST",
            signal: controller.signal,
            headers: {
              Authorization: `Bearer ${groqKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: GROQ_TTS_MODEL,
              voice: body.voice ?? "autumn",
              input: body.text,
              response_format: "wav",
            }),
          });
          if (!upstream.ok) {
            res.status(204).end();
            return;
          }
          const contentLen = Number(upstream.headers.get("content-length") ?? "0");
          if (Number.isFinite(contentLen) && contentLen > MAX_TTS_AUDIO_BYTES) {
            res.status(204).end();
            return;
          }
          const bytes = Buffer.from(await upstream.arrayBuffer());
          if (bytes.byteLength === 0 || bytes.byteLength > MAX_TTS_AUDIO_BYTES) {
            res.status(204).end();
            return;
          }
          res.setHeader("Content-Type", upstream.headers.get("content-type") || "audio/wav");
          res.setHeader("Cache-Control", "no-store");
          res.status(200).send(bytes);
        } catch {
          res.status(204).end();
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
