import type { Router } from "express";
import QRCode from "qrcode";
import { z } from "zod";
import type {
  ClassRoomDto,
  WhoCanEditInfo,
  WhoCanPostResources,
  WhoCanSendMessages,
} from "@smartcampus/contracts";
import { type AuthenticatedRequest } from "../../authz/authorize.js";
import { requireAuth } from "../../auth/session-middleware.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { success } from "@smartcampus/contracts";
import { validate, validated } from "../../lib/validation.js";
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
import { extractTimetableEntriesWithAi } from "../../services/timetable-ai.js";

export function registerClassManagementRoutes(router: Router, ctx: ClassesRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;

  router.get("/classes", requireAuth(), attachPrincipal, async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;

    const whereClause =
      principal.role === "admin"
        ? {}
        : principal.role === "teacher"
          ? {
              OR: [
                { teacherId: principal.userId },
                { teachers: { some: { teacherId: principal.userId } } },
              ],
            }
          : {
              OR: [
                { crId: principal.userId },
                { memberships: { some: { studentId: principal.userId } } },
              ],
            };

    const [classRows, teachersRaw] = await Promise.all([
      options.prisma.classRoom.findMany({
        where: whereClause,
        orderBy: { createdAt: "desc" },
        include: {
          college: { select: { id: true, name: true } },
          branch: { select: { id: true, name: true } },
          teacher: { select: { id: true, name: true, email: true, publicCode: true } },
          teachers: {
            orderBy: { joinedAt: "asc" },
            include: {
              teacher: { select: { id: true, name: true, email: true, publicCode: true } },
            },
          },
          cr: { select: { id: true, name: true, email: true } },
          memberships: {
            include: {
              student: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  photoUrl: true,
                  isProfilePublic: true,
                },
              },
            },
          },
        },
      }),
      principal.role === "admin" || principal.role === "teacher"
        ? options.prisma.user.findMany({
            where: { role: { name: "teacher" }, isActive: true, accountStatus: "active" },
            select: { id: true, name: true, email: true, publicCode: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
    ]);

    const semesterIds = [
      ...new Set(
        classRows.map((c) => c.semesterId).filter((id): id is string => typeof id === "string"),
      ),
    ];
    const classIds = classRows.map((c) => c.id);

    const [semestersRaw, fileCounts, eventCounts] = await Promise.all([
      semesterIds.length > 0
        ? options.prisma.semester.findMany({
            where: { id: { in: semesterIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      classIds.length > 0
        ? options.prisma.file.groupBy({
            by: ["classId"],
            where: { classId: { in: classIds }, status: "accepted" },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      classIds.length > 0
        ? options.prisma.event.groupBy({
            by: ["classId"],
            where: { classId: { in: classIds }, status: "published" },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    const semesterMap = new Map(semestersRaw.map((s) => [s.id, s.name]));
    const fileMap = new Map(
      fileCounts
        .filter((f): f is typeof f & { classId: string } => typeof f.classId === "string")
        .map((f) => [f.classId, f._count._all]),
    );
    const eventMap = new Map(
      eventCounts
        .filter((e): e is typeof e & { classId: string } => typeof e.classId === "string")
        .map((e) => [e.classId, e._count._all]),
    );

    const canViewStats = principal.role === "admin" || principal.role === "teacher";
    let totalStudents = 0;
    let totalFiles = 0;
    let totalEvents = 0;

    const classes: ClassRoomDto[] = classRows.map((c) => {
      const teacherCheck = isClassTeacher(c, principal.userId);
      const canManageClass = principal.role === "admin" || teacherCheck;
      const activeStudents = c.memberships.filter(
        (m) => m.status === "active" || m.status === "approved",
      ).length;
      const pendingStudents = c.memberships.filter((m) => m.status === "pending").length;
      const myMembership = c.memberships.find((m) => m.studentId === principal.userId) ?? null;
      const fCount = fileMap.get(c.id) ?? 0;
      const eCount = eventMap.get(c.id) ?? 0;

      totalStudents += activeStudents;
      totalFiles += fCount;
      totalEvents += eCount;

      const mergedTeachers = c.teachers.map((ct) => ({
        id: ct.teacher.id,
        displayName: ct.teacher.name,
        email: ct.teacher.email,
        publicCode: ct.teacher.publicCode,
        isOwner: ct.role === "owner" || c.teacherId === ct.teacher.id,
      }));
      if (c.teacher && !mergedTeachers.some((t) => t.id === c.teacher!.id)) {
        mergedTeachers.unshift({
          id: c.teacher.id,
          displayName: c.teacher.name,
          email: c.teacher.email,
          publicCode: c.teacher.publicCode,
          isOwner: true,
        });
      }

      return {
        id: c.id,
        name: c.name,
        description: c.description ?? null,
        logoUrl: c.logoUrl ?? null,
        collegeId: c.collegeId,
        collegeName: c.college?.name ?? null,
        branchId: c.branchId,
        branchName: c.branch?.name ?? null,
        semesterId: c.semesterId,
        semesterLabel: c.semesterId ? (semesterMap.get(c.semesterId) ?? null) : null,
        studentInviteCode: c.inviteCode,
        teacherInviteCode: canManageClass ? c.teacherInviteCode : null,
        permissions: {
          whoCanSendMessages: c.whoCanSendMessages as WhoCanSendMessages,
          whoCanEditInfo: c.whoCanEditInfo as WhoCanEditInfo,
          whoCanPostResources: c.whoCanPostResources as WhoCanPostResources,
        },
        classTeacher: c.teacher
          ? {
              id: c.teacher.id,
              displayName: c.teacher.name,
              email: c.teacher.email,
              publicCode: c.teacher.publicCode,
              isOwner: true,
            }
          : (mergedTeachers[0] ?? null),
        teachers: mergedTeachers,
        cr: c.cr
          ? {
              id: c.cr.id,
              displayName: c.cr.name,
              email: c.cr.email,
            }
          : null,
        memberCount: canViewStats ? activeStudents : activeStudents,
        pendingMemberCount: canManageClass ? pendingStudents : null,
        pendingMembers: canManageClass
          ? c.memberships
              .filter((m) => m.status === "pending")
              .map((m) => ({
                id: m.id,
                studentId: m.studentId,
                studentName: m.student.name,
                studentEmail: m.student.email,
              }))
          : [],
        publicMembers: c.memberships
          .filter(
            (m) => (m.status === "active" || m.status === "approved") && m.student.isProfilePublic,
          )
          .map((m) => ({
            id: m.student.id,
            name: m.student.name,
            email: m.student.email,
            photoUrl: m.student.photoUrl,
          })),
        classMembers: canManageClass
          ? c.memberships
              .filter((m) => m.status === "active" || m.status === "approved")
              .map((m) => ({
                id: m.student.id,
                name: m.student.name,
                email: m.student.email,
                isProfilePublic: m.student.isProfilePublic,
                photoUrl: m.student.photoUrl,
                isCr: c.crId === m.student.id,
              }))
          : [],
        fileCount: fCount,
        eventCount: eCount,
        myMembershipStatus: myMembership?.status ?? null,
        isTeacherInClass: teacherCheck,
        isCrInClass: c.crId === principal.userId,
        createdAt: c.createdAt.toISOString(),
        timetableEntries: Array.isArray(c.timetableJson)
          ? (c.timetableJson as unknown as ClassRoomDto["timetableEntries"])
          : [],
        timetableSourceName: c.timetableSourceName,
        timetableUpdatedAt: c.timetableUpdatedAt?.toISOString() ?? null,
      };
    });

    res.status(200).json(
      success({
        classes,
        teachers: teachersRaw.map((t) => ({
          id: t.id,
          displayName: t.name,
          email: t.email,
          publicCode: t.publicCode,
        })),
        summary: {
          classCount: classes.length,
          totalStudents,
          totalFiles,
          totalEvents,
        },
      }),
    );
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
    const semName = `Semester ${semesterNumber}`;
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
        academicYear: "2026-2027",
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

      const previewOnly =
        String(req.query?.["preview"] ?? "") === "true" ||
        String((req.body as Record<string, unknown> | undefined)?.["previewOnly"] ?? "") === "true";

      let extractedText = "";
      const mime = uploaded.mimetype || "application/octet-stream";
      const isPlainText =
        mime.startsWith("text/") || /\.(txt|csv|md|tsv|json)$/i.test(uploaded.originalname);

      if (isPlainText) {
        extractedText = uploaded.buffer.toString("utf8");
      } else if (!mime.startsWith("image/")) {
        const aiBase =
          options.aiServiceUrl ?? process.env["AI_SERVICE_URL"] ?? "http://127.0.0.1:8000";
        try {
          const aiHeaders: Record<string, string> = { "Content-Type": "application/json" };
          const aiToken = process.env["AI_INTERNAL_TOKEN"];
          if (aiToken) {
            aiHeaders["X-Internal-Token"] = aiToken;
          }
          const aiRes = await fetch(`${aiBase}/extract-text`, {
            method: "POST",
            headers: aiHeaders,
            body: JSON.stringify({
              filename: uploaded.originalname,
              mime_type: mime,
              content_base64: uploaded.buffer.toString("base64"),
            }),
          });
          if (aiRes.ok) {
            const data = (await aiRes.json()) as { text?: string };
            extractedText = data.text ?? "";
          }
        } catch {
          // Fallback below if AI service is unavailable
        }
      }

      const aiExtracted = await extractTimetableEntriesWithAi({
        aiRouter: options.aiRouter,
        extractedText,
        imageBuffer: uploaded.buffer,
        mimeType: mime,
        filename: uploaded.originalname,
      });
      const entries =
        aiExtracted.entries.length > 0
          ? aiExtracted.entries
          : parseClassTimetableText(extractedText);

      const now = new Date();
      if (previewOnly) {
        res.status(200).json(
          success({
            classId: cls.id,
            sourceName: uploaded.originalname,
            updatedAt: now.toISOString(),
            entries,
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
          timetableSourceName: uploaded.originalname,
          timetableUpdatedAt: now,
        },
      });

      res.status(200).json(
        success({
          classId: cls.id,
          sourceName: updated.timetableSourceName,
          updatedAt: now.toISOString(),
          entries,
          aiPowered: aiExtracted.aiPowered,
          previewOnly: false,
        }),
      );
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

      await options.prisma.classRoom.update({
        where: { id: cls.id },
        data: {
          timetableJson: normalized as unknown as object,
          timetableSourceName: sourceName,
          timetableUpdatedAt: now,
        },
      });

      res.status(200).json(
        success({
          classId: cls.id,
          sourceName,
          updatedAt: now.toISOString(),
          entries: normalized,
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
