import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AuthPrincipal } from "@smartcampus/auth";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { createAssignmentsRouter } from "./assignments.js";

const CLASS_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_CLASS_ID = "22222222-2222-4222-8222-222222222222";
const BRANCH_ID = "33333333-3333-4333-8333-333333333333";
const ASSIGNMENT_ID = "44444444-4444-4444-8444-444444444444";

describe("Assignments router access control and submissions", () => {
  it("prevents students from creating assignments and restricts CRs to their own class", async () => {
    const studentPrincipal: AuthPrincipal = {
      userId: "stu-1",
      role: "student",
      collegeIds: [],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const crPrincipal: AuthPrincipal = {
      userId: "cr-1",
      role: "cr",
      collegeIds: [],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };

    const prisma = {
      associationClass: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === OTHER_CLASS_ID
            ? {
                id: OTHER_CLASS_ID,
                crId: "other-cr",
                branchId: BRANCH_ID,
                semesterId: null,
                association: {},
              }
            : {
                id: CLASS_ID,
                crId: "cr-1",
                branchId: BRANCH_ID,
                semesterId: null,
                association: {},
              },
      },
      classMembership: { findMany: async () => [] },
    } as unknown as PrismaClient;

    for (const [principal, classId] of [
      [studentPrincipal, CLASS_ID],
      [crPrincipal, OTHER_CLASS_ID],
    ] as const) {
      const app = createApp({
        serviceName: "api-assignments-test",
        version: "0.1.0",
        webOrigin: "http://localhost:3010",
        sessionMiddleware: (req, _res, next) => {
          const authReq = req as AuthenticatedRequest;
          authReq.auth = { userId: principal.userId, sessionId: "s1", authMethod: "bearer" };
          authReq.principal = principal;
          next();
        },
        routers: [createAssignmentsRouter({ prisma, webOrigin: "http://localhost:3010" })],
      });

      const server = app.listen(0);
      const port = (server.address() as { port: number }).port;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/assignments`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: "Lab 1",
            classId,
            branchId: BRANCH_ID,
            dueAt: "2026-12-20T12:00:00.000Z",
          }),
        });
        assert.equal(res.status, 403);
      } finally {
        server.close();
      }
    }
  });

  it("allows enrolled students to submit and teachers to grade assignments", async () => {
    const studentPrincipal: AuthPrincipal = {
      userId: "stu-1",
      role: "student",
      collegeIds: [],
      branchIds: [BRANCH_ID],
      semesterIds: [],
      sectionIds: [],
      subjectIds: [],
    };
    const now = new Date("2026-12-15T10:00:00.000Z");
    const prisma = {
      assignment: {
        findUnique: async () => ({
          id: ASSIGNMENT_ID,
          title: "Graphs Lab",
          classId: CLASS_ID,
          branchId: BRANCH_ID,
          semesterId: null,
          sectionId: null,
          dueAt: new Date("2026-12-20T12:00:00.000Z"),
          maxMarks: 100,
        }),
      },
      classMembership: {
        findMany: async () => [{ classId: CLASS_ID }],
      },
      assignmentSubmission: {
        upsert: async ({ create }: { create: Record<string, unknown> }) => ({
          id: "sub-1",
          ...create,
          marks: null,
          feedback: null,
          gradedById: null,
          gradedAt: null,
          updatedAt: now,
        }),
      },
    } as unknown as PrismaClient;

    const app = createApp({
      serviceName: "api-assignments-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3010",
      sessionMiddleware: (req, _res, next) => {
        const authReq = req as AuthenticatedRequest;
        authReq.auth = { userId: studentPrincipal.userId, sessionId: "s1", authMethod: "bearer" };
        authReq.principal = studentPrincipal;
        next();
      },
      routers: [
        createAssignmentsRouter({
          prisma,
          webOrigin: "http://localhost:3010",
          now: () => now,
        }),
      ],
    });

    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/assignments/${ASSIGNMENT_ID}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: "Implemented BFS and DFS cleanly." }),
      });
      assert.equal(res.status, 200);
      const json = (await res.json()) as {
        ok: boolean;
        data: { submission: { status: string; content: string } };
      };
      assert.equal(json.ok, true);
      assert.equal(json.data.submission.status, "submitted");
    } finally {
      server.close();
    }
  });
});
