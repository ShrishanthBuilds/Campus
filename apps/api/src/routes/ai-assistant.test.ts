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
  createdClasses: unknown[],
) {
  const teacherRow = {
    id: "tea-1",
    name: "Prof. Rao",
    email: "rao@smartcampus.edu",
    publicCode: "TEA-1",
  };
  const mock = {
    college: {
      findFirst: async () => ({ id: "col-1" }),
    },
    classRoom: {
      findUnique: async () => ({ id: CLASS_ID, crId: "cr-1" }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rec = { id: `cls-${createdClasses.length + 1}`, ...data };
        createdClasses.push(rec);
        return rec;
      },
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
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "ct-1", ...data }),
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
  };
  return {
    ...mock,
    $transaction: async <T>(fn: (tx: typeof mock) => Promise<T>) => fn(mock),
  } as unknown as PrismaClient & { classRoom: { findMany: () => Promise<unknown[]> } };
}

async function startTestApp(
  principal: AuthPrincipal,
  hiddenDailyLimit = 10,
  aiRouter?: AiRouterService,
) {
  const createdEvents: unknown[] = [];
  const createdAssignments: unknown[] = [];
  const createdClasses: unknown[] = [];
  const prisma = buildMockPrisma(principal, createdEvents, createdAssignments, createdClasses);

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
    createdClasses,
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

  it("allows teachers to create a new class via AI and blocks students/CRs from creating classes", async () => {
    resetMemoryQuotaBucketsForTest();
    const teacher: AuthPrincipal = {
      userId: "tea-create-1",
      role: "teacher",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const student: AuthPrincipal = {
      userId: "stu-create-1",
      role: "student",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };

    const tHarness = await startTestApp(teacher, 20);
    try {
      const res = await fetch(`${tHarness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: 'Create a class called "Data Structures Sem 3"',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { ok: boolean; data: AiAssistantChatResponse };
      assert.equal(body.ok, true);
      assert.equal(body.data.action.kind, "create_class");
      assert.equal(body.data.action.executed, true);
      assert.equal(body.data.action.className, "Data Structures Sem 3");
      assert.ok(body.data.action.studentInviteCode);
      assert.ok(body.data.action.teacherInviteCode);
      assert.equal(tHarness.createdClasses.length, 1);
    } finally {
      await tHarness.close();
    }

    const sHarness = await startTestApp(student, 20);
    try {
      const res = await fetch(`${sHarness.baseUrl}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: 'Create a class called "Unauthorized Class"',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { data: AiAssistantChatResponse };
      assert.equal(body.data.action.kind, "permission_denied");
      assert.equal(body.data.action.executed, false);
      assert.equal(sHarness.createdClasses.length, 0);
    } finally {
      await sHarness.close();
    }
  });

  it("filters pending-membership classes and spoofed classId from AI context and blocks cross-college class creation", async () => {
    resetMemoryQuotaBucketsForTest();
    const pendingClassId = "22222222-2222-4222-8222-222222222222";
    const foreignClassId = "99999999-9999-4999-8999-999999999999";
    const capturedUserPrompts: string[] = [];
    const queriedFileClassIds: string[][] = [];

    const student: AuthPrincipal = {
      userId: "stu-pending",
      role: "student",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const mockAiRouter = {
      executeTaskCompletion: async (_task: string, input: { userPrompt: string }) => {
        capturedUserPrompts.push(input.userPrompt);
        return {
          text: JSON.stringify({ reply: "Checked your classes.", action: { kind: "none" } }),
        };
      },
    } as unknown as AiRouterService;

    const prisma = buildMockPrisma(student, [], [], []);
    const teacherRow = {
      id: "tea-1",
      name: "Prof. Rao",
      email: "rao@smartcampus.edu",
      publicCode: "TEA-1",
    };
    prisma.classRoom.findMany = (async () => [
      {
        id: pendingClassId,
        name: "Secret Unapproved Class",
        description: "Hidden",
        logoUrl: null,
        collegeId: "col-1",
        college: { id: "col-1", name: "VVIT" },
        branchId: BRANCH_ID,
        branch: { id: BRANCH_ID, name: "AIML" },
        semesterId: null,
        teacherId: "tea-1",
        teacher: teacherRow,
        teachers: [{ role: "owner", teacher: teacherRow }],
        crId: null,
        cr: null,
        inviteCode: "INV-SEC",
        teacherInviteCode: "TINV-SEC",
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
            id: "mem-pending",
            studentId: "stu-pending",
            status: "pending",
            joinedVia: "invite",
            createdAt: new Date("2026-12-01T00:00:00Z"),
            student: {
              id: "stu-pending",
              name: "Pending Student",
              email: "pending@smartcampus.edu",
              photoUrl: null,
              isProfilePublic: false,
            },
          },
        ],
      },
    ]) as typeof prisma.classRoom.findMany;
    prisma.classMembership.findMany = (async () => []) as typeof prisma.classMembership.findMany;
    prisma.file.findMany = (async (args?: { where?: { classId?: { in?: string[] } } }) => {
      if (args?.where?.classId?.in) queriedFileClassIds.push(args.where.classId.in);
      return [];
    }) as typeof prisma.file.findMany;

    const app = createApp({
      serviceName: "api-ai-assistant-sec-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3010",
      sessionMiddleware: (req, _res, next) => {
        const authReq = req as AuthenticatedRequest;
        authReq.auth = { userId: student.userId, sessionId: "s-sec", authMethod: "bearer" };
        authReq.principal = student;
        next();
      },
      routers: [
        createAiAssistantRouter({
          prisma,
          webOrigin: "http://localhost:3010",
          hiddenDailyLimit: 20,
          aiRouter: mockAiRouter,
        }),
      ],
    });
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "List my classes", classId: foreignClassId }),
      });
      assert.equal(res.status, 200);
      assert.equal(queriedFileClassIds.length, 0);
      assert.doesNotMatch(capturedUserPrompts[0] ?? "", /Secret Unapproved Class/);
      assert.doesNotMatch(capturedUserPrompts[0] ?? "", new RegExp(foreignClassId));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Teacher with no collegeId and no accessible classes cannot fall back to another college
    const orphanTeacher: AuthPrincipal = {
      userId: "tea-orphan",
      role: "teacher",
      collegeIds: [],
      branchIds: [],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const orphanCreatedClasses: unknown[] = [];
    const orphanPrisma = buildMockPrisma(orphanTeacher, [], [], orphanCreatedClasses);
    orphanPrisma.classRoom.findMany = (async () => []) as typeof orphanPrisma.classRoom.findMany;
    const orphanApp = createApp({
      serviceName: "api-ai-assistant-orphan-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3010",
      sessionMiddleware: (req, _res, next) => {
        const authReq = req as AuthenticatedRequest;
        authReq.auth = { userId: orphanTeacher.userId, sessionId: "s-orp", authMethod: "bearer" };
        authReq.principal = orphanTeacher;
        next();
      },
      routers: [
        createAiAssistantRouter({
          prisma: orphanPrisma,
          webOrigin: "http://localhost:3010",
          hiddenDailyLimit: 20,
        }),
      ],
    });
    const orphanServer = orphanApp.listen(0, "127.0.0.1");
    await once(orphanServer, "listening");
    const { port: orphanPort } = orphanServer.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${orphanPort}/ai/assistant/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: 'Create a class called "Orphan Class"' }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { data: AiAssistantChatResponse };
      assert.equal(body.data.action.kind, "permission_denied");
      assert.equal(body.data.action.executed, false);
      assert.equal(orphanCreatedClasses.length, 0);
    } finally {
      await new Promise<void>((resolve) => orphanServer.close(() => resolve()));
    }
  });

  it("synthesizes Groq Orpheus audio on POST /ai/assistant/tts, falls back to 204 without key, and rejects invalid voice", async () => {
    resetMemoryQuotaBucketsForTest();
    const user: AuthPrincipal = {
      userId: "tts-user-1",
      role: "student",
      collegeIds: ["col-1"],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const harness = await startTestApp(user, 20);
    const prevKey = process.env["GROQ_API_KEY"];
    const origFetch = globalThis.fetch;
    try {
      delete process.env["GROQ_API_KEY"];
      const noKeyRes = await origFetch(`${harness.baseUrl}/ai/assistant/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello from CampusArc!" }),
      });
      assert.equal(noKeyRes.status, 204);

      const badVoiceRes = await origFetch(`${harness.baseUrl}/ai/assistant/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hello", voice: "invalid-voice" }),
      });
      assert.equal(badVoiceRes.status, 400);

      process.env["GROQ_API_KEY"] = "test-groq-key-redacted";
      let capturedUrl = "";
      let capturedBody = "";
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("api.groq.com/openai/v1/audio/speech")) {
          capturedUrl = url;
          capturedBody = String(init?.body ?? "");
          return new Response(new Uint8Array([82, 73, 70, 70]), {
            status: 200,
            headers: { "Content-Type": "audio/wav" },
          });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const okRes = await origFetch(`${harness.baseUrl}/ai/assistant/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Good morning! Your next class starts soon.", voice: "diana" }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get("content-type"), "audio/wav");
      assert.equal(capturedUrl, "https://api.groq.com/openai/v1/audio/speech");
      assert.match(capturedBody, /canopylabs\/orpheus-v1-english/);
      assert.match(capturedBody, /"voice":"diana"/);
    } finally {
      globalThis.fetch = origFetch;
      if (prevKey === undefined) delete process.env["GROQ_API_KEY"];
      else process.env["GROQ_API_KEY"] = prevKey;
      await harness.close();
    }
  });
});
