import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import type { AuthPrincipal } from "@smartcampus/auth";
import type { AiAssistantChatResponse } from "@smartcampus/contracts";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { resetMemoryQuotaBucketsForTest } from "../lib/quotas.js";
import { createAiAssistantRouter } from "./ai-assistant.js";
import type { AiRouterService } from "../services/ai-router.js";

const CLASS_ID = "11111111-1111-4111-8111-111111111111";
const BRANCH_ID = "33333333-3333-4333-8333-333333333333";

function buildMockPrisma(
  principal: AuthPrincipal,
  createdEvents: unknown[],
  createdAssignments: unknown[],
) {
  const teacherRow = {
    id: "tea-1",
    name: "Prof. Rao",
    email: "rao@smartcampus.edu",
    publicCode: "TEA-1",
  };
  return {
    classRoom: {
      findUnique: async () => ({ id: CLASS_ID, crId: "cr-1" }),
      findMany: async () => [
        {
          id: CLASS_ID,
          name: "AIML Sem 3",
          description: null,
          logoUrl: null,
          collegeId: "col-1",
          college: { id: "col-1", name: "VVIT" },
          branchId: BRANCH_ID,
          branch: { id: BRANCH_ID, name: "AIML" },
          semesterId: null,
          teacherId: "tea-1",
          teacher: teacherRow,
          teachers: [{ role: "owner", teacher: teacherRow }],
          crId: "cr-1",
          cr: { id: "cr-1", name: "CR One", email: "cr@smartcampus.edu" },
          inviteCode: "INV-AIML",
          teacherInviteCode: "TINV-AIML",
          whoCanSendMessages: "everyone",
          whoCanEditInfo: "teachers_only",
          whoCanPostResources: "everyone",
          timetableJson: [],
          timetableTimings: [],
          timetableSourceName: null,
          timetableUpdatedAt: null,
          createdAt: new Date("2026-12-01T00:00:00Z"),
          memberships: [
            {
              id: "mem-1",
              studentId: "stu-1",
              status: "approved",
              joinedVia: "invite",
              createdAt: new Date("2026-12-01T00:00:00Z"),
              student: {
                id: "stu-1",
                name: "Student One",
                email: "stu@smartcampus.edu",
                photoUrl: null,
                isProfilePublic: true,
              },
            },
          ],
        },
      ],
    },
    user: { findMany: async () => [] },
    semester: { findMany: async () => [] },
    file: { groupBy: async () => [], findMany: async () => [] },
    event: {
      groupBy: async () => [],
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `evt-${createdEvents.length + 1}`, ...data };
        createdEvents.push(rec);
        return rec;
      },
    },
    assignment: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `asg-${createdAssignments.length + 1}`, ...data };
        createdAssignments.push(rec);
        return rec;
      },
    },
    userClassAlias: { findMany: async () => [] },
    classTeacher: {
      findMany: async () => (principal.role === "teacher" ? [{ classId: CLASS_ID }] : []),
    },
    classMembership: {
      findMany: async () => [{ classId: CLASS_ID }],
    },
    classRoomCrLookup: async () => (principal.role === "cr" ? [CLASS_ID] : []),
    notificationPreference: { findMany: async () => [] },
    notification: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "notif-1", ...data }),
      createMany: async () => ({ count: 1 }),
    },
    enrollment: { findMany: async () => [] },
    auditLog: {
      findFirst: async () => null,
      create: async () => ({ id: "aud-1" }),
    },
  } as unknown as PrismaClient & { classRoom: { findMany: () => Promise<unknown[]> } };
}

async function startTestApp(
  principal: AuthPrincipal,
  hiddenDailyLimit = 10,
  aiRouter?: AiRouterService,
) {
  const createdEvents: unknown[] = [];
  const createdAssignments: unknown[] = [];
  const prisma = buildMockPrisma(principal, createdEvents, createdAssignments);

  // Align Prisma classRoom.findMany when getCrClassIds queries { where: { crId } }
  const origClassFindMany = prisma.classRoom.findMany;
  prisma.classRoom.findMany = (async (args?: {
    where?: Record<string, unknown>;
    select?: unknown;
  }) => {
    if (args?.where && "crId" in args.where) {
      return principal.role === "cr" ? [{ id: CLASS_ID }] : [];
    }
    if (args?.where && "teacherId" in args.where) {
      return principal.role === "teacher" ? [{ id: CLASS_ID }] : [];
    }
    return origClassFindMany();
  }) as typeof prisma.classRoom.findMany;

  const app = createApp({
    serviceName: "api-ai-assistant-test",
    version: "0.1.0",
    webOrigin: "http://localhost:3010",
    sessionMiddleware: (req, _res, next) => {
      const authReq = req as AuthenticatedRequest;
      authReq.auth = { userId: principal.userId, sessionId: "s1", authMethod: "bearer" };
      authReq.principal = principal;
      next();
    },
    routers: [
      createAiAssistantRouter({
        prisma,
        webOrigin: "http://localhost:3010",
        hiddenDailyLimit,
        ...(aiRouter ? { aiRouter } : {}),
      }),
    ],
  });

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    createdEvents,
    createdAssignments,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("AI Assistant RBAC and Hidden 50/90/100 Quota Thresholds", () => {
  it("allows teacher to create an event via AI in their class and warns only at 50%, 90%, and blocks at 100%", async () => {
    resetMemoryQuotaBucketsForTest();
    const teacher: AuthPrincipal = {
      userId: "tea-1",
      role: "teacher",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const harness = await startTestApp(teacher, 10);
    try {
      // Turn 1: Create event in AIML Sem 3 (under 50% -> warningLevel="none", no limits shown)
      const r1 = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message:
            'Create an academic event "Graph Algorithms Workshop" in AIML Sem 3 tomorrow at 2 PM at Auditorium',
        }),
      });
      assert.equal(r1.status, 200);
      const b1 = (await r1.json()) as { ok: boolean; data: AiAssistantChatResponse };
      assert.equal(b1.ok, true);
      assert.equal(b1.data.action.kind, "create_event");
      assert.equal(b1.data.action.executed, true);
      assert.equal(harness.createdEvents.length, 1);
      assert.equal(b1.data.warningLevel, "none");
      assert.equal(b1.data.warningMessage, null);

      // Turns 2..4 -> still under 50% (silent)
      for (let i = 2; i <= 4; i++) {
        const res = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: "List my classes" }),
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as { data: AiAssistantChatResponse };
        assert.equal(body.data.warningLevel, "none");
      }

      // Turn 5 (50% of 10) -> warns "50"
      const r5 = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "List my classes" }),
      });
      assert.equal(r5.status, 200);
      const b5 = (await r5.json()) as { data: AiAssistantChatResponse };
      assert.equal(b5.data.warningLevel, "50");
      assert.match(b5.data.warningMessage ?? "", /50%/);

      // Turns 6..8 -> silent
      for (let i = 6; i <= 8; i++) {
        const res = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: "List my classes" }),
        });
        const body = (await res.json()) as { data: AiAssistantChatResponse };
        assert.equal(body.data.warningLevel, "none");
      }

      // Turn 9 (90% of 10) -> warns "90"
      const r9 = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "List my classes" }),
      });
      const b9 = (await r9.json()) as { data: AiAssistantChatResponse };
      assert.equal(b9.data.warningLevel, "90");
      assert.match(b9.data.warningMessage ?? "", /90%/);

      // Turn 10 -> allowed (last unit), Turn 11 -> 100% blocked (429)
      const r10 = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "List my classes" }),
      });
      assert.equal(r10.status, 200);

      const r11 = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "One more message" }),
      });
      assert.equal(r11.status, 429);
      const b11 = (await r11.json()) as {
        ok: boolean;
        error: { code: string; message: string; details?: { warningLevel?: string } };
      };
      assert.equal(b11.ok, false);
      assert.equal(b11.error.code, "RATE_LIMITED");
      assert.equal(b11.error.details?.warningLevel, "100");
    } finally {
      await harness.close();
    }
  });

  it("blocks students from creating events or assignments via AI while letting CRs draft assignments", async () => {
    resetMemoryQuotaBucketsForTest();
    const student: AuthPrincipal = {
      userId: "stu-1",
      role: "student",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const cr: AuthPrincipal = {
      userId: "cr-1",
      role: "cr",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };

    const stuHarness = await startTestApp(student, 20);
    try {
      const evRes = await fetch(`${stuHarness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: 'Create an event "Hackathon Briefing" in AIML Sem 3 tomorrow at 4 PM',
        }),
      });
      assert.equal(evRes.status, 200);
      const evBody = (await evRes.json()) as { data: AiAssistantChatResponse };
      assert.equal(evBody.data.action.kind, "permission_denied");
      assert.equal(evBody.data.action.executed, false);
      assert.equal(stuHarness.createdEvents.length, 0);

      const asgRes = await fetch(`${stuHarness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "assignment_builder",
          message: "Give an assignment on dynamic programming",
        }),
      });
      const asgBody = (await asgRes.json()) as { data: AiAssistantChatResponse };
      assert.equal(asgBody.data.action.kind, "permission_denied");
      assert.equal(stuHarness.createdAssignments.length, 0);
    } finally {
      await stuHarness.close();
    }

    const crHarness = await startTestApp(cr, 20);
    try {
      const draftRes = await fetch(`${crHarness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "assignment_builder",
          classId: CLASS_ID,
          message: 'Make an assignment "Binary Tree Traversal Practice" for AIML Sem 3',
        }),
      });
      assert.equal(draftRes.status, 200);
      const draftBody = (await draftRes.json()) as { data: AiAssistantChatResponse };
      assert.equal(draftBody.data.action.kind, "draft_assignment");
      assert.equal(draftBody.data.action.draftAssignment?.title, "Binary Tree Traversal Practice");
    } finally {
      await crHarness.close();
    }
  });

  it("accepts optional boolean voiceMode, appends spoken-style instruction to system prompt, and rejects non-boolean values", async () => {
    resetMemoryQuotaBucketsForTest();
    const student: AuthPrincipal = {
      userId: "stu-voice-1",
      role: "student",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const capturedPrompts: string[] = [];
    const mockAiRouter = {
      executeTaskCompletion: async (_task: string, input: { systemPrompt: string }) => {
        capturedPrompts.push(input.systemPrompt);
        return {
          text: JSON.stringify({
            reply: "You have one class today: AIML Sem 3.",
            action: { kind: "none" },
          }),
        };
      },
    } as unknown as AiRouterService;

    const harness = await startTestApp(student, 20, mockAiRouter);
    try {
      const voiceRes = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "What classes do I have?", voiceMode: true }),
      });
      assert.equal(voiceRes.status, 200);
      const voiceBody = (await voiceRes.json()) as { ok: boolean; data: AiAssistantChatResponse };
      assert.equal(voiceBody.ok, true);
      assert.equal(voiceBody.data.reply, "You have one class today: AIML Sem 3.");
      assert.equal(capturedPrompts.length, 1);
      assert.match(capturedPrompts[0] ?? "", /Voice mode is enabled/i);
      assert.match(capturedPrompts[0] ?? "", /conversational spoken style/i);
      assert.match(capturedPrompts[0] ?? "", /plain text only/i);

      const textRes = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "What classes do I have?" }),
      });
      assert.equal(textRes.status, 200);
      assert.equal(capturedPrompts.length, 2);
      assert.doesNotMatch(capturedPrompts[1] ?? "", /Voice mode is enabled/i);

      const falseVoiceRes = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "What classes do I have?", voiceMode: false }),
      });
      assert.equal(falseVoiceRes.status, 200);
      assert.equal(capturedPrompts.length, 3);
      assert.doesNotMatch(capturedPrompts[2] ?? "", /Voice mode is enabled/i);

      const badRes = await fetch(`${harness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "What classes do I have?", voiceMode: "true" }),
      });
      assert.equal(badRes.status, 400);
      assert.equal(capturedPrompts.length, 3);
    } finally {
      await harness.close();
    }
  });
});
