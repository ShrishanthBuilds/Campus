import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
  createDatabaseClient,
  createSessionRecord,
  type PrismaClient,
} from "@smartcampus/database";
import { createTestFixture, type TestFixture } from "@smartcampus/database/testing";
import { createApp } from "../app.js";
import { createSessionMiddleware } from "../auth/session-middleware.js";
import { createAdminRouter } from "./admin.js";
import { createApprovalsRouter } from "./approvals.js";
import { createOnboardingRouter } from "./onboarding.js";

const testDatabaseUrl = process.env["TEST_DATABASE_URL"];
const describeWithDatabase = testDatabaseUrl === undefined ? describe.skip : describe;

describeWithDatabase("Phase 2.4 onboarding, approvals & admin (database)", () => {
  let prisma: PrismaClient;
  let fixture: TestFixture;
  let baseUrl: string;
  let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
  const currentNow = new Date();
  let universityId: string;

  async function bearerFor(userId: string): Promise<string> {
    const { token } = await createSessionRecord(prisma, {
      userId,
      surface: "mobile",
      expiresAt: new Date(currentNow.getTime() + 3_600_000),
    });
    return token;
  }

  before(async () => {
    prisma = createDatabaseClient({ connectionString: testDatabaseUrl as string });
    fixture = await createTestFixture(prisma);

    const college = await prisma.college.findUniqueOrThrow({ where: { id: fixture.collegeId } });
    universityId = college.universityId;

    const app = createApp({
      serviceName: "api-p24-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
      sessionMiddleware: createSessionMiddleware({
        prisma,
        sessionCookieName: "smartcampus_session",
        now: () => currentNow,
      }),
      routers: [
        createOnboardingRouter({ prisma, webOrigin: "http://localhost:3000" }),
        createApprovalsRouter({ prisma, webOrigin: "http://localhost:3000" }),
        createAdminRouter({ prisma, webOrigin: "http://localhost:3000" }),
      ],
    });

    server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    server?.close();
    await prisma?.$disconnect();
  });

  it("handles student registration, pending status, cross-branch denial, and teacher verification", async () => {
    const studentRole = await prisma.role.findUniqueOrThrow({ where: { name: "student" } });
    const newStudent = await prisma.user.create({
      data: {
        email: `fresh-student-${fixture.suffix}@test.local`,
        name: "Fresh Student",
        roleId: studentRole.id,
        emailVerified: true,
      },
    });
    const studentToken = await bearerFor(newStudent.id);

    const catRes = await fetch(`${baseUrl}/onboarding/catalog`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(catRes.status, 200);
    const catBody = (await catRes.json()) as {
      ok: true;
      data: { colleges: Array<{ id: string; universityId: string }> };
    };
    assert.ok(catBody.data.colleges.some((c) => c.id === fixture.collegeId));

    const regRes = await fetch(`${baseUrl}/students/register`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${studentToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        universityId,
        collegeId: fixture.collegeId,
        branchId: fixture.branchAlphaId,
        semesterId: fixture.semesterAlphaId,
        sectionId: fixture.sectionAlphaId,
        rollNumber: `ROLL-${fixture.suffix}`,
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as {
      ok: true;
      data: { enrollment: { id: string; verificationStatus: string } };
    };
    assert.equal(regBody.data.enrollment.verificationStatus, "pending");

    // Duplicate roll number in same branch rejected with 409
    const dupUser = await prisma.user.create({
      data: {
        email: `dup-student-${fixture.suffix}@test.local`,
        name: "Dup Student",
        roleId: studentRole.id,
      },
    });
    const dupToken = await bearerFor(dupUser.id);
    const dupRes = await fetch(`${baseUrl}/students/register`, {
      method: "POST",
      headers: { Authorization: `Bearer ${dupToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        universityId,
        collegeId: fixture.collegeId,
        branchId: fixture.branchAlphaId,
        semesterId: fixture.semesterAlphaId,
        sectionId: fixture.sectionAlphaId,
        rollNumber: `ROLL-${fixture.suffix}`,
      }),
    });
    assert.equal(dupRes.status, 409);

    // Other-branch teacher cannot verify Alpha student (403)
    const otherTeacherToken = await bearerFor(fixture.otherTeacherId);
    const crossVerify = await fetch(
      `${baseUrl}/approvals/students/${regBody.data.enrollment.id}/verify`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${otherTeacherToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(crossVerify.status, 403);

    // Assigned Alpha teacher sees and verifies the student
    const teacherToken = await bearerFor(fixture.teacherId);
    const queueRes = await fetch(`${baseUrl}/approvals/students`, {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(queueRes.status, 200);
    const queueBody = (await queueRes.json()) as {
      ok: true;
      data: { items: Array<{ enrollmentId: string }> };
    };
    assert.ok(queueBody.data.items.some((i) => i.enrollmentId === regBody.data.enrollment.id));

    const verifyRes = await fetch(
      `${baseUrl}/approvals/students/${regBody.data.enrollment.id}/verify`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${teacherToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(verifyRes.status, 200);

    const statusRes = await fetch(`${baseUrl}/students/registration-status`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const statusBody = (await statusRes.json()) as {
      ok: true;
      data: { enrollment: { verificationStatus: string } };
    };
    assert.equal(statusBody.data.enrollment.verificationStatus, "verified");
  });

  it("grants immediate teacher access on registration and enforces Admin-only teacher branch grants", async () => {
    const studentRole = await prisma.role.findUniqueOrThrow({ where: { name: "student" } });
    const applicant = await prisma.user.create({
      data: {
        email: `teacher-applicant-${fixture.suffix}@test.local`,
        name: "Teacher Applicant",
        roleId: studentRole.id,
      },
    });
    const applicantToken = await bearerFor(applicant.id);

    // Teacher directly registers access for Beta branch -> approved immediately
    const reqRes = await fetch(`${baseUrl}/teachers/request-access`, {
      method: "POST",
      headers: { Authorization: `Bearer ${applicantToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ branchId: fixture.branchBetaId }),
    });
    assert.equal(reqRes.status, 201);
    const reqData = (await reqRes.json()) as { data: { id: string; status: string } };
    assert.equal(reqData.data.status, "approved");

    const updatedUser = await prisma.user.findUniqueOrThrow({
      where: { id: applicant.id },
      include: { role: true },
    });
    assert.equal(updatedUser.role.name, "teacher");

    // Non-admin cannot grant teacher branches via admin endpoint
    const nonAdminGrant = await fetch(`${baseUrl}/admin/users/${applicant.id}/teacher-branches`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${applicantToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ branchIds: [fixture.branchAlphaId, fixture.branchBetaId] }),
    });
    assert.equal(nonAdminGrant.status, 403);

    // Admin can grant multiple branches to teacher
    const adminToken = await bearerFor(fixture.adminId);
    const adminGrant = await fetch(`${baseUrl}/admin/users/${applicant.id}/teacher-branches`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ branchIds: [fixture.branchAlphaId, fixture.branchBetaId] }),
    });
    assert.equal(adminGrant.status, 200);
  });
});
