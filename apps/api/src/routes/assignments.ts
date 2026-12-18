import { Router } from "express";
import { z } from "zod";
import { success, type AssignmentDto, type AssignmentSubmissionDto } from "@smartcampus/contracts";
import { resolvePrincipal, type Prisma, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { getCrClassIds, getStudentClassIds, getTeacherClassIds } from "../lib/class-scope.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import { validate, validated } from "../lib/validation.js";
import {
  dispatchNotificationToUsers,
  NoopPushNotificationAdapter,
  resolveTargetStudentIds,
  type PushNotificationAdapter,
} from "../services/notifications.js";

export interface AssignmentsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly now?: () => Date;
}

const idParamSchema = z.object({ id: z.string().uuid() });
const gradeParamSchema = z.object({
  id: z.string().uuid(),
  submissionId: z.string().uuid(),
});

const createAssignmentSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional(),
  classId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  subjectLabel: z.string().trim().max(120).optional(),
  dueAt: z.iso.datetime(),
  maxMarks: z.coerce.number().int().min(1).max(1000).default(100),
});

const submitAssignmentSchema = z
  .object({
    content: z.string().trim().max(8000).optional(),
    attachmentUrl: z.string().trim().url().max(1000).optional(),
    fileId: z.string().uuid().optional(),
  })
  .refine(
    (v) => Boolean(v.content?.trim() || v.attachmentUrl?.trim() || v.fileId),
    "Provide text notes, an attachment URL, or a file to submit.",
  );

const gradeSubmissionSchema = z.object({
  marks: z.coerce.number().int().min(0).max(1000),
  feedback: z.string().trim().max(2000).optional(),
});

function toSubmissionDto(row: {
  id: string;
  assignmentId: string;
  studentId: string;
  content: string | null;
  attachmentUrl: string | null;
  fileId: string | null;
  status: string;
  marks: number | null;
  feedback: string | null;
  gradedById: string | null;
  gradedAt: Date | null;
  submittedAt: Date;
  updatedAt: Date;
  student?: { name: string; email: string } | null;
}): AssignmentSubmissionDto {
  return {
    id: row.id,
    assignmentId: row.assignmentId,
    studentId: row.studentId,
    ...(row.student ? { studentName: row.student.name, studentEmail: row.student.email } : {}),
    content: row.content,
    attachmentUrl: row.attachmentUrl,
    fileId: row.fileId,
    status: row.status as AssignmentSubmissionDto["status"],
    marks: row.marks,
    feedback: row.feedback,
    gradedById: row.gradedById,
    gradedAt: row.gradedAt ? row.gradedAt.toISOString() : null,
    submittedAt: row.submittedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createAssignmentsRouter(options: AssignmentsRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const pushAdapter = options.pushAdapter ?? new NoopPushNotificationAdapter();
  const nowFn = options.now ?? (() => new Date());

  const attachPrincipal = async (
    req: Parameters<ReturnType<typeof requireAuth>>[0],
    _res: Parameters<ReturnType<typeof requireAuth>>[1],
    next: Parameters<ReturnType<typeof requireAuth>>[2],
  ) => {
    const authReq = req as AuthenticatedRequest;
    if (authReq.auth && !authReq.principal) {
      authReq.principal = await resolvePrincipal(options.prisma, authReq.auth.userId);
    }
    next();
  };

  router.get("/assignments", requireAuth(), attachPrincipal, async (req, res, next) => {
    try {
      const principal = (req as AuthenticatedRequest).principal!;
      const where: Prisma.AssignmentWhereInput = {};

      if (principal.role === "student") {
        const classIds = await getStudentClassIds(options.prisma, principal.userId);
        const filters: Prisma.AssignmentWhereInput[] = [];
        if (classIds.length > 0) filters.push({ classId: { in: classIds } });
        if (principal.sectionIds.length > 0) {
          filters.push({ sectionId: { in: [...principal.sectionIds] } });
        }
        if (filters.length === 0) {
          res.status(200).json(success({ assignments: [] as AssignmentDto[] }));
          return;
        }
        where.OR = filters;
      } else if (principal.role === "cr") {
        const crClassIds = await getCrClassIds(options.prisma, principal.userId);
        if (crClassIds.length === 0) {
          res.status(200).json(success({ assignments: [] as AssignmentDto[] }));
          return;
        }
        where.classId = { in: crClassIds };
      } else if (principal.role === "teacher") {
        const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
        const filters: Prisma.AssignmentWhereInput[] = [{ createdById: principal.userId }];
        if (teacherClassIds.length > 0) filters.push({ classId: { in: teacherClassIds } });
        if (principal.branchIds.length > 0)
          filters.push({ branchId: { in: [...principal.branchIds] } });
        where.OR = filters;
      }

      const rows = await options.prisma.assignment.findMany({
        where,
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: 100,
        include: {
          class: { select: { name: true } },
          subject: { select: { name: true, code: true } },
          createdBy: { select: { name: true, role: { select: { name: true } } } },
          _count: { select: { submissions: true } },
          submissions: {
            where: { studentId: principal.userId },
            take: 1,
          },
        },
      });

      const classIdsForTotals = [
        ...new Set(
          rows
            .map((r) => r.classId)
            .filter((id): id is string => typeof id === "string" && id.length > 0),
        ),
      ];
      const memberCounts =
        classIdsForTotals.length > 0
          ? await options.prisma.classMembership.groupBy({
              by: ["classId"],
              where: {
                classId: { in: classIdsForTotals },
                status: { in: ["active", "approved"] },
              },
              _count: { _all: true },
            })
          : [];
      const totalStudentsByClass = new Map(memberCounts.map((m) => [m.classId, m._count._all]));

      const assignments: AssignmentDto[] = rows.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        classId: row.classId,
        className: row.class?.name ?? null,
        branchId: row.branchId,
        semesterId: row.semesterId,
        sectionId: row.sectionId,
        subjectId: row.subjectId,
        subjectLabel: row.subjectLabel ?? null,
        subjectName: row.subject?.name ?? row.subjectLabel ?? null,
        subjectCode: row.subject?.code ?? null,
        dueAt: row.dueAt.toISOString(),
        maxMarks: row.maxMarks,
        status: row.status as AssignmentDto["status"],
        createdById: row.createdById,
        createdByName: row.createdBy?.name ?? null,
        createdByRole: row.createdBy?.role?.name ?? null,
        submissionCount: row._count.submissions,
        ...(row.classId ? { totalStudents: totalStudentsByClass.get(row.classId) ?? 0 } : {}),
        mySubmission: row.submissions[0] ? toSubmissionDto(row.submissions[0]) : null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      }));

      res.status(200).json(success({ assignments }));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/assignments",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: createAssignmentSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        if (principal.role !== "teacher" && principal.role !== "cr" && principal.role !== "admin") {
          throw new ForbiddenError("Students cannot create assignments.");
        }

        const { body } = validated<{ body: z.infer<typeof createAssignmentSchema> }>(req);
        let resolvedBranchId = body.branchId;
        let resolvedSemesterId = body.semesterId;

        if (body.classId) {
          const cls = await options.prisma.classRoom.findUnique({
            where: { id: body.classId },
          });
          if (!cls) throw new NotFoundError("Class not found");
          resolvedBranchId = resolvedBranchId ?? cls.branchId ?? undefined;
          resolvedSemesterId = resolvedSemesterId ?? cls.semesterId ?? undefined;

          if (principal.role === "cr" && cls.crId !== principal.userId) {
            throw new ForbiddenError("CR can only create assignments for their own class.");
          }
          if (principal.role === "teacher") {
            const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
            if (!teacherClassIds.includes(cls.id)) {
              throw new ForbiddenError(
                "Teacher can only create assignments for classes they teach.",
              );
            }
          }
        } else if (principal.role === "cr") {
          const crClassIds = await getCrClassIds(options.prisma, principal.userId);
          if (crClassIds.length === 0) {
            throw new ForbiddenError("CR must specify their own assigned classId.");
          }
          throw new ForbiddenError(
            "CR must target their assigned classId when creating an assignment.",
          );
        }

        if (!resolvedBranchId) {
          resolvedBranchId = principal.branchIds[0];
        }
        if (!resolvedBranchId) {
          throw new BadRequestError("Target branch or class with branch is required.");
        }
        if (
          principal.role === "teacher" &&
          !body.classId &&
          !principal.branchIds.includes(resolvedBranchId)
        ) {
          throw new ForbiddenError("Teacher is not authorized for this branch.");
        }

        const created = await options.prisma.assignment.create({
          data: {
            title: body.title,
            description: body.description ?? null,
            classId: body.classId ?? null,
            branchId: resolvedBranchId,
            semesterId: resolvedSemesterId ?? null,
            sectionId: body.sectionId ?? null,
            subjectId: body.subjectId ?? null,
            subjectLabel: body.subjectLabel?.trim() ? body.subjectLabel.trim() : null,
            dueAt: new Date(body.dueAt),
            maxMarks: body.maxMarks,
            status: "active",
            createdById: principal.userId,
          },
          include: {
            class: { select: { name: true } },
            subject: { select: { name: true, code: true } },
            createdBy: { select: { name: true, role: { select: { name: true } } } },
          },
        });

        const totalStudents = created.classId
          ? await options.prisma.classMembership.count({
              where: { classId: created.classId, status: { in: ["active", "approved"] } },
            })
          : 0;

        const targetUserIds = await resolveTargetStudentIds(options.prisma, {
          branchId: created.branchId,
          semesterId: created.semesterId,
          sectionId: created.sectionId,
          classId: created.classId,
        });
        if (targetUserIds.length > 0) {
          await dispatchNotificationToUsers(options.prisma, pushAdapter, {
            userIds: targetUserIds,
            type: "assignment_due",
            title: `New Assignment: ${created.title}`,
            body: `Due ${created.dueAt.toISOString().slice(0, 10)}`,
            branchId: created.branchId,
            semesterId: created.semesterId,
            sectionId: created.sectionId,
            classId: created.classId,
          });
        }

        const dto: AssignmentDto = {
          id: created.id,
          title: created.title,
          description: created.description,
          classId: created.classId,
          className: created.class?.name ?? null,
          branchId: created.branchId,
          semesterId: created.semesterId,
          sectionId: created.sectionId,
          subjectId: created.subjectId,
          subjectLabel: created.subjectLabel ?? null,
          subjectName: created.subject?.name ?? created.subjectLabel ?? null,
          subjectCode: created.subject?.code ?? null,
          dueAt: created.dueAt.toISOString(),
          maxMarks: created.maxMarks,
          status: created.status as AssignmentDto["status"],
          createdById: created.createdById,
          createdByName: created.createdBy?.name ?? null,
          createdByRole: created.createdBy?.role?.name ?? null,
          submissionCount: 0,
          ...(created.classId ? { totalStudents } : {}),
          mySubmission: null,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        };

        res.status(201).json(success({ assignment: dto }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/assignments/:id",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: idParamSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
        const existing = await options.prisma.assignment.findUnique({ where: { id: params.id } });
        if (!existing) throw new NotFoundError("Assignment not found");

        const allowed =
          principal.role === "admin" ||
          existing.createdById === principal.userId ||
          (principal.role === "teacher" &&
            existing.classId !== null &&
            (await getTeacherClassIds(options.prisma, principal.userId)).includes(
              existing.classId,
            ));
        if (!allowed) {
          throw new ForbiddenError("You are not authorized to delete this assignment.");
        }

        await options.prisma.assignment.delete({ where: { id: existing.id } });
        res.status(200).json(success({ deleted: true, id: existing.id }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/assignments/:id/submit",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: idParamSchema, body: submitAssignmentSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        if (principal.role !== "student" && principal.role !== "cr") {
          throw new ForbiddenError("Only students can submit assignments.");
        }
        const { params, body } = validated<{
          params: z.infer<typeof idParamSchema>;
          body: z.infer<typeof submitAssignmentSchema>;
        }>(req);

        const assignment = await options.prisma.assignment.findUnique({ where: { id: params.id } });
        if (!assignment) throw new NotFoundError("Assignment not found");

        if (assignment.classId) {
          const studentClasses = await getStudentClassIds(options.prisma, principal.userId);
          if (!studentClasses.includes(assignment.classId)) {
            throw new ForbiddenError("You can only submit assignments for classes you belong to.");
          }
        }

        const now = nowFn();
        const isLate = now.getTime() > assignment.dueAt.getTime();
        const submission = await options.prisma.assignmentSubmission.upsert({
          where: {
            assignmentId_studentId: {
              assignmentId: assignment.id,
              studentId: principal.userId,
            },
          },
          create: {
            assignmentId: assignment.id,
            studentId: principal.userId,
            content: body.content ?? null,
            attachmentUrl: body.attachmentUrl ?? null,
            fileId: body.fileId ?? null,
            status: isLate ? "late" : "submitted",
            submittedAt: now,
          },
          update: {
            content: body.content ?? null,
            attachmentUrl: body.attachmentUrl ?? null,
            fileId: body.fileId ?? null,
            status: isLate ? "late" : "submitted",
            submittedAt: now,
          },
        });

        res.status(200).json(success({ submission: toSubmissionDto(submission) }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/assignments/:id/submissions",
    requireAuth(),
    attachPrincipal,
    validate({ params: idParamSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
        const assignment = await options.prisma.assignment.findUnique({ where: { id: params.id } });
        if (!assignment) throw new NotFoundError("Assignment not found");

        const allowed =
          principal.role === "admin" ||
          assignment.createdById === principal.userId ||
          (principal.role === "teacher" &&
            (principal.branchIds.includes(assignment.branchId) ||
              (assignment.classId !== null &&
                (await getTeacherClassIds(options.prisma, principal.userId)).includes(
                  assignment.classId,
                )))) ||
          (principal.role === "cr" &&
            assignment.classId !== null &&
            (await getCrClassIds(options.prisma, principal.userId)).includes(assignment.classId));
        if (!allowed) {
          throw new ForbiddenError("Not authorized to view submissions for this assignment.");
        }

        const submissions = await options.prisma.assignmentSubmission.findMany({
          where: { assignmentId: assignment.id },
          orderBy: { submittedAt: "desc" },
          include: {
            student: { select: { name: true, email: true } },
          },
        });

        res.status(200).json(success({ submissions: submissions.map(toSubmissionDto) }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/assignments/:id/submissions/:submissionId/grade",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: gradeParamSchema, body: gradeSubmissionSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        if (principal.role !== "teacher" && principal.role !== "admin") {
          throw new ForbiddenError("Only teachers or admins can grade submissions.");
        }
        const { params, body } = validated<{
          params: z.infer<typeof gradeParamSchema>;
          body: z.infer<typeof gradeSubmissionSchema>;
        }>(req);

        const assignment = await options.prisma.assignment.findUnique({ where: { id: params.id } });
        if (!assignment) throw new NotFoundError("Assignment not found");
        if (body.marks > assignment.maxMarks) {
          throw new BadRequestError(`Marks cannot exceed maximum (${assignment.maxMarks}).`);
        }

        const existing = await options.prisma.assignmentSubmission.findUnique({
          where: { id: params.submissionId },
        });
        if (!existing || existing.assignmentId !== assignment.id) {
          throw new NotFoundError("Submission not found");
        }

        const updated = await options.prisma.assignmentSubmission.update({
          where: { id: existing.id },
          data: {
            status: "graded",
            marks: body.marks,
            feedback: body.feedback ?? null,
            gradedById: principal.userId,
            gradedAt: nowFn(),
          },
          include: {
            student: { select: { name: true, email: true } },
          },
        });

        await dispatchNotificationToUsers(options.prisma, pushAdapter, {
          userIds: [updated.studentId],
          type: "teacher_instruction",
          title: `Graded: ${assignment.title}`,
          body: `Score: ${body.marks}/${assignment.maxMarks}${body.feedback ? ` — ${body.feedback}` : ""}`,
          branchId: assignment.branchId,
          semesterId: assignment.semesterId,
          sectionId: assignment.sectionId,
          classId: assignment.classId,
        });

        res.status(200).json(success({ submission: toSubmissionDto(updated) }));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
