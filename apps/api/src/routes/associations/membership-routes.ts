import type { Router } from "express";
import { z } from "zod";
import { success } from "@smartcampus/contracts";
import { requireAuth } from "../../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../../authz/authorize.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { computeUserLocks } from "../../lib/profile-locks.js";
import { validate, validated } from "../../lib/validation.js";
import {
  classParamSchema,
  idParamSchema,
  inviteParamSchema,
  memberParamSchema,
  type AssociationsRouteContext,
} from "./shared.js";

export function registerMembershipRoutes(router: Router, ctx: AssociationsRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;
  router.post(
    "/associations/classes/:classId/teacher-requests",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "teacher") {
        throw new ForbiddenError("Only teachers can request to join as class teacher.");
      }
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);
      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const row = await options.prisma.classTeacherRequest.upsert({
        where: { classId_teacherId: { classId: cls.id, teacherId: principal.userId } },
        create: { classId: cls.id, teacherId: principal.userId, status: "pending" },
        update: { status: "pending" },
      });
      res.status(201).json(success({ id: row.id }));
    },
  );

  router.post(
    "/associations/teacher-requests/:id/decide",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({
      params: idParamSchema,
      body: z.object({ decision: z.enum(["approved", "rejected"]) }),
    }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "hod" && principal.role !== "admin") {
        throw new ForbiddenError("Only HOD or Admin can decide teacher requests.");
      }
      const { params, body } = validated<{
        params: z.infer<typeof idParamSchema>;
        body: { decision: "approved" | "rejected" };
      }>(req);

      const reqRow = await options.prisma.classTeacherRequest.findUnique({
        where: { id: params.id },
        include: { class: { include: { association: true } } },
      });
      if (!reqRow) throw new NotFoundError("Teacher request not found");
      if (principal.role !== "admin" && reqRow.class.association.hodId !== principal.userId) {
        throw new ForbiddenError("Cannot decide requests for another HOD's association");
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.classTeacherRequest.update({
          where: { id: reqRow.id },
          data: {
            status: body.decision,
            decidedById: principal.userId,
          },
        });
        if (body.decision === "approved") {
          await tx.associationClass.update({
            where: { id: reqRow.classId },
            data: { teacherId: reqRow.teacherId },
          });
        }
      });

      res.status(200).json(success({ id: reqRow.id, status: body.decision }));
    },
  );

  router.get(
    "/associations/join/:inviteCode",
    validate({ params: inviteParamSchema }),
    async (req, res) => {
      const { params } = validated<{ params: z.infer<typeof inviteParamSchema> }>(req);
      const cls = await options.prisma.associationClass.findUnique({
        where: { inviteCode: params.inviteCode },
        include: {
          association: {
            include: {
              college: { select: { name: true } },
              hod: { select: { name: true } },
            },
          },
          teacher: { select: { name: true } },
          _count: { select: { memberships: true } },
        },
      });
      if (!cls) throw new NotFoundError("Invite link is invalid or expired");

      const [branchRow, semesterRow] = await Promise.all([
        cls.branchId
          ? options.prisma.branch.findUnique({
              where: { id: cls.branchId },
              select: { name: true },
            })
          : Promise.resolve(null),
        cls.semesterId
          ? options.prisma.semester.findUnique({
              where: { id: cls.semesterId },
              select: { name: true },
            })
          : Promise.resolve(null),
      ]);

      res.status(200).json(
        success({
          classId: cls.id,
          className: cls.name,
          associationName: cls.association.name,
          collegeName: cls.association.college.name,
          branchName: branchRow?.name ?? null,
          semesterLabel: semesterRow?.name ?? null,
          teacherName: cls.teacher?.name ?? null,
          memberCount: cls._count.memberships,
          inviteCode: cls.inviteCode,
        }),
      );
    },
  );

  router.post(
    "/associations/join/:inviteCode",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: inviteParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "student") {
        throw new ForbiddenError("Only student accounts can join a class as a member.");
      }
      const { params } = validated<{ params: z.infer<typeof inviteParamSchema> }>(req);
      const cls = await options.prisma.associationClass.findUnique({
        where: { inviteCode: params.inviteCode },
      });
      if (!cls) throw new NotFoundError("Invite link is invalid or expired");

      const membership = await options.prisma.classMembership.upsert({
        where: { classId_studentId: { classId: cls.id, studentId: principal.userId } },
        create: {
          classId: cls.id,
          studentId: principal.userId,
          status: "active",
          joinedVia: "invite_link",
        },
        update: { status: "active", joinedVia: "invite_link" },
      });

      res.status(201).json(success({ id: membership.id, status: membership.status }));
    },
  );

  router.post(
    "/associations/classes/:classId/request-join",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "student") {
        throw new ForbiddenError("Only student accounts can request to join a class.");
      }
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);
      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: { association: { select: { hodId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const membership = await options.prisma.classMembership.upsert({
        where: { classId_studentId: { classId: cls.id, studentId: principal.userId } },
        create: {
          classId: cls.id,
          studentId: principal.userId,
          status: "pending",
          joinedVia: "request",
        },
        update: { status: "pending", joinedVia: "request" },
      });

      const recipientId = cls.teacherId ?? cls.association.hodId;
      await options.prisma.notification.create({
        data: {
          userId: recipientId,
          type: "system",
          title: "New Class Join Request",
          body: `A student requested to join "${cls.name}".`,
        },
      });

      res.status(201).json(success({ id: membership.id, status: membership.status }));
    },
  );

  router.post(
    "/associations/classes/:classId/members/:memberId/decide",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({
      params: memberParamSchema,
      body: z.object({ decision: z.enum(["accept", "reject"]) }),
    }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof memberParamSchema>;
        body: { decision: "accept" | "reject" };
      }>(req);

      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: { association: true },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed =
        principal.role === "admin" ||
        (principal.role === "hod" && cls.association.hodId === principal.userId) ||
        (principal.role === "teacher" && cls.teacherId === principal.userId);
      if (!allowed) throw new ForbiddenError("Not authorized to approve class members");

      const membership = await options.prisma.classMembership.findUnique({
        where: { id: params.memberId },
      });
      if (!membership || membership.classId !== params.classId) {
        throw new NotFoundError("Class membership not found");
      }

      await options.prisma.classMembership.update({
        where: { id: params.memberId },
        data: { status: body.decision === "accept" ? "active" : "rejected" },
      });
      res.status(200).json(success({ decided: true }));
    },
  );

  router.post(
    "/associations/classes/:classId/leave",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const membership = await options.prisma.classMembership.findUnique({
        where: { classId_studentId: { classId: params.classId, studentId: principal.userId } },
        include: {
          class: { select: { id: true, name: true, crId: true } },
        },
      });
      if (!membership) {
        throw new NotFoundError("You are not a member of this class.");
      }

      const [userRecord, activeEnrollment] = await Promise.all([
        options.prisma.user.findUniqueOrThrow({
          where: { id: principal.userId },
          select: { createdAt: true, role: { select: { name: true } } },
        }),
        options.prisma.enrollment.findFirst({
          where: { studentId: principal.userId, status: "active" },
          orderBy: { enrolledAt: "desc" },
          select: { verificationStatus: true },
        }),
      ]);

      if (membership.status === "approved") {
        const locks = computeUserLocks({
          userCreatedAt: userRecord.createdAt,
          studentProfileCreatedAt: null,
          isTeacherVerified: activeEnrollment?.verificationStatus === "verified",
          activeClassJoinedAt: membership.createdAt,
        });
        if (!locks.canLeaveClass) {
          throw new ForbiddenError(
            locks.classLeaveLockReason ??
              "You cannot leave this association for 6 months after joining or teacher verification.",
          );
        }
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.classMembership.delete({ where: { id: membership.id } });
        if (membership.class.crId === principal.userId) {
          await tx.associationClass.update({
            where: { id: membership.classId },
            data: { crId: null },
          });
          if (userRecord.role.name === "cr") {
            const studentRole = await tx.role.findUnique({ where: { name: "student" } });
            if (studentRole) {
              await tx.user.update({
                where: { id: principal.userId },
                data: { roleId: studentRole.id },
              });
            }
          }
        }
      });

      res.status(200).json(success({ leftClassId: params.classId }));
    },
  );
}
