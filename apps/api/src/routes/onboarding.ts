import { Router } from "express";
import { z } from "zod";
import {
  success,
  type AcademicCatalogPayload,
  type ApprovalStatus,
  type EnrollmentStatus,
  type StudentRegistrationPayload,
  type TeacherAccessStatusPayload,
  type TeacherHodRequestsPayload,
  type VerificationStatus,
} from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import { computeUserLocks } from "../lib/profile-locks.js";
import { validate, validated } from "../lib/validation.js";

export interface OnboardingRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
}

const studentRegisterSchema = z.object({
  universityId: z.string().uuid(),
  collegeId: z.string().uuid(),
  branchId: z.string().uuid(),
  semesterId: z.string().uuid(),
  sectionId: z.string().uuid(),
  rollNumber: z.string().trim().min(1).max(64),
});

const teacherRequestSchema = z.object({
  branchId: z.string().uuid(),
});

const hodRequestSchema = z.object({
  branchId: z.string().uuid(),
  note: z.string().trim().max(500).optional(),
});

export function createOnboardingRouter(options: OnboardingRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);

  router.get("/onboarding/catalog", requireAuth(), async (_req, res) => {
    res.setHeader("Cache-Control", "private, max-age=30, stale-while-revalidate=120");
    const [universities, colleges, branches, semesters, sections] = await Promise.all([
      options.prisma.university.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true },
      }),
      options.prisma.college.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, code: true, universityId: true },
      }),
      options.prisma.branch.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true, collegeId: true },
      }),
      options.prisma.semester.findMany({
        where: { isActive: true },
        orderBy: { startsAt: "desc" },
        select: { id: true, name: true, code: true, academicYear: true, branchId: true },
      }),
      options.prisma.section.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, code: true, semesterId: true, branchId: true },
      }),
    ]);

    const payload: AcademicCatalogPayload = {
      universities,
      colleges,
      branches,
      semesters,
      sections,
    };
    res.status(200).json(success(payload));
  });

  router.get("/students/registration-status", requireAuth(), async (req, res) => {
    const userId = (req as AuthenticatedRequest).auth!.userId;
    const [profile, enrollment] = await Promise.all([
      options.prisma.studentProfile.findUnique({ where: { userId } }),
      options.prisma.enrollment.findFirst({
        where: { studentId: userId, status: "active" },
        orderBy: { enrolledAt: "desc" },
      }),
    ]);

    const payload: StudentRegistrationPayload = {
      profile:
        profile === null
          ? null
          : {
              id: profile.id,
              userId: profile.userId,
              universityId: profile.universityId,
              collegeId: profile.collegeId,
              branchId: profile.branchId,
              rollNumber: profile.rollNumber,
            },
      enrollment:
        enrollment === null
          ? null
          : {
              id: enrollment.id,
              studentId: enrollment.studentId,
              sectionId: enrollment.sectionId,
              status: enrollment.status as EnrollmentStatus,
              verificationStatus: enrollment.verificationStatus as VerificationStatus,
              verifiedAt: enrollment.verifiedAt?.toISOString() ?? null,
              rejectionReason: enrollment.rejectionReason,
            },
    };
    res.status(200).json(success(payload));
  });

  router.post(
    "/students/register",
    requireAuth(),
    csrf,
    validate({ body: studentRegisterSchema }),
    async (req, res) => {
      const userId = (req as AuthenticatedRequest).auth!.userId;
      const { body } = validated<{ body: z.infer<typeof studentRegisterSchema> }>(req);

      const [existingUser, existingProfile, activeEnrollment, activeMembership] = await Promise.all(
        [
          options.prisma.user.findUniqueOrThrow({
            where: { id: userId },
            select: { createdAt: true },
          }),
          options.prisma.studentProfile.findUnique({
            where: { userId },
            select: { createdAt: true },
          }),
          options.prisma.enrollment.findFirst({
            where: { studentId: userId, status: "active" },
            orderBy: { enrolledAt: "desc" },
            select: { verificationStatus: true },
          }),
          options.prisma.classMembership.findFirst({
            where: { studentId: userId, status: "approved" },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          }),
        ],
      );

      if (existingProfile) {
        const locks = computeUserLocks({
          userCreatedAt: existingUser.createdAt,
          studentProfileCreatedAt: existingProfile.createdAt,
          isTeacherVerified: activeEnrollment?.verificationStatus === "verified",
          activeClassJoinedAt: activeMembership?.createdAt ?? null,
        });
        if (!locks.canEditAcademic) {
          throw new ForbiddenError(
            locks.academicLockReason ??
              "College and academic details are locked after teacher verification or the 1-week grace period.",
          );
        }
      }

      const [university, college, section] = await Promise.all([
        options.prisma.university.findUnique({ where: { id: body.universityId } }),
        options.prisma.college.findUnique({ where: { id: body.collegeId } }),
        options.prisma.section.findUnique({
          where: { id: body.sectionId },
          include: { branch: true },
        }),
      ]);

      if (university === null || college === null || section === null) {
        throw new NotFoundError("Selected university, college, or section was not found");
      }

      if (college.universityId !== body.universityId) {
        throw new BadRequestError("College does not belong to the selected university");
      }

      if (section.branchId !== body.branchId || section.semesterId !== body.semesterId) {
        throw new BadRequestError("Section does not belong to the selected branch and semester");
      }

      if (section.branch.collegeId !== body.collegeId) {
        throw new BadRequestError("Branch does not belong to the selected college");
      }

      const rollOwner = await options.prisma.studentProfile.findUnique({
        where: {
          branchId_rollNumber: {
            branchId: body.branchId,
            rollNumber: body.rollNumber,
          },
        },
      });
      if (rollOwner !== null && rollOwner.userId !== userId) {
        throw new ConflictError("Roll number is already registered in this branch");
      }

      const result = await options.prisma.$transaction(async (tx) => {
        const profile = await tx.studentProfile.upsert({
          where: { userId },
          update: {
            universityId: body.universityId,
            collegeId: body.collegeId,
            branchId: body.branchId,
            rollNumber: body.rollNumber,
          },
          create: {
            userId,
            universityId: body.universityId,
            collegeId: body.collegeId,
            branchId: body.branchId,
            rollNumber: body.rollNumber,
          },
        });

        await tx.enrollment.updateMany({
          where: {
            studentId: userId,
            status: "active",
            sectionId: { not: body.sectionId },
          },
          data: { status: "withdrawn" },
        });

        const existingEnrollment = await tx.enrollment.findUnique({
          where: { studentId_sectionId: { studentId: userId, sectionId: body.sectionId } },
          select: { verificationStatus: true },
        });
        const keepApproved = existingEnrollment?.verificationStatus === "verified";

        const enrollment = await tx.enrollment.upsert({
          where: { studentId_sectionId: { studentId: userId, sectionId: body.sectionId } },
          update: keepApproved
            ? { status: "active" }
            : {
                status: "active",
                verificationStatus: "pending",
                verifiedById: null,
                verifiedAt: null,
                rejectionReason: null,
              },
          create: {
            studentId: userId,
            sectionId: body.sectionId,
            status: "active",
            verificationStatus: "pending",
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: "create",
            entityType: "student_registration",
            entityId: enrollment.id,
            ipAddress: req.ip ?? null,
            metadata: {
              branchId: body.branchId,
              semesterId: body.semesterId,
              sectionId: body.sectionId,
            },
          },
        });

        return { profile, enrollment };
      });

      const payload: StudentRegistrationPayload = {
        profile: {
          id: result.profile.id,
          userId: result.profile.userId,
          universityId: result.profile.universityId,
          collegeId: result.profile.collegeId,
          branchId: result.profile.branchId,
          rollNumber: result.profile.rollNumber,
        },
        enrollment: {
          id: result.enrollment.id,
          studentId: result.enrollment.studentId,
          sectionId: result.enrollment.sectionId,
          status: result.enrollment.status as EnrollmentStatus,
          verificationStatus: result.enrollment.verificationStatus as VerificationStatus,
          verifiedAt: result.enrollment.verifiedAt?.toISOString() ?? null,
          rejectionReason: result.enrollment.rejectionReason,
        },
      };

      res.status(201).json(success(payload));
    },
  );

  router.get("/teachers/access-status", requireAuth(), async (req, res) => {
    const userId = (req as AuthenticatedRequest).auth!.userId;
    const [approvals, assignments] = await Promise.all([
      options.prisma.teacherApproval.findMany({
        where: { teacherId: userId },
        include: { branch: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
      }),
      options.prisma.teacherAssignment.findMany({
        where: { teacherId: userId },
        include: {
          semester: { select: { id: true, name: true } },
          subject: { select: { id: true, code: true, name: true } },
          section: {
            select: { id: true, name: true, branchId: true, branch: { select: { name: true } } },
          },
        },
      }),
    ]);

    const approvedBranchIds = new Set(
      approvals.filter((a) => a.status === "approved").map((a) => a.branchId),
    );

    const payload: TeacherAccessStatusPayload = {
      approvals: approvals.map((a) => ({
        id: a.id,
        teacherId: a.teacherId,
        branchId: a.branchId,
        branchName: a.branch.name,
        status: a.status as ApprovalStatus,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        rejectionReason: a.rejectionReason,
      })),
      assignments: assignments
        .filter((asgn) => approvedBranchIds.has(asgn.section.branchId))
        .map((asgn) => ({
          id: asgn.id,
          branchName: asgn.section.branch.name,
          semesterId: asgn.semester.id,
          semesterName: asgn.semester.name,
          subjectId: asgn.subject.id,
          subjectCode: asgn.subject.code,
          subjectName: asgn.subject.name,
          sectionId: asgn.section.id,
          sectionName: asgn.section.name,
        })),
    };

    res.status(200).json(success(payload));
  });

  router.post(
    "/teachers/request-access",
    requireAuth(),
    csrf,
    validate({ body: teacherRequestSchema }),
    async (req, res) => {
      const userId = (req as AuthenticatedRequest).auth!.userId;
      const { body } = validated<{ body: z.infer<typeof teacherRequestSchema> }>(req);

      const branch = await options.prisma.branch.findUnique({ where: { id: body.branchId } });
      if (branch === null) {
        throw new NotFoundError("Branch not found");
      }

      const existing = await options.prisma.teacherApproval.findUnique({
        where: { teacherId_branchId: { teacherId: userId, branchId: body.branchId } },
      });

      if (existing !== null && existing.status === "approved") {
        throw new ConflictError("Teacher access is already approved for this branch");
      }

      const approval = await options.prisma.$transaction(async (tx) => {
        const record = await tx.teacherApproval.upsert({
          where: { teacherId_branchId: { teacherId: userId, branchId: body.branchId } },
          update: {
            status: "pending",
            decidedById: null,
            decidedAt: null,
            rejectionReason: null,
          },
          create: {
            teacherId: userId,
            branchId: body.branchId,
            status: "pending",
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: "create",
            entityType: "teacher_approval_request",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: { branchId: body.branchId },
          },
        });

        return record;
      });

      res.status(201).json(
        success({
          id: approval.id,
          teacherId: approval.teacherId,
          branchId: approval.branchId,
          status: approval.status as ApprovalStatus,
          decidedAt: approval.decidedAt?.toISOString() ?? null,
          rejectionReason: approval.rejectionReason,
        }),
      );
    },
  );

  router.get("/teachers/hod-requests", requireAuth(), async (req, res) => {
    const userId = (req as AuthenticatedRequest).auth!.userId;
    const rows = await options.prisma.hodRequest.findMany({
      where: { teacherId: userId },
      orderBy: { createdAt: "desc" },
      include: {
        branch: {
          select: {
            name: true,
            college: { select: { name: true } },
          },
        },
      },
    });

    const payload: TeacherHodRequestsPayload = {
      requests: rows.map((r) => ({
        id: r.id,
        branchId: r.branchId,
        branchName: r.branch.name,
        collegeName: r.branch.college.name,
        note: r.note,
        status: r.status as ApprovalStatus,
        rejectionReason: r.rejectionReason,
        createdAt: r.createdAt.toISOString(),
        decidedAt: r.decidedAt?.toISOString() ?? null,
      })),
    };
    res.status(200).json(success(payload));
  });

  router.post(
    "/teachers/request-hod",
    requireAuth(),
    csrf,
    validate({ body: hodRequestSchema }),
    async (req, res) => {
      const userId = (req as AuthenticatedRequest).auth!.userId;
      const principal = await resolvePrincipal(options.prisma, userId);
      if (principal === null) {
        throw new NotFoundError("User not found");
      }
      if (principal.role !== "teacher") {
        throw new ForbiddenError(
          "Only verified teachers can request HOD promotion. Complete teacher verification first.",
        );
      }

      const { body } = validated<{ body: z.infer<typeof hodRequestSchema> }>(req);
      const branch = await options.prisma.branch.findUnique({
        where: { id: body.branchId },
        include: { college: { select: { name: true } } },
      });
      if (branch === null) {
        throw new NotFoundError("Branch not found");
      }

      const existingHod = await options.prisma.hodBranch.findUnique({
        where: { userId_branchId: { userId, branchId: body.branchId } },
      });
      if (existingHod !== null) {
        throw new ConflictError("You already have HOD access for this branch");
      }

      const admins = await options.prisma.user.findMany({
        where: { isActive: true, accountStatus: "active", role: { name: "admin" } },
        select: { id: true },
      });

      const requestRecord = await options.prisma.$transaction(async (tx) => {
        const record = await tx.hodRequest.upsert({
          where: { teacherId_branchId: { teacherId: userId, branchId: body.branchId } },
          update: {
            note: body.note ?? null,
            status: "pending",
            decidedById: null,
            decidedAt: null,
            rejectionReason: null,
          },
          create: {
            teacherId: userId,
            branchId: body.branchId,
            note: body.note ?? null,
            status: "pending",
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: userId,
            action: "create",
            entityType: "hod_promotion_request",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: { branchId: body.branchId, note: body.note ?? null },
          },
        });

        if (admins.length > 0) {
          await tx.notification.createMany({
            data: admins.map((admin) => ({
              userId: admin.id,
              type: "system",
              title: "New HOD Promotion Request",
              body: `A teacher requested HOD access for ${branch.name} (${branch.college.name}).`,
            })),
          });
        }

        return record;
      });

      res.status(201).json(
        success({
          id: requestRecord.id,
          status: requestRecord.status as ApprovalStatus,
          branchId: requestRecord.branchId,
        }),
      );
    },
  );

  router.post(
    "/onboarding/custom-institution",
    requireAuth(),
    csrf,
    validate({
      body: z.object({
        collegeName: z.string().trim().min(2).max(160),
        kind: z.enum(["engineering", "medical", "multi", "other"]).default("other"),
        branchName: z.string().trim().min(2).max(120),
        semesterNumber: z.coerce.number().int().min(1).max(12).default(1),
        sectionName: z.string().trim().min(1).max(20).default("A"),
      }),
    }),
    async (req, res) => {
      const { body } = validated<{
        body: {
          collegeName: string;
          kind: "engineering" | "medical" | "multi" | "other";
          branchName: string;
          semesterNumber: number;
          sectionName: string;
        };
      }>(req);

      let university = await options.prisma.university.findFirst({ orderBy: { createdAt: "asc" } });
      if (!university) {
        university = await options.prisma.university.create({
          data: { name: "All India Academic Institutions", code: "IN-ACADEMIC" },
        });
      }

      const collegeSlug = body.collegeName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 18);

      let college = await options.prisma.college.findFirst({
        where: { name: { equals: body.collegeName, mode: "insensitive" } },
      });
      if (!college) {
        college = await options.prisma.college.create({
          data: {
            universityId: university.id,
            name: body.collegeName,
            code: `${collegeSlug || "INST"}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            kind: body.kind,
            sortOrder: 500,
          },
        });
      }

      const branchSlug = body.branchName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 12);

      let branch = await options.prisma.branch.findFirst({
        where: { collegeId: college.id, name: { equals: body.branchName, mode: "insensitive" } },
      });
      if (!branch) {
        branch = await options.prisma.branch.create({
          data: {
            collegeId: college.id,
            name: body.branchName,
            code: `${branchSlug || "BR"}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
          },
        });
      }

      const semesterCode = `SEM-${body.semesterNumber}`;
      const semesterName = `Semester ${body.semesterNumber}`;
      let semester = await options.prisma.semester.findFirst({
        where: { branchId: branch.id, code: semesterCode, isActive: true },
      });
      if (!semester) {
        const now = new Date();
        const endsAt = new Date(now);
        endsAt.setMonth(endsAt.getMonth() + 6);
        semester = await options.prisma.semester.create({
          data: {
            branchId: branch.id,
            name: semesterName,
            code: semesterCode,
            academicYear: "2026-2027",
            startsAt: now,
            endsAt,
            isActive: true,
          },
        });
      }

      let section = await options.prisma.section.findFirst({
        where: {
          branchId: branch.id,
          semesterId: semester.id,
          name: { equals: body.sectionName, mode: "insensitive" },
        },
      });
      if (!section) {
        section = await options.prisma.section.create({
          data: {
            branchId: branch.id,
            semesterId: semester.id,
            name: body.sectionName,
          },
        });
      }

      res.status(201).json(
        success({
          university: { id: university.id, name: university.name, code: university.code },
          college: {
            id: college.id,
            universityId: college.universityId,
            name: college.name,
            code: college.code,
          },
          branch: {
            id: branch.id,
            collegeId: branch.collegeId,
            name: branch.name,
            code: branch.code,
          },
          semester: {
            id: semester.id,
            branchId: semester.branchId,
            name: semester.name,
            code: semester.code,
            academicYear: semester.academicYear,
            startsAt: semester.startsAt.toISOString(),
            endsAt: semester.endsAt.toISOString(),
            isActive: semester.isActive,
          },
          section: {
            id: section.id,
            branchId: section.branchId,
            semesterId: section.semesterId,
            name: section.name,
          },
        }),
      );
    },
  );

  return router;
}
