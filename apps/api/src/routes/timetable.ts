import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { assertCanAccess } from "@smartcampus/auth";
import {
  success,
  type CurrentAndNextClassPayload,
  type MatchedClassTimetableDto,
  type TimetableCellDto,
} from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { BadRequestError, ConflictError, NotFoundError } from "../lib/errors.js";
import { extractUploadedScheduleText } from "../lib/extract-upload-text.js";
import { createProgressResponder } from "../lib/progress-stream.js";
import { deriveTimingsFromSchedule } from "../lib/teaching-subjects.js";
import { validate, validated } from "../lib/validation.js";
import {
  fetchSectionsAndEntriesForTeacher,
  fetchTeacherAssignments,
  findSameDayTimetableSlots,
  type TeacherAssignmentScope,
} from "../repositories/timetable-repository.js";
import type { AiRouterService } from "../services/ai-router.js";
import {
  autoArrangeTeacherTimetableWithAi,
  extractTimetableEntriesWithAi,
} from "../services/timetable-ai.js";
import {
  arrangeStudentSchedule,
  computeCanonicalPlanHash,
  type StudentArrangedSlotDto,
} from "../services/student-schedule-engine.js";
import {
  listVisibleTimetable,
  resolveCurrentAndNextClass,
  toTimetableCellDto,
} from "../services/timetable.js";
import {
  dispatchNotificationToUsers,
  NoopPushNotificationAdapter,
  resolveTargetStudentIds,
  type PushNotificationAdapter,
} from "../services/notifications.js";

export interface TimetableRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly aiRouter?: AiRouterService;
  readonly aiServiceUrl?: string;
  readonly now?: () => Date;
}

const teacherUploadMulter = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

const idParamSchema = z.object({ id: z.string().uuid() });

const listTimetableQuerySchema = z.object({
  sectionId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  dayOfWeek: z.coerce.number().int().min(1).max(7).optional(),
});

const nowQuerySchema = z.object({
  at: z.iso.datetime().optional(),
});

const createTimetableEntrySchema = z.object({
  sectionId: z.string().uuid(),
  subjectId: z.string().uuid(),
  teacherId: z.string().uuid().optional(),
  dayOfWeek: z.number().int().min(1).max(7),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  room: z.string().trim().min(1).max(64).optional(),
});

const updateTimetableEntrySchema = z.object({
  subjectId: z.string().uuid().optional(),
  teacherId: z.string().uuid().nullable().optional(),
  dayOfWeek: z.number().int().min(1).max(7).optional(),
  startsAt: z.iso.datetime().optional(),
  endsAt: z.iso.datetime().optional(),
  room: z.string().trim().min(1).max(64).nullable().optional(),
});

function timeOfDaySeconds(date: Date): number {
  return date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds();
}

function timesOverlap(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  const s1 = timeOfDaySeconds(aStart);
  const e1 = timeOfDaySeconds(aEnd);
  const s2 = timeOfDaySeconds(bStart);
  const e2 = timeOfDaySeconds(bEnd);
  return s1 < e2 && s2 < e1;
}

async function assertNoTimetableConflict(
  prisma: PrismaClient,
  params: {
    readonly excludeId?: string;
    readonly sectionId: string;
    readonly teacherId: string | null;
    readonly dayOfWeek: number;
    readonly startsAt: Date;
    readonly endsAt: Date;
  },
): Promise<void> {
  const sameDay = await findSameDayTimetableSlots(prisma, params);

  for (const existing of sameDay) {
    if (!timesOverlap(params.startsAt, params.endsAt, existing.startsAt, existing.endsAt)) {
      continue;
    }
    if (existing.sectionId === params.sectionId) {
      throw new ConflictError("Section already has a class scheduled in this time slot");
    }
    if (params.teacherId !== null && existing.teacherId === params.teacherId) {
      throw new ConflictError("Teacher already has a class scheduled in this time slot");
    }
  }
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function teacherClassLabel(a: TeacherAssignmentScope): string {
  const sectionLabel = a.sectionCode || a.sectionName;
  return `${a.branchCode} · ${a.semesterName} (${sectionLabel})`;
}

async function loadTeacherAssignments(
  prisma: PrismaClient,
  teacherId: string,
): Promise<TeacherAssignmentScope[]> {
  return fetchTeacherAssignments(prisma, teacherId);
}

/** Whether a manually entered class label refers to the assignment's class. */
function classLabelMatchesAssignment(classLabel: string, a: TeacherAssignmentScope): boolean {
  const label = normalizeToken(classLabel);
  const branch = normalizeToken(a.branchCode);
  const semester = normalizeToken(a.semesterName);
  const sectionTokens = [normalizeToken(a.sectionName), normalizeToken(a.sectionCode ?? "")].filter(
    (token) => token.length > 0,
  );
  if (branch.length > 0 && !label.includes(branch)) return false;
  if (semester.length > 0 && !label.includes(semester)) return false;
  const includesSection = sectionTokens.some((token) => label.includes(token));
  const labelIsOnlyClassParts = label.length <= branch.length + semester.length + 8;
  // When the label includes a section token it must match this assignment's section;
  // a shorter label (branch + semester only) is accepted for any of the teacher's sections.
  if (includesSection) return true;
  if (!labelIsOnlyClassParts && sectionTokens.length > 0) return false;
  return true;
}

function subjectMatchesAssignment(subject: string, a: TeacherAssignmentScope): boolean {
  const entered = normalizeToken(subject);
  if (entered.length === 0) return false;
  const name = normalizeToken(a.subjectName);
  const code = normalizeToken(a.subjectCode);
  const combined = `${name}${code}`;
  return (
    entered.includes(name) ||
    entered.includes(code) ||
    combined.includes(entered) ||
    name.includes(entered)
  );
}

export function createTimetableRouter(options: TimetableRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);
  const nowFn = options.now ?? (() => new Date());

  router.get(
    "/timetable",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    validate({ query: listTimetableQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { query } = validated<{ query: z.infer<typeof listTimetableQuerySchema> }>(req);

      const entries = await listVisibleTimetable(options.prisma, principal, {
        ...(query.sectionId === undefined ? {} : { sectionId: query.sectionId }),
        ...(query.semesterId === undefined ? {} : { semesterId: query.semesterId }),
        ...(query.dayOfWeek === undefined ? {} : { dayOfWeek: query.dayOfWeek }),
      });

      if (principal.role !== "teacher") {
        const cells: TimetableCellDto[] = entries.map(toTimetableCellDto);
        const studentRow =
          principal.role === "student" || principal.role === "cr"
            ? await options.prisma.user.findUnique({
                where: { id: principal.userId },
                select: {
                  studentIncludeStudyBlocks: true,
                  studentScheduleVersion: true,
                  studentScheduleHash: true,
                  studentScheduleJson: true,
                },
              })
            : null;
        res.status(200).json(
          success({
            entries: cells,
            ...(studentRow
              ? {
                  studentSchedulePlan: Array.isArray(studentRow.studentScheduleJson)
                    ? studentRow.studentScheduleJson
                    : [],
                  studentScheduleVersion: studentRow.studentScheduleVersion,
                  studentScheduleHash: studentRow.studentScheduleHash,
                  studentIncludeStudyBlocks: studentRow.studentIncludeStudyBlocks,
                }
              : {}),
          }),
        );
        return;
      }

      // Teachers get one combined timetable across every class they teach,
      // restricted to the (subject, section) pairs they are assigned to —
      // never another teacher's subject in the same class.
      const assignments = (await loadTeacherAssignments(options.prisma, principal.userId)).filter(
        (a) => principal.branchIds.includes(a.branchId),
      );
      const assignmentPairs = new Set(assignments.map((a) => `${a.subjectId}|${a.sectionId}`));
      const ownEntries = entries.filter(
        (e) =>
          assignmentPairs.has(`${e.subjectId}|${e.sectionId}`) || e.teacherId === principal.userId,
      );
      const cells: TimetableCellDto[] = ownEntries.map(toTimetableCellDto);

      const matchedSectionIds = [
        ...new Set([...assignments.map((a) => a.sectionId), ...ownEntries.map((e) => e.sectionId)]),
      ];
      if (matchedSectionIds.length === 0) {
        res.status(200).json(success({ entries: cells, matchedClasses: [] }));
        return;
      }

      const { sections, entries: fullSectionEntries } = await fetchSectionsAndEntriesForTeacher(
        options.prisma,
        matchedSectionIds,
        query.dayOfWeek,
      );

      const sectionMap = new Map(sections.map((s) => [s.id, s]));
      const bySection = new Map<string, TimetableCellDto[]>();
      for (const row of fullSectionEntries) {
        // Only the teacher's own subject entries belonging to each class.
        if (
          !assignmentPairs.has(`${row.subjectId}|${row.sectionId}`) &&
          row.teacherId !== principal.userId
        ) {
          continue;
        }
        const list = bySection.get(row.sectionId) ?? [];
        list.push(toTimetableCellDto(row));
        bySection.set(row.sectionId, list);
      }

      const matchedClasses: MatchedClassTimetableDto[] = matchedSectionIds.map((secId) => {
        const sec = sectionMap.get(secId);
        return {
          classId: secId,
          className: sec
            ? `${sec.branch.code} · ${sec.semester.name} (${sec.code || sec.name})`
            : secId,
          sectionId: secId,
          cells: bySection.get(secId) ?? [],
        };
      });

      res.status(200).json(success({ entries: cells, matchedClasses }));
    },
  );

  router.get(
    "/timetable/now",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    validate({ query: nowQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { query } = validated<{ query: z.infer<typeof nowQuerySchema> }>(req);
      const at = query.at === undefined ? nowFn() : new Date(query.at);

      const entries = await listVisibleTimetable(options.prisma, principal);
      const resolved = resolveCurrentAndNextClass(entries, at);

      const payload: CurrentAndNextClassPayload = {
        currentClass:
          resolved.currentClass === null ? null : toTimetableCellDto(resolved.currentClass),
        nextClass: resolved.nextClass === null ? null : toTimetableCellDto(resolved.nextClass),
      };
      res.status(200).json(success(payload));
    },
  );

  router.post(
    "/timetable",
    requireCapability({ capability: "timetable.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ body: createTimetableEntrySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { body } = validated<{ body: z.infer<typeof createTimetableEntrySchema> }>(req);

      const startsAt = new Date(body.startsAt);
      const endsAt = new Date(body.endsAt);
      if (timeOfDaySeconds(startsAt) >= timeOfDaySeconds(endsAt)) {
        throw new BadRequestError("Schedule entry start time must be before end time");
      }

      const [section, subject] = await Promise.all([
        options.prisma.section.findUnique({
          where: { id: body.sectionId },
          include: { branch: { select: { collegeId: true } } },
        }),
        options.prisma.subject.findUnique({ where: { id: body.subjectId } }),
      ]);

      if (section === null || subject === null) {
        throw new NotFoundError("Section or subject not found");
      }
      if (section.branchId !== subject.branchId) {
        throw new BadRequestError("Section and subject must belong to the same branch");
      }

      assertCanAccess(principal, "timetable.manage", {
        branchId: section.branchId,
        collegeId: section.branch.collegeId,
      });

      if (body.teacherId !== undefined) {
        const teacher = await options.prisma.user.findUnique({
          where: { id: body.teacherId },
          select: { id: true },
        });
        if (teacher === null) throw new NotFoundError("Assigned teacher not found");
      }

      const created = await options.prisma.$transaction(async (tx) => {
        await assertNoTimetableConflict(tx as unknown as PrismaClient, {
          sectionId: section.id,
          teacherId: body.teacherId ?? null,
          dayOfWeek: body.dayOfWeek,
          startsAt,
          endsAt,
        });

        const entry = await tx.timetableEntry.create({
          data: {
            branchId: section.branchId,
            sectionId: section.id,
            subjectId: subject.id,
            teacherId: body.teacherId ?? null,
            semesterId: section.semesterId,
            dayOfWeek: body.dayOfWeek,
            startsAt,
            endsAt,
            ...(body.room === undefined ? {} : { room: body.room }),
          },
          select: {
            id: true,
            sectionId: true,
            subjectId: true,
            teacherId: true,
            semesterId: true,
            dayOfWeek: true,
            startsAt: true,
            endsAt: true,
            subject: {
              select: {
                id: true,
                name: true,
                code: true,
                colorSlot: { select: { slot: true, name: true, hexColor: true } },
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "create",
            entityType: "timetable_entry",
            entityId: entry.id,
            ipAddress: req.ip ?? null,
            metadata: { sectionId: entry.sectionId, subjectId: entry.subjectId },
          },
        });

        return entry;
      });

      res.status(201).json(success(toTimetableCellDto(created)));
    },
  );

  router.patch(
    "/timetable/:id",
    requireCapability({ capability: "timetable.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema, body: updateTimetableEntrySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof idParamSchema>;
        body: z.infer<typeof updateTimetableEntrySchema>;
      }>(req);

      const existing = await options.prisma.timetableEntry.findUnique({
        where: { id: params.id },
        include: { branch: { select: { collegeId: true } } },
      });
      if (existing === null) throw new NotFoundError("Schedule entry not found");

      assertCanAccess(principal, "timetable.manage", {
        branchId: existing.branchId,
        collegeId: existing.branch.collegeId,
      });

      if (body.subjectId !== undefined) {
        const subject = await options.prisma.subject.findUnique({
          where: { id: body.subjectId },
          select: { id: true, branchId: true },
        });
        if (subject === null) throw new NotFoundError("Subject not found");
        if (subject.branchId !== existing.branchId) {
          throw new BadRequestError("Subject must belong to the same branch as the section");
        }
      }

      if (body.teacherId !== undefined && body.teacherId !== null) {
        const teacher = await options.prisma.user.findUnique({
          where: { id: body.teacherId },
          select: { id: true },
        });
        if (teacher === null) throw new NotFoundError("Assigned teacher not found");
      }

      const nextStartsAt =
        body.startsAt === undefined ? existing.startsAt : new Date(body.startsAt);
      const nextEndsAt = body.endsAt === undefined ? existing.endsAt : new Date(body.endsAt);
      if (timeOfDaySeconds(nextStartsAt) >= timeOfDaySeconds(nextEndsAt)) {
        throw new BadRequestError("Schedule entry start time must be before end time");
      }

      const nextDay = body.dayOfWeek ?? existing.dayOfWeek;
      const nextTeacherId = body.teacherId === undefined ? existing.teacherId : body.teacherId;

      const updated = await options.prisma.$transaction(async (tx) => {
        await assertNoTimetableConflict(tx as unknown as PrismaClient, {
          excludeId: existing.id,
          sectionId: existing.sectionId,
          teacherId: nextTeacherId,
          dayOfWeek: nextDay,
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
        });

        const entry = await tx.timetableEntry.update({
          where: { id: existing.id },
          data: {
            ...(body.subjectId === undefined ? {} : { subjectId: body.subjectId }),
            ...(body.teacherId === undefined ? {} : { teacherId: body.teacherId }),
            ...(body.dayOfWeek === undefined ? {} : { dayOfWeek: body.dayOfWeek }),
            ...(body.startsAt === undefined ? {} : { startsAt: nextStartsAt }),
            ...(body.endsAt === undefined ? {} : { endsAt: nextEndsAt }),
            ...(body.room === undefined ? {} : { room: body.room }),
          },
          select: {
            id: true,
            sectionId: true,
            subjectId: true,
            teacherId: true,
            semesterId: true,
            dayOfWeek: true,
            startsAt: true,
            endsAt: true,
            subject: {
              select: {
                id: true,
                name: true,
                code: true,
                colorSlot: { select: { slot: true, name: true, hexColor: true } },
              },
            },
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "update",
            entityType: "timetable_entry",
            entityId: entry.id,
            ipAddress: req.ip ?? null,
            metadata: { sectionId: entry.sectionId, subjectId: entry.subjectId },
          },
        });

        return entry;
      });

      res.status(200).json(success(toTimetableCellDto(updated)));
    },
  );

  router.delete(
    "/timetable/:id",
    requireCapability({ capability: "timetable.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      const existing = await options.prisma.timetableEntry.findUnique({
        where: { id: params.id },
        include: { branch: { select: { collegeId: true } } },
      });
      if (existing === null) throw new NotFoundError("Schedule entry not found");

      assertCanAccess(principal, "timetable.manage", {
        branchId: existing.branchId,
        collegeId: existing.branch.collegeId,
      });

      await options.prisma.$transaction(async (tx) => {
        await tx.timetableEntry.delete({ where: { id: existing.id } });
        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "delete",
            entityType: "timetable_entry",
            entityId: existing.id,
            ipAddress: req.ip ?? null,
          },
        });
      });

      res.status(200).json(success({ deleted: true, id: existing.id }));
    },
  );

  const listVersionsQuerySchema = z.object({
    sectionId: z.string().uuid(),
  });

  router.get(
    "/timetable/versions",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    validate({ query: listVersionsQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { query: q } = validated<{ query: z.infer<typeof listVersionsQuerySchema> }>(req);
      const section = await options.prisma.section.findUnique({
        where: { id: q.sectionId },
        include: { branch: { select: { collegeId: true } } },
      });
      if (!section) throw new NotFoundError("Section not found");
      assertCanAccess(principal, "timetable.read", {
        branchId: section.branchId,
        collegeId: section.branch.collegeId,
        sectionId: section.id,
      });

      const versions = await options.prisma.timetableVersion.findMany({
        where: { sectionId: q.sectionId },
        orderBy: { version: "desc" },
        take: 25,
      });
      res.status(200).json(
        success({
          versions: versions.map((v) => ({
            id: v.id,
            branchId: v.branchId,
            sectionId: v.sectionId,
            semesterId: v.semesterId,
            version: v.version,
            sourceFileId: v.sourceFileId,
            status: v.status,
            notes: v.notes,
            createdById: v.createdById,
            createdAt: v.createdAt.toISOString(),
          })),
        }),
      );
    },
  );

  const createVersionSchema = z.object({
    sectionId: z.string().uuid(),
    sourceFileId: z.string().uuid().optional(),
    notes: z.string().trim().max(500).optional(),
    notifyStudents: z.boolean().default(true),
  });

  router.post(
    "/timetable/versions",
    requireCapability({ capability: "timetable.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ body: createVersionSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { body } = validated<{ body: z.infer<typeof createVersionSchema> }>(req);
      const section = await options.prisma.section.findUnique({
        where: { id: body.sectionId },
        include: { branch: { select: { collegeId: true } } },
      });
      if (!section) throw new NotFoundError("Section not found");
      assertCanAccess(principal, "timetable.manage", {
        branchId: section.branchId,
        collegeId: section.branch.collegeId,
      });

      if (body.sourceFileId) {
        const sourceFile = await options.prisma.file.findUnique({
          where: { id: body.sourceFileId },
          select: { id: true, branchId: true },
        });
        if (!sourceFile || (sourceFile.branchId !== null && sourceFile.branchId !== section.branchId)) {
          throw new BadRequestError("Source file does not belong to this section's branch");
        }
      }

      const created = await options.prisma
        .$transaction(async (tx) => {
          const latest = await tx.timetableVersion.findFirst({
            where: { sectionId: section.id },
            orderBy: { version: "desc" },
            select: { version: true },
          });
          const versionNum = (latest?.version ?? 0) + 1;

          return tx.timetableVersion.create({
            data: {
              branchId: section.branchId,
              sectionId: section.id,
              semesterId: section.semesterId,
              version: versionNum,
              sourceFileId: body.sourceFileId ?? null,
              status: "approved",
              notes: body.notes ?? null,
              createdById: principal.userId,
            },
          });
        })
        .catch((err: unknown) => {
          if (
            err &&
            typeof err === "object" &&
            "code" in err &&
            (err as { code?: string }).code === "P2002"
          ) {
            throw new ConflictError("Another timetable version was just published. Please retry.");
          }
          throw err;
        });
      const nextVersion = created.version;

      if (body.notifyStudents) {
        const studentIds = await resolveTargetStudentIds(options.prisma, {
          branchId: section.branchId,
          semesterId: section.semesterId,
          sectionId: section.id,
        });
        await dispatchNotificationToUsers(
          options.prisma,
          options.pushAdapter ?? new NoopPushNotificationAdapter(),
          {
            userIds: studentIds,
            type: "timetable_change",
            title: `Schedule updated (v${nextVersion})`,
            body: body.notes ?? `New schedule published for section ${section.name}.`,
            branchId: section.branchId,
            semesterId: section.semesterId,
            sectionId: section.id,
          },
        );
      }

      res.status(201).json(
        success({
          version: {
            id: created.id,
            branchId: created.branchId,
            sectionId: created.sectionId,
            semesterId: created.semesterId,
            version: created.version,
            sourceFileId: created.sourceFileId,
            status: created.status,
            notes: created.notes,
            createdById: created.createdById,
            createdAt: created.createdAt.toISOString(),
          },
        }),
      );
    },
  );

  const extractDraftSchema = z.object({
    sectionId: z.string().uuid(),
    rawText: z.string().trim().min(5).max(20000),
  });

  router.post(
    "/timetable/extract-draft",
    requireCapability({ capability: "timetable.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ body: extractDraftSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { body } = validated<{ body: z.infer<typeof extractDraftSchema> }>(req);
      const section = await options.prisma.section.findUnique({
        where: { id: body.sectionId },
        include: { branch: { select: { collegeId: true } } },
      });
      if (!section) throw new NotFoundError("Section not found");
      assertCanAccess(principal, "timetable.manage", {
        branchId: section.branchId,
        collegeId: section.branch.collegeId,
      });

      const subjects = await options.prisma.subject.findMany({
        where: { branchId: section.branchId },
        select: { id: true, code: true, name: true },
        take: 500,
      });

      const dayMap: Record<string, number> = {
        mon: 1,
        monday: 1,
        tue: 2,
        tuesday: 2,
        wed: 3,
        wednesday: 3,
        thu: 4,
        thursday: 4,
        fri: 5,
        friday: 5,
        sat: 6,
        saturday: 6,
        sun: 7,
        sunday: 7,
      };

      const candidates: Array<{
        dayOfWeek: number;
        startsAt: string;
        endsAt: string;
        subjectId: string | null;
        subjectLabel: string;
      }> = [];

      for (const rawLine of body.rawText.split(/\r?\n/)) {
        if (candidates.length >= 200) break;
        const line = rawLine.trim();
        if (!line || line.length > 500) continue;
        const match =
          /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|[1-7])[\s,|]+(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})[\s,|]+(.+)$/i.exec(
            line,
          );
        if (!match) continue;
        const dayToken = match[1]!.toLowerCase();
        const dayOfWeek = dayMap[dayToken] ?? Number(dayToken);
        const [sh, sm] = match[2]!.split(":").map(Number);
        const [eh, em] = match[3]!.split(":").map(Number);
        if (
          sh === undefined ||
          sm === undefined ||
          eh === undefined ||
          em === undefined ||
          sh < 0 ||
          sh > 23 ||
          eh < 0 ||
          eh > 23 ||
          sm < 0 ||
          sm > 59 ||
          em < 0 ||
          em > 59 ||
          sh * 60 + sm >= eh * 60 + em
        ) {
          continue;
        }
        const subjectLabel = match[4]!.trim();
        const subjectLower = subjectLabel.toLowerCase();
        const matchedSubject = subjects.find(
          (s) =>
            (s.code.trim().length > 0 && subjectLower.includes(s.code.toLowerCase())) ||
            (s.name.trim().length > 0 && subjectLower.includes(s.name.toLowerCase())),
        );
        const startIso = new Date(Date.UTC(2026, 0, 5 + (dayOfWeek - 1), sh, sm, 0)).toISOString();
        const endIso = new Date(Date.UTC(2026, 0, 5 + (dayOfWeek - 1), eh, em, 0)).toISOString();
        candidates.push({
          dayOfWeek,
          startsAt: startIso,
          endsAt: endIso,
          subjectId: matchedSubject?.id ?? null,
          subjectLabel: matchedSubject?.name ?? subjectLabel,
        });
      }

      res.status(200).json(success({ sectionId: section.id, candidates }));
    },
  );

  const teacherApplySchema = z.object({
    entries: z
      .array(
        z.object({
          day: z.string().trim().min(1).max(32),
          timeSlot: z.string().trim().min(1).max(32),
          classLabel: z.string().trim().min(1).max(160),
          subject: z.string().trim().min(1).max(160),
          room: z.string().trim().max(64).optional(),
        }),
      )
      .min(1)
      .max(100),
    classTimetables: z
      .array(
        z.object({
          classLabel: z.string().trim().min(1).max(160),
          entries: z.array(
            z.object({
              day: z.string().trim().min(1).max(32),
              timeSlot: z.string().trim().min(1).max(32),
              subject: z.string().trim().min(1).max(160),
            }),
          ),
        }),
      )
      .optional(),
  });

  router.post(
    "/timetable/teacher/apply",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    csrf,
    validate({ body: teacherApplySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "teacher") {
        throw new BadRequestError("Only teachers can apply a teaching schedule");
      }
      const { body } = validated<{ body: z.infer<typeof teacherApplySchema> }>(req);

      const dayNames = [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ];

      const normalize = normalizeToken;
      const teacherId = principal.userId;
      const assignments = (await loadTeacherAssignments(options.prisma, teacherId)).filter((a) =>
        principal.branchIds.includes(a.branchId),
      );
      const sectionIds = [...new Set(assignments.map((a) => a.sectionId))];

      const dbEntries =
        sectionIds.length === 0
          ? []
          : await options.prisma.timetableEntry.findMany({
              where: { sectionId: { in: sectionIds } },
              select: {
                id: true,
                sectionId: true,
                subjectId: true,
                semesterId: true,
                branchId: true,
                teacherId: true,
                dayOfWeek: true,
                startsAt: true,
                endsAt: true,
              },
            });

      const sameSlot = (
        startsAt: Date,
        endsAt: Date,
        startMinutes: number,
        endMinutes: number,
      ): boolean =>
        startsAt.getUTCHours() * 60 + startsAt.getUTCMinutes() === startMinutes &&
        endsAt.getUTCHours() * 60 + endsAt.getUTCMinutes() === endMinutes;

      const matchedClasses = new Set<string>();
      const unmatchedSlots: string[] = [];
      let matchedCount = 0;

      await options.prisma.$transaction(async (tx) => {
        for (const item of body.entries) {
          const itemDay = item.day.trim().toLowerCase();
          const dayIdx = dayNames.findIndex(
            (name) => name === itemDay || (itemDay.length >= 3 && name.startsWith(itemDay)),
          );
          const slotMatch = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(
            item.timeSlot.trim(),
          );
          if (dayIdx < 0 || slotMatch === null) {
            unmatchedSlots.push(`${item.day} ${item.timeSlot} (${item.classLabel})`);
            continue;
          }
          const sh = Number(slotMatch[1]);
          const sm = Number(slotMatch[2]);
          const eh = Number(slotMatch[3]);
          const em = Number(slotMatch[4]);
          if (
            sh < 0 ||
            sh > 23 ||
            eh < 0 ||
            eh > 23 ||
            sm < 0 ||
            sm > 59 ||
            em < 0 ||
            em > 59
          ) {
            unmatchedSlots.push(`${item.day} ${item.timeSlot} (${item.classLabel})`);
            continue;
          }
          const dayOfWeek = dayIdx + 1;
          const startMinutes = sh * 60 + sm;
          const endMinutes = eh * 60 + em;
          if (startMinutes >= endMinutes) {
            unmatchedSlots.push(`${item.day} ${item.timeSlot} (${item.classLabel})`);
            continue;
          }

          // Only classes/subjects the teacher is actually assigned to can be
          // added to their timetable.
          const matchingAssignments = assignments.filter(
            (a) =>
              classLabelMatchesAssignment(item.classLabel, a) &&
              subjectMatchesAssignment(item.subject, a),
          );

          let handled = false;
          for (const assignment of matchingAssignments) {
            const existing = dbEntries.find(
              (e) =>
                e.sectionId === assignment.sectionId &&
                e.subjectId === assignment.subjectId &&
                e.dayOfWeek === dayOfWeek &&
                sameSlot(e.startsAt, e.endsAt, startMinutes, endMinutes),
            );
            if (
              existing !== undefined &&
              existing.teacherId !== null &&
              existing.teacherId !== teacherId
            ) {
              // Another teacher already owns this period — do not steal it.
              continue;
            }
            if (existing !== undefined) {
              if (existing.teacherId === null) {
                await tx.timetableEntry.update({
                  where: { id: existing.id },
                  data: { teacherId },
                });
                existing.teacherId = teacherId;
              }
            } else {
              const startsAt = new Date(
                Date.UTC(2026, 0, 5 + (dayOfWeek - 1), sh, sm, 0),
              );
              const endsAt = new Date(
                Date.UTC(2026, 0, 5 + (dayOfWeek - 1), eh, em, 0),
              );
              const overlapsExisting = dbEntries.some(
                (e) =>
                  e.dayOfWeek === dayOfWeek &&
                  (e.sectionId === assignment.sectionId || e.teacherId === teacherId) &&
                  timesOverlap(startsAt, endsAt, e.startsAt, e.endsAt),
              );
              if (overlapsExisting) {
                continue;
              }
              const created = await tx.timetableEntry.create({
                data: {
                  branchId: assignment.branchId,
                  sectionId: assignment.sectionId,
                  subjectId: assignment.subjectId,
                  semesterId: assignment.semesterId,
                  teacherId,
                  dayOfWeek,
                  startsAt,
                  endsAt,
                  ...(item.room ? { room: item.room } : {}),
                },
                select: {
                  id: true,
                  sectionId: true,
                  subjectId: true,
                  semesterId: true,
                  branchId: true,
                  teacherId: true,
                  dayOfWeek: true,
                  startsAt: true,
                  endsAt: true,
                },
              });
              dbEntries.push(created);
            }
            matchedClasses.add(teacherClassLabel(assignment));
            matchedCount += 1;
            handled = true;
            break;
          }
          if (handled) continue;

          // Fallback: match against any class timetables supplied by the client
          // for reporting only (nothing is persisted for an unassigned class).
          const itemSubjNorm = normalize(item.subject);
          const itemClassNorm = normalize(item.classLabel);
          const localMatch = (body.classTimetables ?? []).find((ct) => {
            const ctNorm = normalize(ct.classLabel);
            if (!ctNorm.includes(itemClassNorm) && !itemClassNorm.includes(ctNorm)) {
              return false;
            }
            return ct.entries.some((ce) => {
              const ceDay = ce.day.trim().toLowerCase();
              const ceSlot = ce.timeSlot.replace(/\s+/g, "");
              const ceSubj = normalize(ce.subject);
              return (
                ceDay === itemDay &&
                ceSlot === item.timeSlot.replace(/\s+/g, "") &&
                (ceSubj.includes(itemSubjNorm) || itemSubjNorm.includes(ceSubj))
              );
            });
          });

          if (localMatch) {
            matchedClasses.add(localMatch.classLabel);
          } else {
            unmatchedSlots.push(`${item.day} ${item.timeSlot} (${item.classLabel})`);
          }
        }
      });

      const matched = matchedCount > 0;
      const classList = [...matchedClasses];

      res.status(200).json(
        success({
          matched,
          matchedCount,
          totalCount: body.entries.length,
          matchedClasses: classList,
          unmatchedSlots,
          message: matched
            ? `Teacher timetable updated (${matchedCount}/${body.entries.length} periods) across: ${classList.join(", ")}.`
            : "No periods matched your assigned classes and subjects. Please verify class, subject, and time.",
        }),
      );
    },
  );

  const autoArrangeSchema = z.object({
    previewOnly: z.boolean().default(true),
    currentEntries: z
      .array(
        z.object({
          day: z.string().trim().min(1).max(32),
          timeSlot: z.string().trim().min(1).max(40),
          classLabel: z.string().trim().min(1).max(160),
          subject: z.string().trim().min(1).max(160),
          room: z.string().trim().max(64).optional(),
        }),
      )
      .max(120)
      .optional(),
  });

  router.post(
    "/timetable/teacher/extract-upload",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    csrf,
    teacherUploadMulter.single("file"),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "teacher" && principal.role !== "cr" && principal.role !== "admin") {
        throw new BadRequestError("Only teachers or class CRs can upload schedules.");
      }
      const uploaded = req.file;
      if (!uploaded) {
        throw new BadRequestError("Please choose a schedule photo, PDF, or text file.");
      }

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
        const extracted = await extractTimetableEntriesWithAi({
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

        const timings = deriveTimingsFromSchedule(extracted.entries, extractedText);

        progress.sendResult(
          200,
          success({
            sourceName: uploaded.originalname,
            entries: extracted.entries,
            timings,
            aiPowered: extracted.aiPowered,
          }),
        );
      } catch (err) {
        progress.sendError(err);
      }
    },
  );

  router.post(
    "/timetable/teacher/auto-arrange",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    csrf,
    validate({ body: autoArrangeSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "teacher") {
        throw new BadRequestError("Only teachers can auto-arrange a teaching schedule");
      }
      const { body } = validated<{ body: z.infer<typeof autoArrangeSchema> }>(req);

      const [teacherUser, assignments, classrooms] = await Promise.all([
        options.prisma.user.findUnique({
          where: { id: principal.userId },
          select: {
            id: true,
            name: true,
            teachingSubjects: true,
            teachingClassIds: true,
            teachingClassesCustom: true,
            teachingClassSubjects: true,
          },
        }),
        loadTeacherAssignments(options.prisma, principal.userId),
        options.prisma.classRoom.findMany({
          where: {
            OR: [
              { teacherId: principal.userId },
              { teachers: { some: { teacherId: principal.userId } } },
              { crId: principal.userId },
              {
                memberships: {
                  some: { studentId: principal.userId, status: { in: ["active", "approved"] } },
                },
              },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 40,
          select: {
            id: true,
            name: true,
            branchId: true,
            semesterId: true,
            teacherId: true,
            timetableJson: true,
            branch: { select: { code: true } },
            teachers: { select: { teacherId: true } },
          },
        }),
      ]);

      const configuredSubjects = teacherUser?.teachingSubjects ?? [];
      if (configuredSubjects.length === 0) {
        res.status(200).json(
          success({
            arranged: false,
            needsConfiguration: true,
            aiPowered: false,
            matchedCount: 0,
            matchedClasses: [],
            conflictedSkipped: [],
            entries: [],
            summary: "Configure the subjects you teach in your Profile before auto-arranging.",
            previewOnly: body.previewOnly,
          }),
        );
        return;
      }

      const selectedClassrooms = teacherUser?.teachingClassesCustom
        ? classrooms.filter((cls) => teacherUser.teachingClassIds.includes(cls.id))
        : classrooms;

      if (selectedClassrooms.length === 0) {
        res.status(200).json(
          success({
            arranged: false,
            aiPowered: false,
            matchedCount: 0,
            matchedClasses: [],
            conflictedSkipped: [],
            entries: [],
            summary: teacherUser?.teachingClassesCustom
              ? "Select at least one class you teach in Profile before auto-arranging."
              : "Join at least one class with an uploaded schedule before auto-arranging.",
            previewOnly: body.previewOnly,
          }),
        );
        return;
      }

      const semIds = [
        ...new Set(
          selectedClassrooms
            .map((c) => c.semesterId)
            .filter((id): id is string => typeof id === "string"),
        ),
      ];
      const semRows =
        semIds.length > 0
          ? await options.prisma.semester.findMany({
              where: { id: { in: semIds } },
              select: { id: true, name: true },
            })
          : [];
      const semNameById = new Map(semRows.map((s) => [s.id, s.name]));

      const rawClassSubjectMap =
        teacherUser?.teachingClassSubjects &&
        typeof teacherUser.teachingClassSubjects === "object" &&
        !Array.isArray(teacherUser.teachingClassSubjects)
          ? (teacherUser.teachingClassSubjects as Record<string, unknown>)
          : {};
      const perClassSubjectSets = new Map<string, string[]>();
      for (const [cid, list] of Object.entries(rawClassSubjectMap)) {
        if (Array.isArray(list)) {
          const clean = list.filter(
            (s): s is string => typeof s === "string" && s.trim().length > 0,
          );
          if (clean.length > 0) perClassSubjectSets.set(cid, clean);
        }
      }

      const classInputs = selectedClassrooms.map((cls) => {
        const rawEntries = Array.isArray(cls.timetableJson) ? cls.timetableJson : [];
        const classSelectedSubjects = perClassSubjectSets.get(cls.id);
        const entries = rawEntries
          .filter((item) => item !== null && typeof item === "object" && !Array.isArray(item))
          .map((item) => {
            const rec = item as Record<string, unknown>;
            return {
              day: typeof rec["day"] === "string" ? rec["day"] : "Monday",
              timeSlot: typeof rec["timeSlot"] === "string" ? rec["timeSlot"] : "09:00-10:00",
              subject: typeof rec["subject"] === "string" ? rec["subject"] : "",
              room: typeof rec["room"] === "string" ? rec["room"] : null,
              teacherName: typeof rec["teacherName"] === "string" ? rec["teacherName"] : null,
            };
          })
          .filter((e) => {
            if (e.subject.trim().length === 0) return false;
            if (!classSelectedSubjects) return true;
            const normSubj = e.subject.toLowerCase().replace(/[^a-z0-9]/g, "");
            return classSelectedSubjects.some((sel) => {
              const normSel = sel.toLowerCase().replace(/[^a-z0-9]/g, "");
              return (
                normSubj === normSel || normSubj.includes(normSel) || normSel.includes(normSubj)
              );
            });
          });

        const isTeacherAssigned =
          cls.teacherId === principal.userId ||
          cls.teachers.some((t) => t.teacherId === principal.userId);

        return {
          classId: cls.id,
          className: cls.name,
          branchCode: cls.branch?.code ?? null,
          semesterLabel: cls.semesterId ? (semNameById.get(cls.semesterId) ?? null) : null,
          isTeacherAssigned,
          entries,
        };
      });

      const assignmentSummaries = assignments.map((a) => ({
        sectionId: a.sectionId,
        classLabel: teacherClassLabel(a),
        subjectName: a.subjectName,
        subjectCode: a.subjectCode,
      }));

      const progress = createProgressResponder(req, res);
      try {
        progress.sendStage("reading", "Loading joined class schedules…");
        const arranged = await autoArrangeTeacherTimetableWithAi({
          aiRouter: options.aiRouter,
          teacherName: teacherUser?.name ?? "Faculty",
          teachingSubjects: configuredSubjects,
          classes: classInputs,
          assignments: assignmentSummaries,
          onAiStart: () => {
            progress.sendStage("ai_thinking", "Analyzing & sorting class schedules…");
          },
          ...(body.currentEntries ? { currentDraftEntries: body.currentEntries } : {}),
        });

        progress.sendResult(
          200,
          success({
            arranged: arranged.entries.length > 0,
            aiPowered: arranged.aiPowered,
            matchedCount: arranged.entries.length,
            matchedClasses: arranged.matchedClasses,
            conflictedSkipped: arranged.conflictedSkipped,
            entries: arranged.entries,
            summary: arranged.summary,
            previewOnly: body.previewOnly,
          }),
        );
      } catch (err) {
        progress.sendError(err);
      }
    },
  );

  const studentAutoArrangeSchema = z.object({
    includeStudyBlocks: z.boolean().optional(),
    classPrefs: z
      .array(
        z.object({
          classId: z.string().uuid(),
          batch: z.string().trim().max(24).nullable(),
          electiveIds: z.array(z.string().trim().max(60)).max(20).optional(),
        }),
      )
      .max(40)
      .optional(),
    currentEntries: z
      .array(
        z.object({
          day: z.string().trim().min(1).max(32),
          timeSlot: z.string().trim().min(1).max(40),
          classLabel: z.string().trim().max(120).optional(),
          subject: z.string().trim().min(1).max(120),
          kind: z.string().trim().max(32).optional(),
        }),
      )
      .max(150)
      .optional(),
  });

  const studentCommitSchema = z.object({
    planHash: z.string().min(16).max(128),
    baseVersion: z.number().int().min(0),
    includeStudyBlocks: z.boolean().optional(),
    entries: z
      .array(
        z.object({
          day: z.string().trim().min(1).max(32),
          timeSlot: z.string().trim().min(1).max(40),
          classId: z.string().uuid().nullable(),
          classLabel: z.string().trim().min(1).max(120),
          subject: z.string().trim().min(1).max(120),
          room: z.string().trim().max(40).nullable(),
          kind: z.enum(["lecture", "lab", "tutorial", "elective", "activity", "study"]),
          batch: z.string().trim().max(24).nullable(),
          generated: z.boolean(),
        }),
      )
      .max(150),
  });

  router.post(
    "/timetable/student/auto-arrange",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    csrf,
    validate({ body: studentAutoArrangeSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "student" && principal.role !== "cr") {
        throw new BadRequestError("Student Auto Arrange is available for students and CRs.");
      }
      const { body } = validated<{ body: z.infer<typeof studentAutoArrangeSchema> }>(req);

      const now = nowFn();
      const [userRow, storedPrefs, classrooms, assignments, upcomingExams] = await Promise.all([
        options.prisma.user.findUnique({
          where: { id: principal.userId },
          select: {
            id: true,
            studentIncludeStudyBlocks: true,
            studentScheduleVersion: true,
          },
        }),
        options.prisma.studentSchedulePref.findMany({
          where: { userId: principal.userId },
        }),
        options.prisma.classRoom.findMany({
          where: {
            OR: [
              { crId: principal.userId },
              {
                memberships: {
                  some: { studentId: principal.userId, status: { in: ["active", "approved"] } },
                },
              },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 40,
          select: { id: true, name: true, timetableJson: true },
        }),
        options.prisma.assignment.findMany({
          where: {
            status: "active",
            dueAt: { gte: now },
            class: {
              OR: [
                { crId: principal.userId },
                {
                  memberships: {
                    some: { studentId: principal.userId, status: { in: ["active", "approved"] } },
                  },
                },
              ],
            },
          },
          orderBy: { dueAt: "asc" },
          take: 25,
          select: { id: true, title: true, dueAt: true, subject: { select: { name: true } } },
        }),
        options.prisma.event.findMany({
          where: {
            type: "exam",
            status: "published",
            startsAt: { gte: now },
            class: {
              OR: [
                { crId: principal.userId },
                {
                  memberships: {
                    some: { studentId: principal.userId, status: { in: ["active", "approved"] } },
                  },
                },
              ],
            },
          },
          orderBy: { startsAt: "asc" },
          take: 15,
          select: { id: true, title: true, startsAt: true, subject: { select: { name: true } } },
        }),
      ]);

      const joinedIds = new Set(classrooms.map((c) => c.id));
      const validClassPrefs = (body.classPrefs ?? []).filter((cp) => joinedIds.has(cp.classId));
      if (validClassPrefs.length > 0 || body.includeStudyBlocks !== undefined) {
        await options.prisma.$transaction([
          ...validClassPrefs.map((cp) =>
            options.prisma.studentSchedulePref.upsert({
              where: { userId_classId: { userId: principal.userId, classId: cp.classId } },
              create: {
                userId: principal.userId,
                classId: cp.classId,
                batch: cp.batch,
                electiveIds: cp.electiveIds ?? [],
              },
              update: {
                batch: cp.batch,
                ...(cp.electiveIds !== undefined ? { electiveIds: cp.electiveIds } : {}),
                version: { increment: 1 },
              },
            }),
          ),
          ...(body.includeStudyBlocks !== undefined
            ? [
                options.prisma.user.update({
                  where: { id: principal.userId },
                  data: { studentIncludeStudyBlocks: body.includeStudyBlocks },
                }),
              ]
            : []),
        ]);
      }

      const effectivePrefs =
        validClassPrefs.length > 0
          ? await options.prisma.studentSchedulePref.findMany({
              where: { userId: principal.userId },
            })
          : storedPrefs;

      const progress = createProgressResponder(req, res);
      try {
        progress.sendStage("reading", "Comparing your joined class schedules…");
        const classInputs = classrooms.map((cls) => {
          const rawEntries = Array.isArray(cls.timetableJson) ? cls.timetableJson : [];
          return {
            classId: cls.id,
            className: cls.name,
            entries: rawEntries
              .filter((x) => x !== null && typeof x === "object" && !Array.isArray(x))
              .map((x) => {
                const rec = x as Record<string, unknown>;
                return {
                  day: typeof rec["day"] === "string" ? rec["day"] : "Monday",
                  timeSlot: typeof rec["timeSlot"] === "string" ? rec["timeSlot"] : "09:00-10:00",
                  subject: typeof rec["subject"] === "string" ? rec["subject"] : "",
                  room: typeof rec["room"] === "string" ? rec["room"] : null,
                  teacherName: typeof rec["teacherName"] === "string" ? rec["teacherName"] : null,
                };
              })
              .filter((e) => e.subject.trim().length > 0),
          };
        });

        const includeStudy = body.includeStudyBlocks ?? userRow?.studentIncludeStudyBlocks ?? false;
        const tasks = [
          ...upcomingExams.map((e) => ({
            id: e.id,
            title: e.title,
            subject: e.subject?.name ?? null,
            kind: "exam" as const,
            dueAtIso: e.startsAt.toISOString(),
          })),
          ...assignments.map((a) => ({
            id: a.id,
            title: a.title,
            subject: a.subject?.name ?? null,
            kind: "assignment" as const,
            dueAtIso: a.dueAt.toISOString(),
          })),
        ];

        progress.sendStage("ai_thinking", "Analyzing & sorting batch conflicts…");
        const arranged = arrangeStudentSchedule({
          now,
          classes: classInputs,
          classPrefs: effectivePrefs.map((p) => ({
            classId: p.classId,
            batch: p.batch,
            electiveIds: p.electiveIds,
          })),
          includeStudyBlocks: includeStudy,
          tasks,
          ...(body.currentEntries
            ? {
                currentEntries: body.currentEntries.map((ce) => ({
                  day: ce.day,
                  timeSlot: ce.timeSlot,
                  subject: ce.subject,
                  ...(ce.classLabel !== undefined ? { classLabel: ce.classLabel } : {}),
                  ...(ce.kind !== undefined ? { kind: ce.kind } : {}),
                })),
              }
            : {}),
        });

        progress.sendResult(
          200,
          success({
            arranged: arranged.arranged,
            needsInput: arranged.needsInput,
            entries: arranged.entries,
            hardConflicts: arranged.hardConflicts,
            diff: arranged.diff,
            planHash: arranged.planHash,
            baseVersion: userRow?.studentScheduleVersion ?? 0,
            includeStudyBlocks: includeStudy,
            matchedClasses: arranged.matchedClasses,
            summary: arranged.summary,
          }),
        );
      } catch (err) {
        progress.sendError(err);
      }
    },
  );

  router.post(
    "/timetable/student/commit",
    requireCapability({ capability: "timetable.read", resolvePrincipal: resolve }),
    csrf,
    validate({ body: studentCommitSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "student" && principal.role !== "cr") {
        throw new BadRequestError("Only students and CRs can commit a student schedule plan.");
      }
      const { body } = validated<{ body: z.infer<typeof studentCommitSchema> }>(req);
      const computedHash = computeCanonicalPlanHash(body.entries as StudentArrangedSlotDto[]);
      if (computedHash !== body.planHash) {
        throw new BadRequestError("Schedule plan hash mismatch. Please re-run Auto Arrange.");
      }

      const nextVersion = await options.prisma.$transaction(async (tx) => {
        const result = await tx.user.updateMany({
          where: {
            id: principal.userId,
            studentScheduleVersion: body.baseVersion,
          },
          data: {
            studentScheduleVersion: { increment: 1 },
            studentScheduleHash: computedHash,
            studentScheduleJson: body.entries as unknown as object[],
            ...(body.includeStudyBlocks !== undefined
              ? { studentIncludeStudyBlocks: body.includeStudyBlocks }
              : {}),
          },
        });
        if (result.count === 0) {
          throw new ConflictError(
            "Schedule was updated elsewhere. Refresh and run Auto Arrange again.",
          );
        }
        return body.baseVersion + 1;
      });

      res.status(200).json(
        success({
          savedCount: body.entries.length,
          version: nextVersion,
          planHash: computedHash,
        }),
      );
    },
  );

  return router;
}
