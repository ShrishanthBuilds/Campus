import { Router } from "express";
import { z } from "zod";
import { assertCanAccess } from "@smartcampus/auth";
import {
  success,
  type ApprovalStatus,
  type PendingHodRequestItem,
  type PendingStudentVerificationItem,
  type PendingTeacherApprovalItem,
  type VerificationStatus,
} from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { NotFoundError } from "../lib/errors.js";
import { validate, validated } from "../lib/validation.js";

export interface ApprovalsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
}

const enrollmentParamSchema = z.object({ enrollmentId: z.string().uuid() });
const approvalParamSchema = z.object({ approvalId: z.string().uuid() });
const hodRequestParamSchema = z.object({ requestId: z.string().uuid() });
const decisionBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .optional();

export function createApprovalsRouter(options: ApprovalsRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);

  router.get(
    "/approvals/students",
    requireCapability({ capability: "students.verify", resolvePrincipal: resolve }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;

      const whereClause =
        principal.role === "admin"
          ? { status: "active" as const, verificationStatus: "pending" as const }
          : principal.role === "hod"
            ? {
                status: "active" as const,
                verificationStatus: "pending" as const,
                section: { branchId: { in: [...principal.branchIds] } },
              }
            : {
                status: "active" as const,
                verificationStatus: "pending" as const,
                sectionId: { in: [...principal.sectionIds] },
              };

      const rows = await options.prisma.enrollment.findMany({
        where: whereClause,
        orderBy: { enrolledAt: "asc" },
        include: {
          student: {
            select: {
              id: true,
              name: true,
              email: true,
              photoUrl: true,
              studentProfile: { select: { rollNumber: true } },
            },
          },
          section: {
            select: {
              name: true,
              branchId: true,
              branch: { select: { name: true } },
              semester: { select: { name: true } },
            },
          },
        },
      });

      const items: PendingStudentVerificationItem[] = rows.map((row) => ({
        enrollmentId: row.id,
        studentId: row.student.id,
        studentName: row.student.name,
        studentEmail: row.student.email,
        studentPhotoUrl: row.student.photoUrl,
        rollNumber: row.student.studentProfile?.rollNumber ?? null,
        branchId: row.section.branchId,
        branchName: row.section.branch.name,
        semesterName: row.section.semester.name,
        sectionName: row.section.name,
        verificationStatus: row.verificationStatus as VerificationStatus,
        enrolledAt: row.enrolledAt.toISOString(),
      }));

      res.status(200).json(success({ items }));
    },
  );

  router.post(
    "/approvals/students/:enrollmentId/verify",
    requireCapability({ capability: "students.verify", resolvePrincipal: resolve }),
    csrf,
    validate({ params: enrollmentParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof enrollmentParamSchema> }>(req);

      const enrollment = await options.prisma.enrollment.findUnique({
        where: { id: params.enrollmentId },
        include: {
          section: {
            select: {
              id: true,
              branchId: true,
              semesterId: true,
              branch: { select: { collegeId: true } },
            },
          },
        },
      });

      if (enrollment === null) {
        throw new NotFoundError("Enrollment not found");
      }

      assertCanAccess(principal, "students.verify", {
        branchId: enrollment.section.branchId,
        collegeId: enrollment.section.branch.collegeId,
        sectionId: enrollment.sectionId,
        semesterId: enrollment.section.semesterId,
      });

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.enrollment.update({
          where: { id: enrollment.id },
          data: {
            verificationStatus: "verified",
            verifiedById: principal.userId,
            verifiedAt: new Date(),
            rejectionReason: null,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "authorize",
            entityType: "student_enrollment",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: {
              studentId: record.studentId,
              sectionId: record.sectionId,
              branchId: enrollment.section.branchId,
            },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          verificationStatus: updated.verificationStatus as VerificationStatus,
          verifiedAt: updated.verifiedAt?.toISOString() ?? null,
        }),
      );
    },
  );

  router.post(
    "/approvals/students/:enrollmentId/reject",
    requireCapability({ capability: "students.verify", resolvePrincipal: resolve }),
    csrf,
    validate({ params: enrollmentParamSchema, body: decisionBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof enrollmentParamSchema>;
        body: z.infer<typeof decisionBodySchema>;
      }>(req);

      const enrollment = await options.prisma.enrollment.findUnique({
        where: { id: params.enrollmentId },
        include: {
          section: {
            select: {
              id: true,
              branchId: true,
              semesterId: true,
              branch: { select: { collegeId: true } },
            },
          },
        },
      });

      if (enrollment === null) {
        throw new NotFoundError("Enrollment not found");
      }

      assertCanAccess(principal, "students.verify", {
        branchId: enrollment.section.branchId,
        collegeId: enrollment.section.branch.collegeId,
        sectionId: enrollment.sectionId,
        semesterId: enrollment.section.semesterId,
      });

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.enrollment.update({
          where: { id: enrollment.id },
          data: {
            verificationStatus: "rejected",
            verifiedById: principal.userId,
            verifiedAt: new Date(),
            rejectionReason: body?.reason ?? "Rejected by reviewer",
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "reject",
            entityType: "student_enrollment",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: {
              studentId: record.studentId,
              sectionId: record.sectionId,
              reason: record.rejectionReason,
            },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          verificationStatus: updated.verificationStatus as VerificationStatus,
          rejectionReason: updated.rejectionReason,
        }),
      );
    },
  );

  router.get(
    "/approvals/teachers",
    requireCapability({ capability: "teachers.approve", resolvePrincipal: resolve }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;

      const whereClause =
        principal.role === "admin"
          ? { status: "pending" as const }
          : { status: "pending" as const, branchId: { in: [...principal.branchIds] } };

      const rows = await options.prisma.teacherApproval.findMany({
        where: whereClause,
        orderBy: { createdAt: "asc" },
        include: {
          teacher: { select: { id: true, name: true, email: true, photoUrl: true } },
          branch: { select: { id: true, name: true } },
        },
      });

      const items: PendingTeacherApprovalItem[] = rows.map((row) => ({
        approvalId: row.id,
        teacherId: row.teacher.id,
        teacherName: row.teacher.name,
        teacherEmail: row.teacher.email,
        teacherPhotoUrl: row.teacher.photoUrl,
        branchId: row.branch.id,
        branchName: row.branch.name,
        status: row.status as ApprovalStatus,
        createdAt: row.createdAt.toISOString(),
      }));

      res.status(200).json(success({ items }));
    },
  );

  router.post(
    "/approvals/teachers/:approvalId/approve",
    requireCapability({ capability: "teachers.approve", resolvePrincipal: resolve }),
    csrf,
    validate({ params: approvalParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof approvalParamSchema> }>(req);

      const approval = await options.prisma.teacherApproval.findUnique({
        where: { id: params.approvalId },
        include: {
          branch: { select: { collegeId: true } },
          teacher: { include: { role: true } },
        },
      });

      if (approval === null) {
        throw new NotFoundError("Teacher approval request not found");
      }

      assertCanAccess(principal, "teachers.approve", {
        branchId: approval.branchId,
        collegeId: approval.branch.collegeId,
      });

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.teacherApproval.update({
          where: { id: approval.id },
          data: {
            status: "approved",
            decidedById: principal.userId,
            decidedAt: new Date(),
            rejectionReason: null,
          },
        });

        if (approval.teacher.role.name === "student") {
          const teacherRole = await tx.role.findUniqueOrThrow({ where: { name: "teacher" } });
          await tx.user.update({
            where: { id: approval.teacherId },
            data: { roleId: teacherRole.id },
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "authorize",
            entityType: "teacher_approval",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: { teacherId: record.teacherId, branchId: record.branchId },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          status: updated.status as ApprovalStatus,
          decidedAt: updated.decidedAt?.toISOString() ?? null,
        }),
      );
    },
  );

  router.post(
    "/approvals/teachers/:approvalId/reject",
    requireCapability({ capability: "teachers.approve", resolvePrincipal: resolve }),
    csrf,
    validate({ params: approvalParamSchema, body: decisionBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof approvalParamSchema>;
        body: z.infer<typeof decisionBodySchema>;
      }>(req);

      const approval = await options.prisma.teacherApproval.findUnique({
        where: { id: params.approvalId },
        include: {
          branch: { select: { name: true, collegeId: true } },
          teacher: { include: { role: true } },
        },
      });

      if (approval === null) {
        throw new NotFoundError("Teacher approval request not found");
      }

      assertCanAccess(principal, "teachers.approve", {
        branchId: approval.branchId,
        collegeId: approval.branch.collegeId,
      });

      const reason = body?.reason ?? "Rejected by HOD/Admin";
      const studentRole = await options.prisma.role.findUniqueOrThrow({
        where: { name: "student" },
      });

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.teacherApproval.update({
          where: { id: approval.id },
          data: {
            status: "rejected",
            decidedById: principal.userId,
            decidedAt: new Date(),
            rejectionReason: reason,
          },
        });

        const [remainingTeacherApprovals, remainingHodBranches] = await Promise.all([
          tx.teacherApproval.count({
            where: { teacherId: approval.teacherId, status: "approved" },
          }),
          tx.hodBranch.count({ where: { userId: approval.teacherId } }),
        ]);

        if (
          remainingTeacherApprovals === 0 &&
          remainingHodBranches === 0 &&
          approval.teacher.role.name !== "admin" &&
          approval.teacher.role.name !== "student"
        ) {
          await tx.user.update({
            where: { id: approval.teacherId },
            data: { roleId: studentRole.id },
          });
        }

        await tx.notification.create({
          data: {
            userId: approval.teacherId,
            type: "system",
            title: "Teacher Request Rejected",
            body: `Your teacher request for ${approval.branch.name} was declined: ${reason}`,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "reject",
            entityType: "teacher_approval",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: {
              teacherId: record.teacherId,
              branchId: record.branchId,
              reason: record.rejectionReason,
            },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          status: updated.status as ApprovalStatus,
          rejectionReason: updated.rejectionReason,
        }),
      );
    },
  );

  router.get(
    "/approvals/hod-requests",
    requireCapability({ capability: "users.manage", resolvePrincipal: resolve }),
    async (_req, res) => {
      const rows = await options.prisma.hodRequest.findMany({
        where: { status: "pending" },
        orderBy: { createdAt: "asc" },
        include: {
          teacher: { select: { id: true, name: true, email: true, photoUrl: true } },
          branch: { select: { id: true, name: true, college: { select: { name: true } } } },
        },
      });

      const items: PendingHodRequestItem[] = rows.map((row) => ({
        requestId: row.id,
        teacherId: row.teacher.id,
        teacherName: row.teacher.name,
        teacherEmail: row.teacher.email,
        teacherPhotoUrl: row.teacher.photoUrl,
        branchId: row.branchId,
        branchName: row.branch.name,
        collegeName: row.branch.college.name,
        note: row.note,
        status: row.status as ApprovalStatus,
        createdAt: row.createdAt.toISOString(),
      }));

      res.status(200).json(success({ items }));
    },
  );

  router.post(
    "/approvals/hod-requests/:requestId/approve",
    requireCapability({ capability: "users.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ params: hodRequestParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof hodRequestParamSchema> }>(req);

      const hodRequest = await options.prisma.hodRequest.findUnique({
        where: { id: params.requestId },
        include: {
          branch: { select: { name: true } },
          teacher: { include: { role: true } },
        },
      });
      if (hodRequest === null) {
        throw new NotFoundError("HOD promotion request not found");
      }

      const hodRole = await options.prisma.role.findUniqueOrThrow({ where: { name: "hod" } });

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.hodRequest.update({
          where: { id: hodRequest.id },
          data: {
            status: "approved",
            decidedById: principal.userId,
            decidedAt: new Date(),
            rejectionReason: null,
          },
        });

        await tx.hodBranch.upsert({
          where: {
            userId_branchId: { userId: hodRequest.teacherId, branchId: hodRequest.branchId },
          },
          update: {},
          create: {
            userId: hodRequest.teacherId,
            branchId: hodRequest.branchId,
          },
        });

        if (hodRequest.teacher.role.name !== "admin") {
          await tx.user.update({
            where: { id: hodRequest.teacherId },
            data: { roleId: hodRole.id },
          });
        }

        await tx.notification.create({
          data: {
            userId: hodRequest.teacherId,
            type: "system",
            title: "HOD Request Approved",
            body: `You have been promoted to HOD for ${hodRequest.branch.name}.`,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "authorize",
            entityType: "hod_promotion_request",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: { teacherId: record.teacherId, branchId: record.branchId },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          status: updated.status as ApprovalStatus,
          decidedAt: updated.decidedAt?.toISOString() ?? null,
        }),
      );
    },
  );

  router.post(
    "/approvals/hod-requests/:requestId/reject",
    requireCapability({ capability: "users.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ params: hodRequestParamSchema, body: decisionBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof hodRequestParamSchema>;
        body: z.infer<typeof decisionBodySchema>;
      }>(req);

      const hodRequest = await options.prisma.hodRequest.findUnique({
        where: { id: params.requestId },
        include: {
          branch: { select: { name: true } },
          teacher: { include: { role: true } },
        },
      });
      if (hodRequest === null) {
        throw new NotFoundError("HOD promotion request not found");
      }

      const reason = body?.reason ?? "Rejected by Admin";

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.hodRequest.update({
          where: { id: hodRequest.id },
          data: {
            status: "rejected",
            decidedById: principal.userId,
            decidedAt: new Date(),
            rejectionReason: reason,
          },
        });

        await tx.hodBranch.deleteMany({
          where: { userId: hodRequest.teacherId, branchId: hodRequest.branchId },
        });

        const remainingHodBranches = await tx.hodBranch.count({
          where: { userId: hodRequest.teacherId },
        });

        if (remainingHodBranches === 0 && hodRequest.teacher.role.name === "hod") {
          const approvedTeacherCount = await tx.teacherApproval.count({
            where: { teacherId: hodRequest.teacherId, status: "approved" },
          });
          const fallbackRole = await tx.role.findUniqueOrThrow({
            where: { name: approvedTeacherCount > 0 ? "teacher" : "student" },
          });
          await tx.user.update({
            where: { id: hodRequest.teacherId },
            data: { roleId: fallbackRole.id },
          });
        }

        await tx.notification.create({
          data: {
            userId: hodRequest.teacherId,
            type: "system",
            title: "HOD Request Rejected",
            body: `Your HOD request for ${hodRequest.branch.name} was declined: ${reason}`,
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "reject",
            entityType: "hod_promotion_request",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: { teacherId: record.teacherId, branchId: record.branchId, reason },
          },
        });

        return record;
      });

      res.status(200).json(
        success({
          id: updated.id,
          status: updated.status as ApprovalStatus,
          rejectionReason: updated.rejectionReason,
        }),
      );
    },
  );

  return router;
}
