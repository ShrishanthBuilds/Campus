import type { Router } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import { success } from "@smartcampus/contracts";
import { type AuthenticatedRequest } from "../../authz/authorize.js";
import { requireAuth } from "../../auth/session-middleware.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { extractUploadedScheduleText } from "../../lib/extract-upload-text.js";
import { createProgressResponder } from "../../lib/progress-stream.js";
import { enforceUserQuota } from "../../lib/quotas.js";
import { validate, validated } from "../../lib/validation.js";
import { listClassesForPrincipal } from "../../repositories/classes-repository.js";
import { dispatchNotificationToUsers } from "../../services/notifications.js";
import {
  classParamSchema,
  createClassSchema,
  generateStudentInviteCode,
  generateTeacherInviteCode,
  isClassTeacher,
  parseClassTimetableText,
  reminderSchema,
  timetableUpload,
  updateClassSchema,
  updateTimetableEntriesSchema,
  type ClassesRouteContext,
} from "./shared.js";
import { canUploadToClassInfo, resolveNotesClassScope } from "../../lib/notes-scope.js";
import { invalidateSessionCacheForUser } from "../../auth/session-middleware.js";
import {
  deriveTimingsFromSchedule,
  syncClassTeacherSubjectsOnScheduleUpdate,
} from "../../lib/teaching-subjects.js";
import { extractTimetableEntriesWithAi } from "../../services/timetable-ai.js";

export function registerClassManagementRoutes(router: Router, ctx: ClassesRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;

  router.get("/classes", requireAuth(), attachPrincipal, async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;
    const payload = await listClassesForPrincipal(options.prisma, principal);
    res.status(200).json(success(payload));
  });

  async function resolveSemesterForBranch(
    collegeId: string,
    branchId: string | null,
    semesterNumber: number,
  ): Promise<{ branchId: string | null; semesterId: string | null }> {
    let resolvedBranchId = branchId;
    if (!resolvedBranchId) {
      const fallbackBranch = await options.prisma.branch.findFirst({
        where: { collegeId },
        orderBy: { name: "asc" },
        select: { id: true },
      });
      if (fallbackBranch) resolvedBranchId = fallbackBranch.id;
    }
    if (!resolvedBranchId) {
      return { branchId: null, semesterId: null };
    }
    const semCode = `SEM-${semesterNumber}`;
    const semName = `Sem ${semesterNumber}`;
    const existingSem = await options.prisma.semester.findFirst({
      where: { branchId: resolvedBranchId, code: semCode, isActive: true },
      select: { id: true },
    });
    if (existingSem) {
      return { branchId: resolvedBranchId, semesterId: existingSem.id };
    }
    const now = new Date();
    const endsAt = new Date(now);
    endsAt.setMonth(endsAt.getMonth() + 6);
    const createdSem = await options.prisma.semester.create({
      data: {
        branchId: resolvedBranchId,
        name: semName,
        code: semCode,
        academicYear: "",
        startsAt: now,
        endsAt,
        isActive: true,
      },
      select: { id: true },
    });
    return { branchId: resolvedBranchId, semesterId: createdSem.id };
  }

  router.post(
    "/classes",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: createClassSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "teacher") {
        throw new ForbiddenError("Only teachers can create a class.");
      }

      const { body } = validated<{ body: z.infer<typeof createClassSchema> }>(req);

      const college = await options.prisma.college.findUnique({
        where: { id: body.collegeId },
        select: { id: true },
      });
      if (!college) {
        throw new NotFoundError("Selected college not found");
      }
      if (body.branchId) {
        const branch = await options.prisma.branch.findUnique({
          where: { id: body.branchId },
          select: { id: true, collegeId: true },
        });
        if (!branch || branch.collegeId !== body.collegeId) {
          throw new BadRequestError("Selected branch does not belong to the chosen college");
        }
      }

      let resolvedBranchId = body.branchId ?? null;
      let resolvedSemesterId = body.semesterId ?? null;
      if (resolvedSemesterId) {
        const sem = await options.prisma.semester.findUnique({
          where: { id: resolvedSemesterId },
          select: { id: true, branchId: true },
        });
        if (!sem || (resolvedBranchId && sem.branchId !== resolvedBranchId)) {
          throw new BadRequestError("Selected semester does not belong to the chosen branch");
        }
        if (!resolvedBranchId) {
          resolvedBranchId = sem.branchId;
        }
      }
      if (!resolvedSemesterId && body.semesterNumber) {
        const resolved = await resolveSemesterForBranch(
          body.collegeId,
          resolvedBranchId,
          body.semesterNumber,
        );
        resolvedBranchId = resolved.branchId;
        resolvedSemesterId = resolved.semesterId;
      }

      const created = await options.prisma.$transaction(async (tx) => {
        const cls = await tx.classRoom.create({
          data: {
            name: body.name,
            description: body.description ?? null,
            logoUrl: body.logoUrl ?? null,
            collegeId: body.collegeId,
            branchId: resolvedBranchId,
            semesterId: resolvedSemesterId,
            teacherId: principal.userId,
            inviteCode: generateStudentInviteCode(),
            teacherInviteCode: generateTeacherInviteCode(),
            whoCanSendMessages: body.whoCanSendMessages ?? "everyone",
            whoCanEditInfo: body.whoCanEditInfo ?? "teachers_only",
            whoCanPostResources: body.whoCanPostResources ?? "everyone",
          },
        });

        await tx.classTeacher.create({
          data: {
            classId: cls.id,
            teacherId: principal.userId,
            role: "owner",
          },
        });

        if (body.branchId) {
          await tx.teacherApproval.upsert({
            where: {
              teacherId_branchId: { teacherId: principal.userId, branchId: body.branchId },
            },
            update: { status: "approved", decidedAt: new Date() },
            create: {
              teacherId: principal.userId,
              branchId: body.branchId,
              status: "approved",
              decidedAt: new Date(),
            },
          });
        }

        return cls;
      });

      res.status(201).json(
        success({
          id: created.id,
          name: created.name,
          studentInviteCode: created.inviteCode,
          teacherInviteCode: created.teacherInviteCode,
        }),
      );
    },
  );

  router.get(
    "/classes/:classId/capabilities",
    requireAuth(),
    attachPrincipal,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);
      const scope = await resolveNotesClassScope(options.prisma, principal);
      const clsInfo = scope.classesById.get(params.classId);
      if (!clsInfo) {
        throw new NotFoundError("Class not found");
      }
      res.status(200).json(
        success({
          classId: clsInfo.id,
          canUpload: canUploadToClassInfo(principal, clsInfo),
          whoCanPostResources: clsInfo.whoCanPostResources,
        }),
      );
    },
  );

  router.patch(
    "/classes/:classId",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: updateClassSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof updateClassSchema>;
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const teacherAuthorized =
        principal.role === "admin" ||
        (principal.role === "teacher" && isClassTeacher(cls, principal.userId));
      const crCanEditInfo =
        principal.role === "cr" &&
        cls.crId === principal.userId &&
        (cls.whoCanEditInfo === "teachers_cr" || cls.whoCanEditInfo === "everyone");

      if (body.scope === "personal" && body.name !== undefined) {
        let isMember = teacherAuthorized || cls.crId === principal.userId;
        if (!isMember) {
          const membership = await options.prisma.classMembership.findUnique({
            where: { classId_studentId: { classId: cls.id, studentId: principal.userId } },
            select: { status: true },
          });
          isMember = membership?.status === "active" || membership?.status === "approved";
        }
        if (!isMember) {
          throw new ForbiddenError("You must be a member of this class to rename it.");
        }
        const trimmedName = body.name.trim();
        if (trimmedName === cls.name.trim()) {
          await options.prisma.userClassAlias.deleteMany({
            where: { userId: principal.userId, classId: cls.id },
          });
          res.status(200).json(
            success({
              id: cls.id,
              name: cls.name,
              originalName: cls.name,
              personalAlias: null,
              scope: "personal",
            }),
          );
          return;
        }
        await options.prisma.userClassAlias.upsert({
          where: { userId_classId: { userId: principal.userId, classId: cls.id } },
          create: {
            userId: principal.userId,
            classId: cls.id,
            customName: trimmedName,
          },
          update: {
            customName: trimmedName,
          },
        });
        res.status(200).json(
          success({
            id: cls.id,
            name: trimmedName,
            originalName: cls.name,
            personalAlias: trimmedName,
            scope: "personal",
          }),
        );
        return;
      }

      let studentCanEditInfo = false;
      if (!teacherAuthorized && !crCanEditInfo && cls.whoCanEditInfo === "everyone") {
        const membership = await options.prisma.classMembership.findUnique({
          where: { classId_studentId: { classId: cls.id, studentId: principal.userId } },
          select: { status: true },
        });
        studentCanEditInfo = membership?.status === "active" || membership?.status === "approved";
      }

      if (!teacherAuthorized && !crCanEditInfo && !studentCanEditInfo) {
        throw new ForbiddenError("You do not have permission to edit this class.");
      }

      if (
        !teacherAuthorized &&
        (body.whoCanSendMessages !== undefined ||
          body.whoCanEditInfo !== undefined ||
          body.whoCanPostResources !== undefined ||
          body.branchId !== undefined ||
          body.semesterId !== undefined ||
          body.semesterNumber !== undefined)
      ) {
        throw new ForbiddenError(
          "Only a class teacher can change class permissions or academic scope.",
        );
      }

      let updatedBranchId: string | null | undefined =
        teacherAuthorized && body.branchId !== undefined ? body.branchId : undefined;
      let updatedSemesterId: string | null | undefined =
        teacherAuthorized && body.semesterId !== undefined ? body.semesterId : undefined;
      if (teacherAuthorized && updatedBranchId) {
        const branch = await options.prisma.branch.findUnique({
          where: { id: updatedBranchId },
          select: { id: true, collegeId: true },
        });
        if (!branch || branch.collegeId !== cls.collegeId) {
          throw new BadRequestError("Selected branch does not belong to the class's college");
        }
      }
      if (teacherAuthorized && updatedSemesterId) {
        const sem = await options.prisma.semester.findUnique({
          where: { id: updatedSemesterId },
          select: { id: true, branchId: true },
        });
        const effectiveBranchId = updatedBranchId !== undefined ? updatedBranchId : cls.branchId;
        if (!sem || (effectiveBranchId && sem.branchId !== effectiveBranchId)) {
          throw new BadRequestError("Selected semester does not belong to the class's branch");
        }
      }
      if (teacherAuthorized && body.semesterNumber !== undefined) {
        if (body.semesterNumber === null) {
          updatedSemesterId = null;
        } else {
          const resolved = await resolveSemesterForBranch(
            cls.collegeId,
            updatedBranchId ?? cls.branchId,
            body.semesterNumber,
          );
          if (updatedBranchId === undefined && resolved.branchId) {
            updatedBranchId = resolved.branchId;
          }
          updatedSemesterId = resolved.semesterId;
        }
      }

      const updated = await options.prisma.classRoom.update({
        where: { id: cls.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
          ...(updatedBranchId !== undefined ? { branchId: updatedBranchId } : {}),
          ...(updatedSemesterId !== undefined ? { semesterId: updatedSemesterId } : {}),
          ...(teacherAuthorized && body.whoCanSendMessages !== undefined
            ? { whoCanSendMessages: body.whoCanSendMessages }
            : {}),
          ...(teacherAuthorized && body.whoCanEditInfo !== undefined
            ? { whoCanEditInfo: body.whoCanEditInfo }
            : {}),
          ...(teacherAuthorized && body.whoCanPostResources !== undefined
            ? { whoCanPostResources: body.whoCanPostResources }
            : {}),
        },
      });

      res.status(200).json(success({ id: updated.id, name: updated.name }));
    },
  );

  router.delete(
    "/classes/:classId",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed =
        principal.role === "admin" ||
        (principal.role === "teacher" && isClassTeacher(cls, principal.userId));
      if (!allowed) {
        throw new ForbiddenError("Only a teacher of this class can delete it.");
      }

      await options.prisma.classRoom.delete({ where: { id: cls.id } });
      res.status(200).json(success({ deletedClassId: cls.id }));
    },
  );

  router.get(
    "/classes/:classId/qr",
    requireAuth(),
    attachPrincipal,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: {
          teachers: { select: { teacherId: true } },
          memberships: { where: { studentId: principal.userId }, select: { id: true } },
        },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const teacherCheck = principal.role === "admin" || isClassTeacher(cls, principal.userId);
      const isMember = cls.crId === principal.userId || cls.memberships.length > 0;
      if (!teacherCheck && !isMember) {
        throw new ForbiddenError("You do not belong to this class.");
      }

      const webOrigin = options.webOrigin.replace(/\/$/, "");
      const refSuffix =
        cls.crId === principal.userId || teacherCheck
          ? `?ref=${encodeURIComponent(principal.userId)}`
          : "";
      const studentInvitePath = `/join/${cls.inviteCode}${refSuffix}`;
      const studentQrDataUrl = await QRCode.toDataURL(`${webOrigin}${studentInvitePath}`, {
        width: 280,
        margin: 2,
      });

      const teacherInvitePath = teacherCheck ? `/join/${cls.teacherInviteCode}` : null;
      const teacherQrDataUrl = teacherInvitePath
        ? await QRCode.toDataURL(`${webOrigin}${teacherInvitePath}`, {
            width: 280,
            margin: 2,
          })
        : null;

      res.status(200).json(
        success({
          classId: cls.id,
          studentInviteCode: cls.inviteCode,
          studentInvitePath,
          studentQrDataUrl,
          teacherInviteCode: teacherCheck ? cls.teacherInviteCode : null,
          teacherInvitePath,
          teacherQrDataUrl,
        }),
      );
    },
  );

  router.post(
    "/classes/:classId/timetable-upload",
    requireAuth(),
    attachPrincipal,
    csrf,
    timetableUpload.single("file"),
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const isTeacher =
        principal.role === "admin" ||
        (principal.role === "teacher" && isClassTeacher(cls, principal.userId));
      const isClassCr = principal.role === "cr" && cls.crId === principal.userId;
      if (!isTeacher && !isClassCr) {
        throw new ForbiddenError(
          "Only a teacher or the appointed CR of this class can update its schedule.",
        );
      }

      const uploaded = req.file;
      if (!uploaded) {
        throw new BadRequestError("Please choose a schedule file (image, Word, PDF, or text).");
      }

      await enforceUserQuota(options.prisma, {
        scope: "ai_task",
        userId: principal.userId,
        maxPerDay: 60,
      });

      const previewOnly =
        String(req.query?.["preview"] ?? "") === "true" ||
        String((req.body as Record<string, unknown> | undefined)?.["previewOnly"] ?? "") === "true";

      const progress = createProgressResponder(req, res);
      try {
        const mime = uploaded.mimetype || "application/octet-stream";
        progress.sendStage("reading", "Reading data…");

        const extractedText = await extractUploadedScheduleText({
          buffer: uploaded.buffer,
          filename: uploaded.originalname,
          mimeType: mime,
          aiServiceUrl: options.aiServiceUrl,
        });

        let aiStarted = false;
        const aiExtracted = await extractTimetableEntriesWithAi({
          aiRouter: options.aiRouter,
          extractedText,
          imageBuffer: uploaded.buffer,
          mimeType: mime,
          filename: uploaded.originalname,
          onAiStart: () => {
            aiStarted = true;
            progress.sendStage("ai_thinking", "Analyzing & sorting schedule data…");
          },
        });
        if (!aiStarted && extractedText.trim().length > 0) {
          progress.sendStage("parsing", "Sorting & matching schedule periods…");
        }
        const entries =
          aiExtracted.entries.length > 0
            ? aiExtracted.entries
            : parseClassTimetableText(extractedText);
        const timings = deriveTimingsFromSchedule(entries, extractedText);

        const now = new Date();
        if (previewOnly) {
          progress.sendResult(
            200,
            success({
              classId: cls.id,
              sourceName: uploaded.originalname,
              updatedAt: now.toISOString(),
              entries,
              timings,
              aiPowered: aiExtracted.aiPowered,
              previewOnly: true,
            }),
          );
          return;
        }

        const updated = await options.prisma.classRoom.update({
          where: { id: cls.id },
          data: {
            timetableJson: entries as unknown as object,
            timetableTimings: timings as unknown as object,
            timetableSourceName: uploaded.originalname.slice(0, 180),
            timetableUpdatedAt: now,
          },
        });
        await syncClassTeacherSubjectsOnScheduleUpdate(options.prisma, cls.id, entries);

        progress.sendResult(
          200,
          success({
            classId: cls.id,
            sourceName: updated.timetableSourceName,
            updatedAt: now.toISOString(),
            entries,
            timings,
            aiPowered: aiExtracted.aiPowered,
            previewOnly: false,
          }),
        );
      } catch (err) {
        progress.sendError(err);
      }
    },
  );

  router.put(
    "/classes/:classId/timetable",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: updateTimetableEntriesSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof updateTimetableEntriesSchema>;
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const isTeacher =
        principal.role === "admin" ||
        (principal.role === "teacher" && isClassTeacher(cls, principal.userId));
      const isClassCr = principal.role === "cr" && cls.crId === principal.userId;
      if (!isTeacher && !isClassCr) {
        throw new ForbiddenError(
          "Only a teacher or the appointed CR of this class can update its schedule.",
        );
      }

      const normalized = body.entries.map((entry) => ({
        day: entry.day,
        timeSlot: entry.timeSlot,
        subject: entry.subject,
        room: entry.room ?? null,
        teacherName: entry.teacherName ?? null,
      }));
      const now = new Date();
      const sourceName =
        body.sourceName !== undefined
          ? body.sourceName
          : (cls.timetableSourceName ?? "Manual Edit");

      const timings =
        body.timings !== undefined ? body.timings : deriveTimingsFromSchedule(normalized);

      await options.prisma.classRoom.update({
        where: { id: cls.id },
        data: {
          timetableJson: normalized as unknown as object,
          ...(timings.length > 0 ? { timetableTimings: timings as unknown as object } : {}),
          timetableSourceName: sourceName,
          timetableUpdatedAt: now,
        },
      });
      await syncClassTeacherSubjectsOnScheduleUpdate(options.prisma, cls.id, normalized);

      res.status(200).json(
        success({
          classId: cls.id,
          sourceName,
          updatedAt: now.toISOString(),
          entries: normalized,
          timings,
        }),
      );
    },
  );

  router.post(
    "/classes/:classId/assign-cr",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({
      params: classParamSchema,
      body: z.object({ crId: z.string().uuid().nullable() }),
    }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: { crId: string | null };
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: { teachers: { select: { teacherId: true } } },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "teacher" && isClassTeacher(cls, principal.userId);
      if (!allowed) {
        throw new ForbiddenError("Only a teacher of this class can appoint or remove a CR.");
      }

      const [crRole, studentRole] = await Promise.all([
        options.prisma.role.findUniqueOrThrow({ where: { name: "cr" } }),
        options.prisma.role.findUniqueOrThrow({ where: { name: "student" } }),
      ]);

      await options.prisma.$transaction(async (tx) => {
        const previousCrId = cls.crId;

        if (body.crId) {
          const membership = await tx.classMembership.findFirst({
            where: {
              classId: cls.id,
              studentId: body.crId,
              status: { in: ["active", "approved"] },
            },
            include: {
              student: { include: { role: { select: { name: true } } } },
            },
          });
          if (!membership) {
            throw new ForbiddenError(
              "Only a student who is already a member of this class can be appointed as CR.",
            );
          }
          if (membership.student.role.name !== "student" && membership.student.role.name !== "cr") {
            throw new ForbiddenError("Only student accounts can be appointed as CR.");
          }

          if (membership.student.role.name === "student") {
            await tx.user.update({
              where: { id: membership.student.id },
              data: { roleId: crRole.id },
            });
          }

          await tx.notification.create({
            data: {
              userId: membership.student.id,
              type: "system",
              title: "Appointed as Class Representative (CR)",
              body: `Your teacher appointed you as CR for "${cls.name}".`,
              classId: cls.id,
            },
          });
        }

        await tx.classRoom.update({
          where: { id: cls.id },
          data: { crId: body.crId },
        });

        if (previousCrId && previousCrId !== body.crId) {
          const remainingCr = await tx.classRoom.count({ where: { crId: previousCrId } });
          if (remainingCr === 0) {
            const prevUser = await tx.user.findUnique({
              where: { id: previousCrId },
              include: { role: { select: { name: true } } },
            });
            if (prevUser?.role.name === "cr") {
              await tx.user.update({
                where: { id: previousCrId },
                data: { roleId: studentRole.id },
              });
            }
          }
        }
      });

      if (cls.crId) invalidateSessionCacheForUser(cls.crId);
      if (body.crId) invalidateSessionCacheForUser(body.crId);
      res.status(200).json(success({ classId: cls.id, crId: body.crId }));
    },
  );

  router.post(
    "/classes/:classId/request-cr",
    requireAuth(),
    attachPrincipal,
    csrf,
    async (_req, _res) => {
      throw new ForbiddenError(
        "Students cannot request the CR role. Only the class teacher can appoint a CR.",
      );
    },
  );

  router.post(
    "/classes/:classId/reminders",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: reminderSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof reminderSchema>;
      }>(req);

      const cls = await options.prisma.classRoom.findUnique({
        where: { id: params.classId },
        include: {
          teachers: { select: { teacherId: true } },
          memberships: {
            where: { status: { in: ["active", "approved"] } },
            select: { studentId: true },
            take: 2000,
          },
        },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed =
        principal.role === "admin" ||
        (principal.role === "teacher" && isClassTeacher(cls, principal.userId));
      if (!allowed) {
        throw new ForbiddenError("Only a teacher of this class can send class reminders.");
      }

      const now = new Date();
      const rawDate = body.scheduledFor ?? body.remindAt;
      const remindAt = rawDate ? new Date(rawDate) : now;
      if (Number.isNaN(remindAt.getTime())) {
        throw new BadRequestError("Invalid reminder time");
      }

      const sendNow = remindAt.getTime() <= now.getTime() + 60_000;
      const reminder = await options.prisma.scheduledReminder.create({
        data: {
          createdById: principal.userId,
          classId: cls.id,
          title: body.title,
          message: body.message ?? body.title,
          remindAt,
          dispatchedAt: sendNow ? now : null,
        },
      });

      if (sendNow && cls.memberships.length > 0) {
        await dispatchNotificationToUsers(
          options.prisma,
          options.pushAdapter ?? {
            async send() {
              return { delivered: false };
            },
          },
          {
            userIds: cls.memberships.map((m) => m.studentId),
            type: "teacher_instruction",
            title: body.title,
            body: body.message ?? body.title,
            branchId: cls.branchId ?? null,
            classId: cls.id,
          },
        );
      }

      res.status(201).json(
        success({
          id: reminder.id,
          scheduledFor: reminder.remindAt.toISOString(),
        }),
      );
    },
  );
}
