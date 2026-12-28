import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuthPrincipal } from "@smartcampus/auth";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { createClassesRouter } from "./classes.js";
import { createEventsRouter } from "./events.js";
import { createLibraryRouter } from "./library.js";
import { createTimetableRouter } from "./timetable.js";

const CLASS_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_CLASS_ID = "22222222-2222-4222-8222-222222222222";
const BRANCH_ID = "33333333-3333-4333-8333-333333333333";
const COLLEGE_ID = "44444444-4444-4444-8444-444444444444";
const SECTION_ID = "55555555-5555-4555-8555-555555555555";
const SUBJECT_ID = "66666666-6666-4666-8666-666666666666";
const TEACHER_ID = "77777777-7777-4777-8777-777777777777";
const CR_ID = "88888888-8888-4888-8888-888888888888";
const STUDENT_ID = "99999999-9999-4999-8999-999999999999";

function mockUserRow(principal: AuthPrincipal) {
  return {
    id: principal.userId,
    name: "Test User",
    isActive: true,
    accountStatus: "active",
    role: { name: principal.role },
    enrollments: [],
    teacherApprovals:
      principal.role === "teacher" ? principal.branchIds.map((b) => ({ branchId: b })) : [],
    taughtClasses: [],
    coTaughtClasses: [],
    teaching: [],
  };
}

function buildApp(principal: AuthPrincipal, prisma: PrismaClient) {
  return createApp({
    serviceName: "api-class-scoping-test",
    version: "0.1.0",
    webOrigin: "http://localhost:3010",
    sessionMiddleware: (req, _res, next) => {
      const authReq = req as AuthenticatedRequest;
      authReq.auth = { userId: principal.userId, sessionId: "s1", authMethod: "bearer" };
      authReq.principal = principal;
      next();
    },
    routers: [
      createClassesRouter({ prisma, webOrigin: "http://localhost:3010" }),
      createEventsRouter({ prisma, webOrigin: "http://localhost:3010" }),
      createLibraryRouter({ prisma, webOrigin: "http://localhost:3010" }),
      createTimetableRouter({ prisma, webOrigin: "http://localhost:3010" }),
    ],
  });
}

describe("Backend class scoping, CR controls, join logs, notes privacy, teacher timetable & class chat", () => {
  it("blocks student CR requests, restricts CR assignment to the class teacher for in-class students only", async () => {
    const studentPrincipal: AuthPrincipal = {
      userId: STUDENT_ID,
      role: "student",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [],
    };
    const otherTeacherPrincipal: AuthPrincipal = {
      userId: "other-teacher",
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const prisma = {
      user: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          mockUserRow(where.id === "other-teacher" ? otherTeacherPrincipal : studentPrincipal),
      },
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "CSE-A",
          teacherId: TEACHER_ID,
          teachers: [{ teacherId: TEACHER_ID }],
          crId: null,
        }),
      },
      role: { findUniqueOrThrow: async () => ({ id: "r1" }) },
    } as unknown as PrismaClient;

    const sApp = buildApp(studentPrincipal, prisma);
    const sServer = sApp.listen(0);
    const sPort = (sServer.address() as { port: number }).port;
    try {
      const reqCrRes = await fetch(`http://127.0.0.1:${sPort}/classes/${CLASS_ID}/request-cr`, {
        method: "POST",
      });
      assert.equal(reqCrRes.status, 403);
    } finally {
      sServer.close();
    }

    const otherApp = buildApp(otherTeacherPrincipal, prisma);
    const otherServer = otherApp.listen(0);
    const otherPort = (otherServer.address() as { port: number }).port;
    try {
      const assignRes = await fetch(`http://127.0.0.1:${otherPort}/classes/${CLASS_ID}/assign-cr`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ crId: STUDENT_ID }),
      });
      assert.equal(assignRes.status, 403);
    } finally {
      otherServer.close();
    }
  });

  it("rejects appointing an outside student as CR and enforces teacher-only class creation + chat permissions", async () => {
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [SUBJECT_ID],
    };
    const studentPrincipal: AuthPrincipal = {
      userId: STUDENT_ID,
      role: "student",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [],
    };
    const prisma = {
      user: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          mockUserRow(where.id === TEACHER_ID ? teacherPrincipal : studentPrincipal),
      },
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "CSE-A",
          teacherId: TEACHER_ID,
          teachers: [{ teacherId: TEACHER_ID }],
          crId: CR_ID,
          whoCanSendMessages: "teachers_only",
          whoCanEditInfo: "teachers_only",
          whoCanPostResources: "everyone",
          memberships: [{ id: "mem-stu" }],
        }),
      },
      classMembership: {
        findFirst: async () => null, // not a member of this class
      },
      role: { findUniqueOrThrow: async () => ({ id: "r1" }) },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    } as unknown as PrismaClient;

    const tApp = buildApp(teacherPrincipal, prisma);
    const tServer = tApp.listen(0);
    const tPort = (tServer.address() as { port: number }).port;
    try {
      const outsideAssign = await fetch(`http://127.0.0.1:${tPort}/classes/${CLASS_ID}/assign-cr`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ crId: STUDENT_ID }),
      });
      assert.equal(outsideAssign.status, 403);
    } finally {
      tServer.close();
    }

    const sApp = buildApp(studentPrincipal, prisma);
    const sServer = sApp.listen(0);
    const sPort = (sServer.address() as { port: number }).port;
    try {
      const createClass = await fetch(`http://127.0.0.1:${sPort}/classes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Unauthorized Class", collegeId: COLLEGE_ID }),
      });
      assert.equal(createClass.status, 403);

      const chatPost = await fetch(`http://127.0.0.1:${sPort}/classes/${CLASS_ID}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Hello class" }),
      });
      assert.equal(chatPost.status, 403);
    } finally {
      sServer.close();
    }
  });

  it("removes only class membership on DELETE member and keeps user account active", async () => {
    let deletedMembershipId: string | null = null;
    let updatedUserAccount = false;

    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [SUBJECT_ID],
    };

    const prisma = {
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "CSE-A",
          teacherId: TEACHER_ID,
          teachers: [{ teacherId: TEACHER_ID }],
          crId: CR_ID,
        }),
        update: async () => ({}),
        count: async () => 0,
      },
      classMembership: {
        findFirst: async () => ({
          id: "mem-1",
          classId: CLASS_ID,
          studentId: CR_ID,
          student: { id: CR_ID, role: { name: "cr" } },
        }),
        delete: async ({ where }: { where: { id: string } }) => {
          deletedMembershipId = where.id;
          return {};
        },
      },
      role: { findUnique: async () => ({ id: "role-student" }) },
      user: {
        findUnique: async () => mockUserRow(teacherPrincipal),
        update: async () => {
          updatedUserAccount = true;
          return {};
        },
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    } as unknown as PrismaClient;

    const app = buildApp(teacherPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/classes/${CLASS_ID}/members/${CR_ID}`, {
        method: "DELETE",
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        ok: boolean;
        data: { removedUserId: string; accountActive: boolean };
      };
      assert.equal(body.data.removedUserId, CR_ID);
      assert.equal(body.data.accountActive, true);
      assert.equal(deletedMembershipId, "mem-1");
      assert.equal(updatedUserAccount, true); // role demoted to student, account not deleted/deactivated
    } finally {
      server.close();
    }
  });

  it("records CR referral join logs and formats summary for teachers", async () => {
    const joinLogs: Array<Record<string, unknown>> = [];
    const studentPrincipal: AuthPrincipal = {
      userId: STUDENT_ID,
      role: "student",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [],
    };
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [SUBJECT_ID],
    };
    const prisma = {
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "CSE-A",
          collegeId: COLLEGE_ID,
          branchId: BRANCH_ID,
          teacherId: TEACHER_ID,
          teachers: [{ teacherId: TEACHER_ID }],
          crId: CR_ID,
          inviteCode: "JOIN1234",
          teacherInviteCode: "TCH-JOIN1234",
          college: { id: COLLEGE_ID, name: "Engineering College" },
          branch: { id: BRANCH_ID, name: "CSE" },
          teacher: { id: TEACHER_ID, name: "Prof. Rao" },
          cr: { id: CR_ID, name: "Puneeth" },
          _count: { memberships: 1 },
        }),
      },
      user: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          mockUserRow(where.id === TEACHER_ID ? teacherPrincipal : studentPrincipal),
        findUniqueOrThrow: async () => ({ id: STUDENT_ID, name: "Rahul" }),
      },
      classMembership: {
        upsert: async () => ({ id: "mem-2", status: "active" }),
      },
      classJoinLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          const row = { id: "log-1", joinedAt: new Date("2026-12-08T10:00:00Z"), ...data };
          joinLogs.push(row);
          return row;
        },
        findMany: async () => joinLogs,
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    } as unknown as PrismaClient;

    const sApp = buildApp(studentPrincipal, prisma);
    const sServer = sApp.listen(0);
    const sPort = (sServer.address() as { port: number }).port;
    try {
      const joinRes = await fetch(`http://127.0.0.1:${sPort}/classes/join/JOIN1234?ref=${CR_ID}`, {
        method: "POST",
      });
      assert.equal(joinRes.status, 201);
    } finally {
      sServer.close();
    }

    const tApp = buildApp(teacherPrincipal, prisma);
    const tServer = tApp.listen(0);
    const tPort = (tServer.address() as { port: number }).port;
    try {
      const logsRes = await fetch(`http://127.0.0.1:${tPort}/classes/${CLASS_ID}/join-logs`);
      assert.equal(logsRes.status, 200);
      const body = (await logsRes.json()) as {
        ok: boolean;
        data: { joinLogs: Array<{ summary: string }> };
      };
      assert.equal(body.data.joinLogs[0]?.summary, "Rahul has joined using CR Puneeth Link");
    } finally {
      tServer.close();
    }
  });

  it("redacts note uploader identity for unrelated/student viewers and enforces strict CR event classId", async () => {
    const prisma = {
      classRoom: {
        findMany: async () => [{ id: CLASS_ID }],
        findUnique: async () => ({
          id: OTHER_CLASS_ID,
          collegeId: COLLEGE_ID,
          branchId: BRANCH_ID,
        }),
      },
      branch: {
        findUnique: async () => ({ id: BRANCH_ID, collegeId: COLLEGE_ID }),
        findMany: async () => [{ id: BRANCH_ID }],
      },
      semester: {
        findMany: async () => [],
      },
      file: {
        findMany: async () => [
          {
            id: "f1",
            originalName: "os.pdf",
            generatedName: "OS Notes",
            mimeType: "application/pdf",
            sizeBytes: 100,
            sha256: "abc",
            status: "accepted",
            rejectionReason: null,
            branchId: BRANCH_ID,
            semesterId: null,
            subjectId: SUBJECT_ID,
            classId: CLASS_ID,
            moduleName: "M1",
            category: "notes",
            version: 1,
            parentFileId: null,
            uploadedById: TEACHER_ID,
            createdAt: new Date(),
          },
        ],
      },
      user: {
        findMany: async () => [{ id: TEACHER_ID, name: "Secret Teacher" }],
      },
      fileAiResult: { findMany: async () => [] },
      subject: {
        findMany: async () => [
          { id: SUBJECT_ID, name: "OS", code: "CS301", colorSlot: { hexColor: "#0d9488" } },
        ],
      },
      fileBookmark: { findMany: async () => [] },
    } as unknown as PrismaClient;

    const studentPrincipal: AuthPrincipal = {
      userId: STUDENT_ID,
      role: "student",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [SUBJECT_ID],
    };
    const crPrincipal: AuthPrincipal = {
      userId: CR_ID,
      role: "cr",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [SUBJECT_ID],
    };

    const sApp = buildApp(studentPrincipal, prisma);
    const sServer = sApp.listen(0);
    const sPort = (sServer.address() as { port: number }).port;
    try {
      const libRes = await fetch(`http://127.0.0.1:${sPort}/library/resources`);
      assert.equal(libRes.status, 200);
      const libBody = (await libRes.json()) as {
        data: { resources: Array<{ uploadedByName: string | null }> };
      };
      assert.equal(libBody.data.resources[0]?.uploadedByName, null);
    } finally {
      sServer.close();
    }

    const cApp = buildApp(crPrincipal, prisma);
    const cServer = cApp.listen(0);
    const cPort = (cServer.address() as { port: number }).port;
    try {
      const evRes = await fetch(`http://127.0.0.1:${cPort}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Other class assignment",
          type: "assignment",
          branchId: BRANCH_ID,
          classId: OTHER_CLASS_ID,
          startsAt: "2026-12-12T09:00:00.000Z",
        }),
      });
      assert.equal(evRes.status, 403);
    } finally {
      cServer.close();
    }
  });

  it("allows enrolled students to edit class info when whoCanEditInfo is everyone while blocking permission edits", async () => {
    const studentPrincipal: AuthPrincipal = {
      userId: STUDENT_ID,
      role: "student",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [SECTION_ID],
      subjectIds: [],
    };
    let updatedName: string | undefined;

    const prisma = {
      user: {
        findUnique: async () => mockUserRow(studentPrincipal),
      },
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "AIML-A",
          collegeId: COLLEGE_ID,
          branchId: BRANCH_ID,
          teacherId: TEACHER_ID,
          teachers: [{ teacherId: TEACHER_ID }],
          crId: CR_ID,
          whoCanEditInfo: "everyone",
        }),
        update: async ({ data }: { data: { name?: string } }) => {
          updatedName = data.name;
          return { id: CLASS_ID, name: data.name ?? "AIML-A" };
        },
      },
      classMembership: {
        findUnique: async () => ({ status: "active" }),
      },
    } as unknown as PrismaClient;

    const app = buildApp(studentPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const okRes = await fetch(`http://127.0.0.1:${port}/classes/${CLASS_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "AIML-A Updated" }),
      });
      assert.equal(okRes.status, 200);
      assert.equal(updatedName, "AIML-A Updated");

      const blockedRes = await fetch(`http://127.0.0.1:${port}/classes/${CLASS_ID}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ whoCanEditInfo: "teachers_only" }),
      });
      assert.equal(blockedRes.status, 403);
    } finally {
      server.close();
    }
  });

  it("allows teachers to create class-targeted events even without matching branchIds", async () => {
    const otherBranchId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    let createdEventData: Record<string, unknown> | null = null;
    const notifiedUsers: string[] = [];

    const prisma = {
      user: {
        findUnique: async () => ({
          ...mockUserRow(teacherPrincipal),
          taughtClasses: [{ id: CLASS_ID }],
        }),
      },
      classRoom: {
        findMany: async () => [{ id: CLASS_ID }],
        findUnique: async () => ({
          id: CLASS_ID,
          collegeId: COLLEGE_ID,
          branchId: otherBranchId,
          crId: CR_ID,
        }),
      },
      branch: {
        findUnique: async () => ({ id: otherBranchId, collegeId: COLLEGE_ID }),
      },
      event: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          createdEventData = data;
          return {
            id: "ev-class-1",
            title: data["title"],
            description: null,
            type: data["type"],
            status: data["status"],
            branchId: data["branchId"],
            semesterId: null,
            subjectId: null,
            sectionId: null,
            classId: data["classId"],
            location: null,
            organizer: null,
            isPostponed: false,
            startsAt: data["startsAt"],
            endsAt: null,
            expiresAt: data["expiresAt"],
            createdById: TEACHER_ID,
            approvedById: TEACHER_ID,
            approvedAt: new Date("2026-12-16T10:00:00Z"),
            subject: null,
          };
        },
      },
      auditLog: { create: async () => ({}) },
      classMembership: {
        findMany: async () => [{ studentId: STUDENT_ID }],
      },
      notificationPreference: { findMany: async () => [] },
      notification: {
        create: async ({ data }: { data: { userId: string } }) => {
          notifiedUsers.push(data.userId);
          return { id: "n-1" };
        },
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    } as unknown as PrismaClient;

    const app = buildApp(teacherPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/events`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "Class Workshop",
          type: "academic",
          classId: CLASS_ID,
          startsAt: "2026-12-20T09:00:00.000Z",
        }),
      });
      assert.equal(res.status, 201);
      assert.equal(createdEventData?.["branchId"], otherBranchId);
      assert.equal(createdEventData?.["classId"], CLASS_ID);
      assert.equal(createdEventData?.["status"], "published");
      assert.deepEqual(notifiedUsers.sort(), [CR_ID, STUDENT_ID].sort());
    } finally {
      server.close();
    }
  });

  it("restricts teacher auto-arrange classes to only classes the user created or joined", async () => {
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };

    const dbClasses = [
      {
        id: CLASS_ID,
        name: "Joined AIML A",
        branchId: BRANCH_ID,
        semesterId: null,
        teacherId: TEACHER_ID,
        crId: null,
        teachers: [{ teacherId: TEACHER_ID }],
        memberships: [],
        branch: { code: "AIML" },
        timetableJson: [
          {
            day: "Monday",
            timeSlot: "09:00-10:00",
            subject: "Neural Networks",
            teacherName: "Prof. Rao",
          },
        ],
      },
      {
        id: OTHER_CLASS_ID,
        name: "Unjoined CSE B",
        branchId: BRANCH_ID,
        semesterId: null,
        teacherId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        crId: null,
        teachers: [{ teacherId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }],
        memberships: [],
        branch: { code: "CSE" },
        timetableJson: [
          {
            day: "Tuesday",
            timeSlot: "10:00-11:00",
            subject: "Operating Systems",
            teacherName: "Prof. Rao",
          },
        ],
      },
    ];

    let capturedWhere: Record<string, unknown> | undefined;
    const prisma = {
      user: {
        findUnique: async () => ({
          ...mockUserRow(teacherPrincipal),
          id: TEACHER_ID,
          name: "Prof. Rao",
          teachingSubjects: ["Neural Networks"],
          teachingClassIds: [],
          teachingClassesCustom: false,
        }),
      },
      teacherAssignment: { findMany: async () => [] },
      semester: { findMany: async () => [] },
      classRoom: {
        findMany: async (args: { where?: Record<string, unknown> }) => {
          capturedWhere = args.where;
          // Simulate Prisma evaluating the caller's membership/ownership filter
          const or = args.where?.["OR"] as Array<Record<string, unknown>> | undefined;
          if (!Array.isArray(or)) return dbClasses;
          return dbClasses.filter(
            (c) =>
              c.teacherId === TEACHER_ID ||
              c.crId === TEACHER_ID ||
              c.teachers.some((t) => t.teacherId === TEACHER_ID) ||
              c.memberships.some((m: { studentId?: string }) => m.studentId === TEACHER_ID),
          );
        },
      },
    } as unknown as PrismaClient;

    const app = buildApp(teacherPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/timetable/teacher/auto-arrange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ previewOnly: true }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data: {
          arranged: boolean;
          matchedClasses: string[];
          entries: Array<{ classLabel: string; subject: string }>;
        };
      };
      assert.equal(res.status, 200);
      assert.equal(json.ok, true);
      assert.ok(Array.isArray(capturedWhere?.["OR"]));
      assert.deepEqual(json.data.matchedClasses, ["Joined AIML A"]);
      assert.equal(json.data.entries.length, 1);
      assert.equal(json.data.entries[0]?.classLabel, "Joined AIML A");
    } finally {
      server.close();
    }
  });

  it("returns needsConfiguration when teacher has not configured teachingSubjects", async () => {
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const prisma = {
      user: {
        findUnique: async () => ({
          ...mockUserRow(teacherPrincipal),
          id: TEACHER_ID,
          name: "Prof. Rao",
          teachingSubjects: [],
          teachingClassIds: [],
          teachingClassesCustom: false,
        }),
      },
      teacherAssignment: { findMany: async () => [] },
      semester: { findMany: async () => [] },
      classRoom: { findMany: async () => [] },
    } as unknown as PrismaClient;

    const app = buildApp(teacherPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/timetable/teacher/auto-arrange`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ previewOnly: true }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        data: { arranged: boolean; needsConfiguration?: boolean };
      };
      assert.equal(res.status, 200);
      assert.equal(json.ok, true);
      assert.equal(json.data.arranged, false);
      assert.equal(json.data.needsConfiguration, true);
    } finally {
      server.close();
    }
  });

  it("transfers ownership to the first-joined sub-admin by default on owner leave and honors explicit choice", async () => {
    const SUB_1_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const SUB_2_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const teacherPrincipal: AuthPrincipal = {
      userId: TEACHER_ID,
      role: "teacher",
      collegeIds: [COLLEGE_ID],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };

    let updatedTeacherId: string | null = null;
    let promotedOwnerId: string | null = null;
    let deletedTeacherEntryId: string | null = null;

    const prisma = {
      user: {
        findUnique: async () => mockUserRow(teacherPrincipal),
        findUniqueOrThrow: async () => ({
          createdAt: new Date("2026-01-01T00:00:00Z"),
          role: { name: "teacher" },
        }),
      },
      classRoom: {
        findUnique: async () => ({
          id: CLASS_ID,
          name: "CSE-A",
          teacherId: TEACHER_ID,
          crId: null,
          teachers: [
            { id: "ct-owner", teacherId: TEACHER_ID, joinedAt: new Date("2026-01-01T00:00:00Z") },
            { id: "ct-sub1", teacherId: SUB_1_ID, joinedAt: new Date("2026-01-02T00:00:00Z") },
            { id: "ct-sub2", teacherId: SUB_2_ID, joinedAt: new Date("2026-01-03T00:00:00Z") },
          ],
        }),
        update: async ({ data }: { data: { teacherId?: string } }) => {
          if (data.teacherId) updatedTeacherId = data.teacherId;
          return {};
        },
      },
      classMembership: {
        findUnique: async () => null,
      },
      classTeacher: {
        upsert: async ({
          where,
          update,
        }: {
          where: { classId_teacherId: { teacherId: string } };
          update: { role?: string };
        }) => {
          if (update.role === "owner") promotedOwnerId = where.classId_teacherId.teacherId;
          return {};
        },
        delete: async ({ where }: { where: { id: string } }) => {
          deletedTeacherEntryId = where.id;
          return {};
        },
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    } as unknown as PrismaClient;

    const app = buildApp(teacherPrincipal, prisma);
    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/classes/${CLASS_ID}/leave`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 200);
      assert.equal(updatedTeacherId, SUB_1_ID);
      assert.equal(promotedOwnerId, SUB_1_ID);
      assert.equal(deletedTeacherEntryId, "ct-owner");

      updatedTeacherId = null;
      promotedOwnerId = null;
      deletedTeacherEntryId = null;

      const explicitRes = await fetch(`http://127.0.0.1:${port}/classes/${CLASS_ID}/leave`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transferToUserId: SUB_2_ID }),
      });
      assert.equal(explicitRes.status, 200);
      assert.equal(updatedTeacherId, SUB_2_ID);
      assert.equal(promotedOwnerId, SUB_2_ID);
      assert.equal(deletedTeacherEntryId, "ct-owner");
    } finally {
      server.close();
    }
  });
});
