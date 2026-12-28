import type { Router } from "express";
import { z } from "zod";
import { type ClassJoinLogDto, success } from "@smartcampus/contracts";
import { type AuthenticatedRequest } from "../../authz/authorize.js";
import { requireAuth } from "../../auth/session-middleware.js";
import { invalidateSessionCacheForUser } from "../../auth/session-middleware.js";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { computeUserLocks } from "../../lib/profile-locks.js";
import { validate, validated } from "../../lib/validation.js";
import {
  classParamSchema,
  inviteParamSchema,
  isClassTeacher,
  memberParamSchema,
  type ClassesRouteContext,
} from "./shared.js";

const inviteQuerySchema = z.object({
  ref: z.string().uuid().optional(),
});

const joinBodySchema = z
  .object({
    referrerUserId: z.string().uuid().optional(),
  })
  .optional();

const joinByCodeBodySchema = z.object({
  code: z.string().trim().min(4).max(300),
  referrerUserId: z.string().uuid().optional(),
});

const removeMemberParamSchema = z.object({
  classId: z.string().uuid(),
  userId: z.string().uuid(),
});

const leaveClassBodySchema = z
  .object({
    transferToUserId: z.string().uuid().optional(),
  })
  .optional();

const promoteAdminBodySchema = z.object({
  userId: z.string().uuid(),
});

function extractInviteCodeAndRef(rawInput: string): { code: string; refFromUrl?: string } {
  const trimmed = rawInput.trim();
  const joinMatch = trimmed.match(/\/join\/([A-Za-z0-9_-]+)/i);
  let code = joinMatch?.[1] ?? trimmed;
  let refFromUrl: string | undefined;

  try {
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes("?")) {
      const url = new URL(
        trimmed.startsWith("http")
          ? trimmed
          : `https://local.invalid${trimmed.startsWith("/") ? "" : "/"}${trimmed}`,
      );
      const refParam = url.searchParams.get("ref");
      if (refParam && /^[0-9a-f-]{36}$/i.test(refParam)) {
        refFromUrl = refParam;
      }
      const pathParts = url.pathname.split("/").filter(Boolean);
      const joinIdx = pathParts.findIndex((p) => p.toLowerCase() === "join");
      if (joinIdx >= 0 && pathParts[joinIdx + 1]) {
        code = pathParts[joinIdx + 1]!;
      }
    }
  } catch {
    // Fallback to trimmed string as code
  }

  return {
    code: code.toUpperCase(),
    ...(refFromUrl ? { refFromUrl } : {}),
  };
}

export function registerClassMembershipRoutes(router: Router, ctx: ClassesRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;

  async function findClassByInviteCode(codeInput: string) {
    const normalized = codeInput.trim().toUpperCase();
    const asStudent = await options.prisma.classRoom.findUnique({
      where: { inviteCode: normalized },
      include: {
        college: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        teacher: { select: { id: true, name: true } },
        teachers: { select: { teacherId: true } },
        cr: { select: { id: true, name: true } },
        _count: { select: { memberships: true } },
      },
    });
    if (asStudent) {
      return { cls: asStudent, kind: "student" as const };
    }

    const asTeacher = await options.prisma.classRoom.findUnique({
      where: { teacherInviteCode: normalized },
      include: {
        college: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        teacher: { select: { id: true, name: true } },
        teachers: { select: { teacherId: true } },
        cr: { select: { id: true, name: true } },
        _count: { select: { memberships: true } },
      },
    });
    if (asTeacher) {
      return { cls: asTeacher, kind: "teacher" as const };
    }

    return null;
  }

  router.get(
    "/classes/join/:inviteCode",
    validate({ params: inviteParamSchema, query: inviteQuerySchema }),
    async (req, res) => {
      const { params, query } = validated<{
        params: z.infer<typeof inviteParamSchema>;
        query: z.infer<typeof inviteQuerySchema>;
      }>(req);

      const found = await findClassByInviteCode(params.inviteCode);
      if (!found) throw new NotFoundError("Invite link or class code is invalid or expired");
      const { cls, kind } = found;

      let invitedBy: { id: string; name: string; role: "cr" | "teacher" } | null = null;
      if (query.ref) {
        if (cls.crId && query.ref === cls.crId && cls.cr) {
          invitedBy = { id: cls.cr.id, name: cls.cr.name, role: "cr" };
        } else if (cls.teacherId && query.ref === cls.teacherId && cls.teacher) {
          invitedBy = { id: cls.teacher.id, name: cls.teacher.name, role: "teacher" };
        }
      }

      res.status(200).json(
        success({
          id: cls.id,
          name: cls.name,
          description: cls.description,
          logoUrl: cls.logoUrl,
          collegeName: cls.college.name,
          branchName: cls.branch?.name ?? null,
          classTeacherName: cls.teacher?.name ?? null,
          inviteKind: kind,
          invitedBy,
          memberCount: cls._count.memberships,
          inviteCode: kind === "teacher" ? cls.teacherInviteCode : cls.inviteCode,
        }),
      );
    },
  );

  async function executeJoin(
    principal: NonNullable<AuthenticatedRequest["principal"]>,
    code: string,
    referrerUserId?: string,
  ) {
    const found = await findClassByInviteCode(code);
    if (!found) throw new NotFoundError("Invite link or class code is invalid or expired");
    const { cls, kind } = found;

    if (kind === "teacher") {
      if (principal.role !== "teacher") {
        throw new ForbiddenError(
          "Only teacher accounts can join using a Teacher invite link or code.",
        );
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.classTeacher.upsert({
          where: { classId_teacherId: { classId: cls.id, teacherId: principal.userId } },
          create: {
            classId: cls.id,
            teacherId: principal.userId,
            role: cls.teacherId ? "teacher" : "owner",
          },
          update: {},
        });

        if (!cls.teacherId) {
          await tx.classRoom.updateMany({
            where: { id: cls.id, teacherId: null },
            data: { teacherId: principal.userId },
          });
        }

        if (cls.branchId) {
          await tx.teacherApproval.upsert({
            where: {
              teacherId_branchId: { teacherId: principal.userId, branchId: cls.branchId },
            },
            update: { status: "approved", decidedAt: new Date() },
            create: {
              teacherId: principal.userId,
              branchId: cls.branchId,
              status: "approved",
              decidedAt: new Date(),
            },
          });
        }
      });

      return {
        joinedAs: "teacher" as const,
        classId: cls.id,
        className: cls.name,
        status: "active",
      };
    }

    if (principal.role !== "student" && principal.role !== "cr") {
      throw new ForbiddenError("Teachers must use a Teacher invite code to join a class.");
    }

    const studentUser = await options.prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { id: true, name: true },
    });

    let invitedByUserId: string | null = null;
    let invitedByName: string | null = null;
    let invitedByRole: string | null = null;
    if (referrerUserId) {
      if (cls.crId && referrerUserId === cls.crId && cls.cr) {
        invitedByUserId = cls.cr.id;
        invitedByName = cls.cr.name;
        invitedByRole = "cr";
      } else if (cls.teacherId && referrerUserId === cls.teacherId && cls.teacher) {
        invitedByUserId = cls.teacher.id;
        invitedByName = cls.teacher.name;
        invitedByRole = "teacher";
      }
    }

    const membership = await options.prisma.$transaction(async (tx) => {
      const upserted = await tx.classMembership.upsert({
        where: { classId_studentId: { classId: cls.id, studentId: principal.userId } },
        create: {
          classId: cls.id,
          studentId: principal.userId,
          status: "active",
          joinedVia: invitedByRole === "cr" ? "cr_invite_link" : "invite_link",
        },
        update: {
          status: "active",
          joinedVia: invitedByRole === "cr" ? "cr_invite_link" : "invite_link",
        },
      });

      await tx.classJoinLog.create({
        data: {
          classId: cls.id,
          studentUserId: studentUser.id,
          studentName: studentUser.name,
          invitedByUserId,
          invitedByName,
          invitedByRole,
          inviteCode: cls.inviteCode,
        },
      });

      return upserted;
    });

    return {
      joinedAs: "student" as const,
      id: membership.id,
      classId: cls.id,
      className: cls.name,
      status: membership.status,
    };
  }

  router.post(
    "/classes/join",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: joinByCodeBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { body } = validated<{ body: z.infer<typeof joinByCodeBodySchema> }>(req);
      const parsed = extractInviteCodeAndRef(body.code);
      const result = await executeJoin(
        principal,
        parsed.code,
        body.referrerUserId ?? parsed.refFromUrl,
      );
      res.status(201).json(success(result));
    },
  );

  router.post(
    "/classes/join/:inviteCode",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: inviteParamSchema, query: inviteQuerySchema, body: joinBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, query, body } = validated<{
        params: z.infer<typeof inviteParamSchema>;
        query: z.infer<typeof inviteQuerySchema>;
        body: z.infer<typeof joinBodySchema>;
      }>(req);

      const result = await executeJoin(
        principal,
        params.inviteCode,
        body?.referrerUserId ?? query.ref,
      );
      res.status(201).json(success(result));
    },
  );

  router.post(
    "/classes/:classId/members/:memberId/decide",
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

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "admin" || isClassTeacher(cls, principal.userId);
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
    "/classes/:classId/admins",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: promoteAdminBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof promoteAdminBodySchema>;
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "admin" || isClassTeacher(cls, principal.userId);
      if (!allowed) {
        throw new ForbiddenError("Only a class admin can promote another member.");
      }

      const member = await options.prisma.classMembership.findUnique({
        where: { classId_studentId: { classId: cls.id, studentId: body.userId } },
        select: { id: true, status: true },
      });
      const alreadyAdmin =
        cls.teacherId === body.userId || cls.teachers.some((t) => t.teacherId === body.userId);
      if (!alreadyAdmin && (!member || (member.status !== "active" && member.status !== "approved"))) {
        throw new NotFoundError("Selected user is not an active member of this class.");
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.classTeacher.upsert({
          where: { classId_teacherId: { classId: cls.id, teacherId: body.userId } },
          create: {
            classId: cls.id,
            teacherId: body.userId,
            role: "co_teacher",
          },
          update: {},
        });
      });

      res.status(200).json(success({ classId: cls.id, adminUserId: body.userId }));
    },
  );

  router.post(
    "/classes/:classId/leave",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: leaveClassBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof leaveClassBodySchema>;
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        select: {
          id: true,
          name: true,
          teacherId: true,
          crId: true,
          teachers: { select: { id: true, teacherId: true, joinedAt: true }, orderBy: { joinedAt: "asc" } },
        },
      });
      if (!cls) {
        throw new NotFoundError("Class not found.");
      }

      const teacherEntry = cls.teachers.find((t) => t.teacherId === principal.userId);
      const isOwnerTeacher = cls.teacherId === principal.userId;
      const isAdminInClass = Boolean(teacherEntry) || isOwnerTeacher;
      const membership = await options.prisma.classMembership.findUnique({
        where: { classId_studentId: { classId: params.classId, studentId: principal.userId } },
      });
      if (!isAdminInClass && !membership) {
        throw new NotFoundError("You are not a member of this class.");
      }

      const userRecord = await options.prisma.user.findUniqueOrThrow({
        where: { id: principal.userId },
        select: { createdAt: true, role: { select: { name: true } } },
      });

      let demotedCr = false;

      if (isAdminInClass) {
        const remainingTeacherIds = new Set(
          cls.teachers
            .filter((t) => t.teacherId !== principal.userId)
            .map((t) => t.teacherId),
        );
        if (cls.teacherId && cls.teacherId !== principal.userId) {
          remainingTeacherIds.add(cls.teacherId);
        }
        const remainingTeacherList = Array.from(remainingTeacherIds);
        const transferToUserId = body?.transferToUserId;

        if (transferToUserId) {
          if (transferToUserId === principal.userId) {
            throw new ConflictError("Choose another member to make admin before leaving.");
          }
          const isExistingTeacher = remainingTeacherIds.has(transferToUserId);
          const candidateMembership = isExistingTeacher
            ? null
            : await options.prisma.classMembership.findUnique({
                where: {
                  classId_studentId: { classId: cls.id, studentId: transferToUserId },
                },
                select: { id: true, status: true },
              });
          if (
            !isExistingTeacher &&
            (!candidateMembership ||
              (candidateMembership.status !== "active" &&
                candidateMembership.status !== "approved"))
          ) {
            throw new NotFoundError("Selected member does not belong to this class.");
          }
        } else if (remainingTeacherList.length === 0) {
          throw new ConflictError(
            "Make another member admin or delete this class before leaving.",
          );
        }

        const nextOwnerId = transferToUserId ?? remainingTeacherList[0] ?? null;

        await options.prisma.$transaction(async (tx) => {
          const transferringOwnership = Boolean(cls.teacherId === principal.userId && nextOwnerId);
          if (transferToUserId) {
            await tx.classTeacher.upsert({
              where: { classId_teacherId: { classId: cls.id, teacherId: transferToUserId } },
              create: {
                classId: cls.id,
                teacherId: transferToUserId,
                role: transferringOwnership ? "owner" : "co_teacher",
              },
              update: transferringOwnership ? { role: "owner" } : {},
            });
          } else if (transferringOwnership && nextOwnerId) {
            await tx.classTeacher.upsert({
              where: { classId_teacherId: { classId: cls.id, teacherId: nextOwnerId } },
              create: {
                classId: cls.id,
                teacherId: nextOwnerId,
                role: "owner",
              },
              update: { role: "owner" },
            });
          }
          if (transferringOwnership && nextOwnerId) {
            await tx.classRoom.update({
              where: { id: cls.id },
              data: { teacherId: nextOwnerId },
            });
          }
          if (teacherEntry) {
            await tx.classTeacher.delete({ where: { id: teacherEntry.id } });
          }
          if (membership) {
            await tx.classMembership.delete({ where: { id: membership.id } });
          }
          if (cls.crId === principal.userId) {
            await tx.classRoom.update({
              where: { id: cls.id },
              data: { crId: null },
            });
            if (userRecord.role.name === "cr") {
              const remainingCr = await tx.classRoom.count({ where: { crId: principal.userId } });
              if (remainingCr === 0) {
                const studentRole = await tx.role.findUnique({ where: { name: "student" } });
                if (studentRole) {
                  await tx.user.update({
                    where: { id: principal.userId },
                    data: { roleId: studentRole.id },
                  });
                  demotedCr = true;
                }
              }
            }
          }
        });
      } else if (membership) {
        const activeEnrollment = await options.prisma.enrollment.findFirst({
          where: { studentId: principal.userId, status: "active" },
          orderBy: { enrolledAt: "desc" },
          select: { verificationStatus: true },
        });

        if (membership.status === "approved") {
          const locks = computeUserLocks({
            userCreatedAt: userRecord.createdAt,
            studentProfileCreatedAt: null,
            isTeacherVerified: activeEnrollment?.verificationStatus === "verified",
            activeClassJoinedAt: membership.createdAt,
          });
          if (!locks.canLeaveClass) {
            throw new ForbiddenError(
              locks.classLeaveLockReason ?? "You cannot leave this class during the lock period.",
            );
          }
        }

        await options.prisma.$transaction(async (tx) => {
          await tx.classMembership.delete({ where: { id: membership.id } });
          if (cls.crId === principal.userId) {
            await tx.classRoom.update({
              where: { id: cls.id },
              data: { crId: null },
            });
            if (userRecord.role.name === "cr") {
              const remainingCr = await tx.classRoom.count({ where: { crId: principal.userId } });
              if (remainingCr === 0) {
                const studentRole = await tx.role.findUnique({ where: { name: "student" } });
                if (studentRole) {
                  await tx.user.update({
                    where: { id: principal.userId },
                    data: { roleId: studentRole.id },
                  });
                  demotedCr = true;
                }
              }
            }
          }
        });
      }

      if (demotedCr) {
        invalidateSessionCacheForUser(principal.userId);
      }

      res.status(200).json(
        success({
          leftClassId: params.classId,
          transferredToUserId: body?.transferToUserId ?? null,
        }),
      );
    },
  );

  router.delete(
    "/classes/:classId/members/:userId",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: removeMemberParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof removeMemberParamSchema> }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "admin" || isClassTeacher(cls, principal.userId);
      if (!allowed) {
        throw new ForbiddenError("Only a class admin can remove members.");
      }

      const membership = await options.prisma.classMembership.findFirst({
        where: {
          classId: params.classId,
          OR: [{ studentId: params.userId }, { id: params.userId }],
        },
        include: {
          student: { select: { id: true, role: { select: { name: true } } } },
        },
      });
      if (!membership) {
        throw new NotFoundError("Class membership not found");
      }

      if (
        principal.role !== "admin" &&
        (isClassTeacher(cls, membership.studentId) ||
          (membership.student.role.name !== "student" && membership.student.role.name !== "cr"))
      ) {
        throw new ForbiddenError("Class admins can only remove non-admin student or CR members.");
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.classMembership.delete({ where: { id: membership.id } });
        if (cls.crId === membership.studentId) {
          await tx.classRoom.update({
            where: { id: cls.id },
            data: { crId: null },
          });
          const remainingCr = await tx.classRoom.count({
            where: { crId: membership.studentId },
          });
          if (remainingCr === 0 && membership.student.role.name === "cr") {
            const studentRole = await tx.role.findUnique({ where: { name: "student" } });
            if (studentRole) {
              await tx.user.update({
                where: { id: membership.studentId },
                data: { roleId: studentRole.id },
              });
            }
          }
        }
      });

      invalidateSessionCacheForUser(membership.studentId);

      res.status(200).json(
        success({
          classId: cls.id,
          removedUserId: membership.studentId,
          accountActive: true as const,
        }),
      );
    },
  );

  router.get(
    "/classes/:classId/join-logs",
    requireAuth(),
    attachPrincipal,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "admin" || isClassTeacher(cls, principal.userId);
      if (!allowed) {
        throw new ForbiddenError("Only a class admin can view join logs.");
      }

      const rows = await options.prisma.classJoinLog.findMany({
        where: { classId: cls.id },
        orderBy: { joinedAt: "desc" },
        take: 100,
      });

      const joinLogs: ClassJoinLogDto[] = rows.map((row) => {
        const summary =
          row.invitedByRole === "cr" && row.invitedByName
            ? `${row.studentName} has joined using CR ${row.invitedByName} Link`
            : row.invitedByName && row.invitedByRole
              ? `${row.studentName} has joined using ${row.invitedByRole.toUpperCase()} ${row.invitedByName} Link`
              : `${row.studentName} has joined via class invite link`;

        return {
          id: row.id,
          classId: row.classId,
          studentUserId: row.studentUserId,
          studentName: row.studentName,
          invitedByUserId: row.invitedByUserId,
          invitedByName: row.invitedByName,
          invitedByRole: (row.invitedByRole as ClassJoinLogDto["invitedByRole"]) ?? null,
          inviteCode: row.inviteCode,
          joinedAt: row.joinedAt.toISOString(),
          summary,
        };
      });

      res.status(200).json(success({ joinLogs }));
    },
  );
}
