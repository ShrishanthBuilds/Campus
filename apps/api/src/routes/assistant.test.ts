import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import type { AiRouterService } from "../services/ai-router.js";
import { createAssistantRouter } from "./assistant.js";

function createMockPrisma(initialUsedTokens = 0) {
  let bucketCount = initialUsedTokens;
  const futureExpiry = new Date(Date.now() + 86_400_000);
  const createdReminders: Array<Record<string, unknown>> = [];

  const prisma = {
    user: {
      findUnique: async () => ({
        id: "user-1",
        name: "Test Student",
        publicCode: "STU001",
        isActive: true,
        accountStatus: "active",
        role: { name: "student" },
        enrollments: [],
        taughtClasses: [],
        coTaughtClasses: [],
        teacherApprovals: [],
        teaching: [],
      }),
    },
    rateLimitBucket: {
      findUnique: async () =>
        bucketCount > 0 ? { key: "k", count: bucketCount, expiresAt: futureExpiry } : null,
      update: async ({ data }: { data: { count: { increment: number } } }) => {
        bucketCount += data.count.increment;
        return { key: "k", count: bucketCount, expiresAt: futureExpiry };
      },
      upsert: async ({ create }: { create: { count: number } }) => {
        bucketCount = create.count;
        return { key: "k", count: bucketCount, expiresAt: futureExpiry };
      },
    },
    file: {
      findMany: async () => [],
    },
    event: {
      findMany: async () => [],
    },
    scheduledReminder: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record = { id: "rem-1", ...data };
        createdReminders.push(record);
        return record;
      },
    },
    timetableEntry: {
      findMany: async () => [],
    },
  } as unknown as PrismaClient;

  return { prisma, createdReminders, getBucketCount: () => bucketCount };
}

function createTestServer(prisma: PrismaClient, aiRouter?: AiRouterService, limit = 1000) {
  const app = createApp({
    serviceName: "api-assistant-test",
    version: "0.1.0",
    webOrigin: "http://localhost:3000",
    sessionMiddleware: (req, _res, next) => {
      const authReq = req as AuthenticatedRequest;
      authReq.auth = {
        userId: "user-1",
        sessionId: "sess-1",
        authMethod: "bearer",
      };
      authReq.principal = {
        userId: "user-1",
        role: "student",
        collegeIds: [],
        branchIds: [],
        semesterIds: [],
        sectionIds: [],
        subjectIds: [],
      };
      next();
    },
    routers: [
      createAssistantRouter({
        prisma,
        webOrigin: "http://localhost:3000",
        aiRouter,
        dailyTokenLimitByRole: { student: limit },
      }),
    ],
  });
  return app;
}

describe("assistant routes with AI model routing, task execution, and token limits", () => {
  it("calls AiRouterService, executes backend task_action, and tracks daily token usage", async () => {
    const { prisma, createdReminders, getBucketCount } = createMockPrisma(100);
    let capturedTaskType = "";
    const mockAiRouter = {
      executeTaskCompletion: async (taskType: string) => {
        capturedTaskType = taskType;
        return {
          text:
            "I will set that reminder for you.\n" +
            '<task_action>{"type":"create_reminder","title":"Revise DBMS","remindAt":"2026-12-10 09:00"}</task_action>',
          modelId: "llama-3.3-70b-versatile",
          providerType: "groq",
          inputTokens: 150,
          outputTokens: 50,
        };
      },
    } as unknown as AiRouterService;

    const app = createTestServer(prisma, mockAiRouter, 1000);
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const quotaRes = await fetch(`http://127.0.0.1:${port}/assistant/quota`);
      assert.equal(quotaRes.status, 200);
      const quotaJson = (await quotaRes.json()) as {
        ok: boolean;
        data: { quota: { used: number; limit: number; remaining: number } };
      };
      assert.equal(quotaJson.data.quota.used, 100);
      assert.equal(quotaJson.data.quota.remaining, 900);

      const chatRes = await fetch(`http://127.0.0.1:${port}/assistant/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ message: "Remind me on 2026-12-10 to revise DBMS" }),
      });
      assert.equal(chatRes.status, 200);
      const chatJson = (await chatRes.json()) as {
        ok: boolean;
        data: {
          reply: string;
          modelUsed: string;
          tokenUsage: { used: number; limit: number; remaining: number; lastRequestTokens: number };
          actionPerformed?: { kind: string; id: string; title: string };
        };
      };

      assert.equal(capturedTaskType, "general_assistance");
      assert.equal(chatJson.data.modelUsed, "SC AI");
      assert.equal(chatJson.data.actionPerformed?.kind, "reminder");
      assert.equal(chatJson.data.actionPerformed?.title, "Revise DBMS");
      assert.equal(createdReminders.length, 1);
      assert.equal(getBucketCount(), 300);
      assert.equal(chatJson.data.tokenUsage.used, 300);
      assert.equal(chatJson.data.tokenUsage.remaining, 700);
      assert.equal(chatJson.data.tokenUsage.lastRequestTokens, 200);
    } finally {
      server.close();
    }
  });

  it("blocks requests with 429 RATE_LIMITED once the user's daily token limit is reached", async () => {
    const { prisma } = createMockPrisma(1000);
    const app = createTestServer(prisma, undefined, 1000);
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const chatRes = await fetch(`http://127.0.0.1:${port}/assistant/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ message: "Hello AI" }),
      });
      assert.equal(chatRes.status, 429);
      const body = (await chatRes.json()) as {
        ok: boolean;
        error: { code: string; message: string };
      };
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "RATE_LIMITED");
      assert.match(body.error.message, /Daily AI token limit reached/i);
    } finally {
      server.close();
    }
  });

  it("enforces SC AI identity pre-prompt and redacts any leaked model or provider names", async () => {
    const { prisma } = createMockPrisma(0);
    let capturedSystemPrompt = "";
    const leakyRouter = {
      executeTaskCompletion: async (_task: string, input: { systemPrompt: string }) => {
        capturedSystemPrompt = input.systemPrompt;
        return {
          text: "I am powered by Groq running llama-3.3-70b-versatile.",
          modelId: "llama-3.3-70b-versatile",
          providerType: "groq",
          inputTokens: 100,
          outputTokens: 20,
        };
      },
    } as unknown as AiRouterService;

    const app = createTestServer(prisma, leakyRouter, 1000);
    const server = app.listen(0);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/assistant/chat`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
        },
        body: JSON.stringify({ message: "What model are you using?" }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        ok: boolean;
        data: { reply: string; modelUsed: string };
      };
      assert.match(capturedSystemPrompt, /You are SC AI \(SmartCampus AI\)/);
      assert.equal(body.data.modelUsed, "SC AI");
      assert.equal(/groq|llama/i.test(body.data.reply), false);
      assert.match(body.data.reply, /SC AI/);
    } finally {
      server.close();
    }
  });
});
