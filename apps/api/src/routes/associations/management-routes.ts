import type { Router } from "express";
import { z } from "zod";
import { success } from "@smartcampus/contracts";
import { requireAuth } from "../../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../../authz/authorize.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { validate, validated } from "../../lib/validation.js";
import { dispatchNotificationToUsers } from "../../services/notifications.js";
import {
  classParamSchema,
  createAssociationSchema,
  generateInviteCode,
  idParamSchema,
  parseClassTimetableText,
  reminderSchema,
  timetableUpload,
  updateAssociationSchema,
  updateClassSchema,
  type AssociationsRouteContext,
} from "./shared.js";

export function registerManagementRoutes(router: Router, ctx: AssociationsRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;
  router.get("/associations", requireAuth(), attachPrincipal, async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;
    const studentProfile =
      principal.role === "student"
        ? await options.prisma.studentProfile.findUnique({
            where: { userId: principal.userId },
            select: { collegeId: true, branchId: true },
          })
        : null;

    const effectiveCollegeIds = [
      ...new Set([
        ...principal.collegeIds,
        ...(studentProfile?.collegeId ? [studentProfile.collegeId] : []),
      ]),
    ];
    const effectiveBranchIds = [
      ...new Set([
        ...principal.branchIds,
        ...(studentProfile?.branchId ? [studentProfile.branchId] : []),
      ]),
    ];

    const where =
      principal.role === "admin"
        ? {}
        : principal.role === "hod"
          ? { hodId: principal.userId }
          : principal.role === "cr"
            ? {
                classes: {
                  some: {
                    OR: [
                      { crId: principal.userId },
                      { memberships: { some: { studentId: principal.userId } } },
                    ],
                  },
                },
              }
            : effectiveCollegeIds.length > 0
              ? { collegeId: { in: effectiveCollegeIds } }
              : {
                  classes: {
                    some: {
                      OR: [
                        { teacherId: principal.userId },
                        { memberships: { some: { studentId: principal.userId } } },
                      ],
                    },
                  },
                };

    const [associations, teachersRaw] = await Promise.all([
      options.prisma.association.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: {
          college: { select: { id: true, name: true, code: true } },
          hod: { select: { id: true, name: true, email: true } },
          classes: {
            orderBy: { createdAt: "asc" },
            include: {
              teacher: { select: { id: true, name: true, email: true, publicCode: true } },
              cr: { select: { id: true, name: true, email: true } },
              teacherRequests: {
                where: { status: "pending" },
                include: { teacher: { select: { id: true, name: true, email: true } } },
              },
              memberships: {
                select: {
                  id: true,
                  studentId: true,
                  status: true,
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
              _count: { select: { reminders: true } },
            },
          },
        },
      }),
      principal.role === "hod" || principal.role === "admin"
        ? options.prisma.user.findMany({
            where: { role: { name: { in: ["teacher", "hod"] } }, isActive: true },
            select: { id: true, name: true, email: true, publicCode: true },
            orderBy: { name: "asc" },
            take: 200,
          })
        : Promise.resolve([]),
    ]);

    const branchIds = [
      ...new Set(
        associations
          .flatMap((a) => a.classes.map((c) => c.branchId))
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const semesterIds = [
      ...new Set(
        associations
          .flatMap((a) => a.classes.map((c) => c.semesterId))
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const [branchesRaw, semestersRaw, fileCounts, eventCounts] = await Promise.all([
      branchIds.length > 0
        ? options.prisma.branch.findMany({
            where: { id: { in: branchIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      semesterIds.length > 0
        ? options.prisma.semester.findMany({
            where: { id: { in: semesterIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      branchIds.length > 0
        ? options.prisma.file.groupBy({
            by: ["branchId"],
            where: { branchId: { in: branchIds }, status: "accepted" },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      branchIds.length > 0
        ? options.prisma.event.groupBy({
            by: ["branchId"],
            where: { branchId: { in: branchIds }, status: "published" },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    const branchMap = new Map(branchesRaw.map((b) => [b.id, b.name]));
    const semesterMap = new Map(semestersRaw.map((s) => [s.id, s.name]));
    const fileMap = new Map(fileCounts.map((f) => [f.branchId, f._count._all]));
    const eventMap = new Map(eventCounts.map((e) => [e.branchId, e._count._all]));

    const teacherRequests: Array<{
      id: string;
      classId: string;
      className: string;
      associationName: string;
      teacherId: string;
      teacherName: string | null;
      teacherEmail: string;
      note: string | null;
      status: string;
      createdAt: string;
    }> = [];

    let totalClasses = 0;
    let totalStudents = 0;
    let totalFiles = 0;
    let totalEvents = 0;

    const canViewStats =
      principal.role === "admin" || principal.role === "hod" || principal.role === "teacher";

    const mapped = associations.map((a) => {
      const visibleClasses = a.classes
        .filter((c) => {
          if (principal.role === "admin" || principal.role === "hod") return true;
          if (principal.role === "teacher") {
            return c.teacherId === principal.userId || c.teacherId === null;
          }
          if (principal.role === "cr") {
            return (
              c.crId === principal.userId ||
              c.memberships.some((m) => m.studentId === principal.userId)
            );
          }
          const isMember = c.memberships.some((m) => m.studentId === principal.userId);
          const sameBranch =
            c.branchId === null ||
            effectiveBranchIds.length === 0 ||
            effectiveBranchIds.includes(c.branchId);
          return isMember || sameBranch;
        })
        .map((c) => {
          const activeStudents = c.memberships.filter((m) => m.status === "active").length;
          const pendingStudents = c.memberships.filter((m) => m.status === "pending").length;
          const myMembership = c.memberships.find((m) => m.studentId === principal.userId) ?? null;
          const fCount = c.branchId ? (fileMap.get(c.branchId) ?? 0) : 0;
          const eCount = c.branchId ? (eventMap.get(c.branchId) ?? 0) : 0;

          if (
            principal.role === "admin" ||
            (principal.role === "hod" && a.hodId === principal.userId)
          ) {
            for (const tr of c.teacherRequests) {
              teacherRequests.push({
                id: tr.id,
                classId: c.id,
                className: c.name,
                associationName: a.name,
                teacherId: tr.teacherId,
                teacherName: tr.teacher.name,
                teacherEmail: tr.teacher.email,
                note: null,
                status: tr.status,
                createdAt: tr.createdAt.toISOString(),
              });
            }
          }

          totalClasses += 1;
          totalStudents += activeStudents;
          totalFiles += fCount;
          totalEvents += eCount;

          return {
            id: c.id,
            associationId: c.id ? a.id : a.id,
            name: c.name,
            inviteCode: c.inviteCode,
            branchId: c.branchId,
            branchName: c.branchId ? (branchMap.get(c.branchId) ?? null) : null,
            semesterId: c.semesterId,
            semesterLabel: c.semesterId ? (semesterMap.get(c.semesterId) ?? null) : null,
            classTeacher: c.teacher
              ? {
                  id: c.teacher.id,
                  displayName: c.teacher.name,
                  email: c.teacher.email,
                  publicCode: c.teacher.publicCode,
                }
              : null,
            cr: c.cr
              ? {
                  id: c.cr.id,
                  displayName: c.cr.name,
                  email: c.cr.email,
                }
              : null,
            memberCount: canViewStats ? activeStudents : null,
            pendingMemberCount: canViewStats ? pendingStudents : null,
            pendingMembers:
              principal.role === "admin" ||
              (principal.role === "hod" && a.hodId === principal.userId) ||
              (principal.role === "teacher" && c.teacherId === principal.userId)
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
              .filter((m) => m.status === "active" && m.student.isProfilePublic)
              .map((m) => ({
                id: m.student.id,
                name: m.student.name,
                email: m.student.email,
                photoUrl: m.student.photoUrl,
              })),
            classMembers:
              principal.role === "admin" ||
              (principal.role === "hod" && a.hodId === principal.userId) ||
              (principal.role === "teacher" && c.teacherId === principal.userId)
                ? c.memberships
                    .filter((m) => m.status === "active")
                    .map((m) => ({
                      id: m.student.id,
                      name: m.student.name,
                      email: m.student.email,
                      isProfilePublic: m.student.isProfilePublic,
                    }))
                : [],
            fileCount: canViewStats ? fCount : null,
            eventCount: canViewStats ? eCount : null,
            myMembershipStatus: myMembership?.status ?? null,
            createdAt: c.createdAt.toISOString(),
            timetableEntries: Array.isArray(c.timetableJson) ? c.timetableJson : [],
            timetableSourceName: c.timetableSourceName,
            timetableUpdatedAt: c.timetableUpdatedAt?.toISOString() ?? null,
          };
        });

      return {
        id: a.id,
        name: a.name,
        collegeId: a.collegeId,
        collegeName: a.college.name,
        headTeacherId: a.hodId,
        headTeacherName: a.hod.name,
        createdByName: a.hod.name,
        createdAt: a.createdAt.toISOString(),
        classes: visibleClasses,
      };
    });

    res.status(200).json(
      success({
        associations: mapped,
        teacherRequests,
        teachers: teachersRaw.map((t) => ({
          id: t.id,
          displayName: t.name,
          email: t.email,
          publicCode: t.publicCode,
        })),
        summary: canViewStats
          ? {
              associationCount: mapped.length,
              classCount: totalClasses,
              totalStudents,
              totalFiles,
              totalEvents,
            }
          : null,
      }),
    );
  });

  router.post(
    "/associations",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: createAssociationSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "hod" && principal.role !== "admin") {
        throw new ForbiddenError(
          "Only an authorized Head Teacher (HOD) or Admin can create associations.",
        );
      }

      const { body } = validated<{ body: z.infer<typeof createAssociationSchema> }>(req);
      const created = await options.prisma.$transaction(async (tx) => {
        const assoc = await tx.association.create({
          data: {
            name: body.name,
            collegeId: body.collegeId,
            hodId: principal.userId,
          },
        });

        const classData = Array.from({ length: body.classCount }, (_, i) => {
          const customName = body.classNames?.[i]?.trim();
          return {
            associationId: assoc.id,
            collegeId: body.collegeId,
            branchId: body.branchId ?? null,
            semesterId: body.semesterId ?? null,
            name: customName && customName.length > 0 ? customName : `Class ${i + 1}`,
            inviteCode: generateInviteCode(),
          };
        });

        await tx.associationClass.createMany({ data: classData });
        return assoc;
      });

      res.status(201).json(success({ id: created.id, name: created.name }));
    },
  );

  router.patch(
    "/associations/:id",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: idParamSchema, body: updateAssociationSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "hod" && principal.role !== "admin") {
        throw new ForbiddenError("Only HOD or Admin can modify associations.");
      }
      const { params, body } = validated<{
        params: z.infer<typeof idParamSchema>;
        body: z.infer<typeof updateAssociationSchema>;
      }>(req);

      const assoc = await options.prisma.association.findUnique({ where: { id: params.id } });
      if (!assoc) throw new NotFoundError("Association not found");
      if (principal.role !== "admin" && assoc.hodId !== principal.userId) {
        throw new ForbiddenError("Cannot modify another HOD's association");
      }

      const updated = await options.prisma.association.update({
        where: { id: params.id },
        data: { name: body.name },
      });
      res.status(200).json(success({ id: updated.id, name: updated.name }));
    },
  );

  router.patch(
    "/associations/classes/:classId",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: updateClassSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "hod" && principal.role !== "admin") {
        throw new ForbiddenError("Only HOD or Admin can update classes or assign teachers.");
      }
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof updateClassSchema>;
      }>(req);

      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: { association: true },
      });
      if (!cls) throw new NotFoundError("Class not found");
      if (principal.role !== "admin" && cls.association.hodId !== principal.userId) {
        throw new ForbiddenError("Cannot modify another HOD's class");
      }

      const nextTeacherId =
        body.classTeacherId !== undefined ? body.classTeacherId : body.teacherId;

      const updated = await options.prisma.associationClass.update({
        where: { id: cls.id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.branchId !== undefined ? { branchId: body.branchId } : {}),
          ...(body.semesterId !== undefined ? { semesterId: body.semesterId } : {}),
          ...(nextTeacherId !== undefined ? { teacherId: nextTeacherId } : {}),
        },
      });
      res.status(200).json(success({ id: updated.id, name: updated.name }));
    },
  );

  router.post(
    "/associations/classes/:classId/timetable-upload",
    requireAuth(),
    attachPrincipal,
    csrf,
    timetableUpload.single("file"),
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: { association: true },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed =
        principal.role === "admin" ||
        (principal.role === "hod" && cls.association.hodId === principal.userId) ||
        (principal.role === "teacher" && cls.teacherId === principal.userId);
      if (!allowed) {
        throw new ForbiddenError(
          "Only the assigned class teacher, HOD, or admin can upload a timetable for this class.",
        );
      }

      const uploaded = req.file;
      if (!uploaded) {
        throw new BadRequestError("Please choose a timetable file (image, Word, PDF, or text).");
      }

      let extractedText = "";
      const mime = uploaded.mimetype || "application/octet-stream";
      const isPlainText =
        mime.startsWith("text/") || /\.(txt|csv|md|tsv|json)$/i.test(uploaded.originalname);

      if (isPlainText) {
        extractedText = uploaded.buffer.toString("utf8");
      } else {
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
        if (!extractedText.trim()) {
          extractedText = `Uploaded timetable file: ${uploaded.originalname} (${mime})`;
        }
      }

      const entries = parseClassTimetableText(extractedText);
      const now = new Date();
      const updated = await options.prisma.associationClass.update({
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
        }),
      );
    },
  );

  router.post(
    "/associations/classes/:classId/assign-cr",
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

      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: { association: true },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed = principal.role === "teacher" && cls.teacherId === principal.userId;
      if (!allowed) {
        throw new ForbiddenError("Only the assigned class teacher can assign or remove a CR.");
      }

      const [crRole, studentRole] = await Promise.all([
        options.prisma.role.findUniqueOrThrow({ where: { name: "cr" } }),
        options.prisma.role.findUniqueOrThrow({ where: { name: "student" } }),
      ]);

      await options.prisma.$transaction(async (tx) => {
        const previousCrId = cls.crId;
        await tx.associationClass.update({
          where: { id: cls.id },
          data: { crId: body.crId },
        });

        if (body.crId) {
          const target = await tx.user.findUnique({
            where: { id: body.crId },
            include: { role: { select: { name: true } } },
          });
          if (!target) throw new NotFoundError("Selected CR user not found");
          if (target.role.name === "student") {
            await tx.user.update({
              where: { id: target.id },
              data: { roleId: crRole.id },
            });
          }
          await tx.notification.create({
            data: {
              userId: target.id,
              type: "system",
              title: "Assigned as Class Representative (CR)",
              body: `You have been assigned as CR for "${cls.name}" under your class teacher.`,
            },
          });
        }

        if (previousCrId && previousCrId !== body.crId) {
          const remainingCr = await tx.associationClass.count({ where: { crId: previousCrId } });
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
    "/associations/classes/:classId/request-cr",
    requireAuth(),
    attachPrincipal,
    csrf,
    async (_req, _res) => {
      throw new ForbiddenError(
        "Students cannot request the CR role. Only the class teacher can assign a CR.",
      );
    },
  );

  router.post(
    "/associations/classes/:classId/reminders",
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

      const cls = await options.prisma.associationClass.findUnique({
        where: { id: params.classId },
        include: {
          association: true,
          memberships: { where: { status: "active" }, select: { studentId: true } },
        },
      });
      if (!cls) throw new NotFoundError("Class not found");

      const allowed =
        principal.role === "admin" ||
        (principal.role === "hod" && cls.association.hodId === principal.userId) ||
        (principal.role === "teacher" && cls.teacherId === principal.userId);
      if (!allowed) {
        throw new ForbiddenError("Only the class teacher, HOD, or Admin can send class reminders");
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
