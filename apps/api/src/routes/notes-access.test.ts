import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPrincipal, type Role } from "@smartcampus/auth";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import { createSignedFileToken, verifySignedFileToken } from "../lib/signed-url.js";
import { createFilesRouter } from "./files.js";
import { createLibraryRouter } from "./library.js";

function fakeSessionMiddleware(role: Role) {
  const userId = `u-${role}`;
  return async (req: { auth?: unknown; principal?: unknown }, _res: unknown, next: () => void) => {
    req.auth = { userId, sessionId: "sess-1", authMethod: "bearer" };
    req.principal = createPrincipal({
      userId,
      role,
      branchIds: ["br-1"],
      collegeIds: ["col-1"],
      subjectIds: ["sub-1"],
      sectionIds: ["sec-1"],
      semesterIds: ["sem-1"],
    });
    next();
  };
}

function makeFakePrisma(role: "student" | "cr" | "teacher", captureWhere?: (w: unknown) => void) {
  const userRow = {
    id: `u-${role}`,
    email: `${role}@smartcampus.edu`,
    name: `Test ${role}`,
    role,
    status: "active",
    photoUrl: null,
    enrollment:
      role === "student" || role === "cr"
        ? [
            {
              sectionId: "sec-1",
              section: {
                semesterId: "sem-1",
                semester: { branchId: "br-1", branch: { collegeId: "col-1" } },
              },
            },
          ]
        : [],
    subjectEnrollments: role === "student" || role === "cr" ? [{ subjectId: "sub-1" }] : [],
    teacherAssignments:
      role === "teacher"
        ? [{ subjectId: "sub-1", sectionId: "sec-1", semesterId: "sem-1", branchId: "br-1" }]
        : [],
  };

  return {
    user: {
      findUnique: async () => userRow,
      findMany: async () => [],
    },
    branch: {
      findMany: async () => [{ id: "br-1" }],
      findFirst: async () => ({ id: "br-1" }),
    },
    semester: {
      findMany: async () => [{ id: "sem-1" }],
    },
    studentProfile: {
      findUnique: async () => null,
    },
    subject: {
      findMany: async () => [],
    },
    file: {
      findMany: async (args: { where?: unknown }) => {
        captureWhere?.(args?.where);
        return [];
      },
    },
    fileAiResult: { findMany: async () => [] },
    fileBookmark: { findMany: async () => [] },
  } as unknown as PrismaClient;
}

describe("Notes upload and class-scoped search restrictions", () => {
  it("rejects POST /files/upload for student with 403", async () => {
    for (const role of ["student"] as const) {
      const app = createApp({
        serviceName: "notes-test",
        version: "0.1.0",
        webOrigin: "http://localhost:3000",
        sessionMiddleware: fakeSessionMiddleware(role) as never,
        routers: [
          createFilesRouter({
            prisma: makeFakePrisma(role),
            storage: {} as never,
            ingestion: {} as never,
            maxUploadBytes: 1024 * 1024,
            webOrigin: "http://localhost:3000",
          }),
        ],
      });

      const server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve) => server.once("listening", () => resolve()));
      const { port } = server.address() as { port: number };

      try {
        const form = new FormData();
        form.append(
          "file",
          new Blob([Buffer.from("%PDF-1.7\nhello")], { type: "application/pdf" }),
          "note.pdf",
        );
        const res = await fetch(`http://127.0.0.1:${port}/files/upload`, {
          method: "POST",
          body: form,
        });
        assert.equal(res.status, 403, `Expected 403 for role ${role}`);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  });

  it("enforces student class scope in backend regardless of client branchId/semesterId params", async () => {
    let capturedWhere: unknown = null;
    const app = createApp({
      serviceName: "notes-scope-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
      sessionMiddleware: fakeSessionMiddleware("student") as never,
      routers: [
        createLibraryRouter({
          prisma: makeFakePrisma("student", (w) => {
            capturedWhere = w;
          }),
          webOrigin: "http://localhost:3000",
        }),
      ],
    });

    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const { port } = server.address() as { port: number };

    try {
      const otherBranch = "11111111-1111-4111-8111-111111111111";
      const otherSem = "22222222-2222-4222-8222-222222222222";
      const res = await fetch(
        `http://127.0.0.1:${port}/library/resources?q=trees&branchId=${otherBranch}&semesterId=${otherSem}`,
      );
      assert.equal(res.status, 200);
      const serialized = JSON.stringify(capturedWhere);
      assert.equal(serialized.includes(otherBranch), false);
      assert.equal(serialized.includes(otherSem), false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("blocks cross-class bookmark access with 404 (BOLA fail-closed)", async () => {
    const classA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const classB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const fileId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const fakePrisma = {
      ...makeFakePrisma("student"),
      classRoom: {
        findMany: async () => [
          {
            id: classA,
            name: "Class A",
            whoCanPostResources: "teachers_only",
            branchId: "br-1",
            teacherId: "t-1",
            crId: null,
            teachers: [],
            memberships: [{ studentId: "u-student" }],
          },
        ],
      },
      file: {
        findUnique: async () => ({
          id: fileId,
          classId: classB,
          branchId: "br-1",
          subjectId: "sub-1",
          uploadedById: "t-2",
          status: "accepted",
        }),
      },
    } as unknown as PrismaClient;

    const app = createApp({
      serviceName: "notes-bola-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
      sessionMiddleware: fakeSessionMiddleware("student") as never,
      routers: [createLibraryRouter({ prisma: fakePrisma, webOrigin: "http://localhost:3000" })],
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/library/resources/${fileId}/bookmark`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("verifies HMAC-SHA256 signed file URLs and rejects tampered or expired tokens", () => {
    const secret = "test-file-signing-secret-with-32-chars";
    const fileId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const userId = "u-student";
    const tok = createSignedFileToken({
      fileId,
      userId,
      expMs: Date.now() + 60_000,
      disposition: "inline",
      secret,
    });
    assert.equal(
      verifySignedFileToken({
        fileId,
        userId,
        exp: tok.exp,
        sig: tok.sig,
        disposition: "inline",
        secret,
      }),
      true,
    );
    assert.equal(
      verifySignedFileToken({
        fileId,
        userId: "other-user",
        exp: tok.exp,
        sig: tok.sig,
        disposition: "inline",
        secret,
      }),
      false,
    );
    assert.equal(
      verifySignedFileToken({
        fileId,
        userId,
        exp: String(Date.now() - 1000),
        sig: tok.sig,
        disposition: "inline",
        secret,
      }),
      false,
    );
  });
});
