import { Router } from "express";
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
import { validate, validated } from "../lib/validation.js";
import {
  listVisibleTimetable,
  resolveCurrentAndNextClass,
  TIMETABLE_SELECT,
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
  readonly now?: () => Date;
}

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
  const sameDay = await prisma.timetableEntry.findMany({
    where: {
      dayOfWeek: params.dayOfWeek,
      ...(params.excludeId === undefined ? {} : { id: { not: params.excludeId } }),
      OR: [
        { sectionId: params.sectionId },
        ...(params.teacherId === null ? [] : [{ teacherId: params.teacherId }]),
      ],
    },
    select: {
      id: true,
      sectionId: true,
      teacherId: true,
      startsAt: true,
      endsAt: true,
    },
  });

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

      const cells: TimetableCellDto[] = entries.map(toTimetableCellDto);
      if (principal.role !== "teacher") {
        res.status(200).json(success({ entries: cells }));
        return;
      }

      const matchedSectionIds = [
        ...new Set([...entries.map((e) => e.sectionId), ...principal.sectionIds]),
      ];
      if (matchedSectionIds.length === 0) {
        res.status(200).json(success({ entries: cells, matchedClasses: [] }));
        return;
      }

      const [sections, fullSectionEntries] = await Promise.all([
        options.prisma.section.findMany({
          where: { id: { in: matchedSectionIds } },
          select: { id: true, name: true, code: true },
        }),
        options.prisma.timetableEntry.findMany({
          where: {
            sectionId: { in: matchedSectionIds },
            ...(query.dayOfWeek === undefined ? {} : { dayOfWeek: query.dayOfWeek }),
          },
          orderBy: [{ dayOfWeek: "asc" }, { startsAt: "asc" }],
          select: TIMETABLE_SELECT,
        }),
      ]);

      const sectionMap = new Map(sections.map((s) => [s.id, s]));
      const bySection = new Map<string, TimetableCellDto[]>();
      for (const row of fullSectionEntries) {
        const list = bySection.get(row.sectionId) ?? [];
        list.push(toTimetableCellDto(row));
        bySection.set(row.sectionId, list);
      }

      const matchedClasses: MatchedClassTimetableDto[] = matchedSectionIds.map((secId) => {
        const sec = sectionMap.get(secId);
        return {
          classId: secId,
          className: sec ? (sec.code ? `${sec.name} (${sec.code})` : sec.name) : secId,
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
        throw new BadRequestError("Timetable entry start time must be before end time");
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

      await assertNoTimetableConflict(options.prisma, {
        sectionId: section.id,
        teacherId: body.teacherId ?? null,
        dayOfWeek: body.dayOfWeek,
        startsAt,
        endsAt,
      });

      const created = await options.prisma.$transaction(async (tx) => {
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
      if (existing === null) throw new NotFoundError("Timetable entry not found");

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
        throw new BadRequestError("Timetable entry start time must be before end time");
      }

      const nextDay = body.dayOfWeek ?? existing.dayOfWeek;
      const nextTeacherId = body.teacherId === undefined ? existing.teacherId : body.teacherId;

      await assertNoTimetableConflict(options.prisma, {
        excludeId: existing.id,
        sectionId: existing.sectionId,
        teacherId: nextTeacherId,
        dayOfWeek: nextDay,
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
      });

      const updated = await options.prisma.timetableEntry.update({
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
      if (existing === null) throw new NotFoundError("Timetable entry not found");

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

      const latest = await options.prisma.timetableVersion.findFirst({
        where: { sectionId: section.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const nextVersion = (latest?.version ?? 0) + 1;

      const created = await options.prisma.timetableVersion.create({
        data: {
          branchId: section.branchId,
          sectionId: section.id,
          semesterId: section.semesterId,
          version: nextVersion,
          sourceFileId: body.sourceFileId ?? null,
          status: "approved",
          notes: body.notes ?? null,
          createdById: principal.userId,
        },
      });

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
            title: `Timetable updated (v${nextVersion})`,
            body: body.notes ?? `New timetable published for section ${section.name}.`,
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
        const line = rawLine.trim();
        if (!line) continue;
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
        const matchedSubject = subjects.find(
          (s) =>
            subjectLabel.toLowerCase().includes(s.code.toLowerCase()) ||
            subjectLabel.toLowerCase().includes(s.name.toLowerCase()),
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
      if (principal.role !== "teacher" && principal.role !== "admin" && principal.role !== "hod") {
        throw new BadRequestError("Only teachers can apply a teaching timetable");
      }
      const { body } = validated<{ body: z.infer<typeof teacherApplySchema> }>(req);

      const collegeIds = [...principal.collegeIds];
      const branchIds = [...principal.branchIds];

      const dbEntries = await options.prisma.timetableEntry.findMany({
        where: {
          ...(collegeIds.length > 0
            ? { branch: { collegeId: { in: collegeIds } } }
            : branchIds.length > 0
              ? { branchId: { in: branchIds } }
              : {}),
        },
        include: {
          branch: { select: { code: true, name: true } },
          semester: { select: { name: true, academicYear: true } },
          section: { select: { name: true } },
          subject: { select: { code: true, name: true } },
        },
      });

      const dayNames = [
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
      ];

      const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

      const matchedClasses = new Set<string>();
      const unmatchedSlots: string[] = [];
      const matchedEntryIdsToGrant: string[] = [];

      for (const item of body.entries) {
        const itemDay = item.day.trim().toLowerCase();
        const itemSlot = item.timeSlot.replace(/\s+/g, "");
        const itemSubjNorm = normalize(item.subject);
        const itemClassNorm = normalize(item.classLabel);

        const dbMatch = dbEntries.find((db) => {
          const dbDay = dayNames[db.dayOfWeek - 1] ?? "";
          if (dbDay !== itemDay) return false;
          const sH = String(db.startsAt.getUTCHours()).padStart(2, "0");
          const sM = String(db.startsAt.getUTCMinutes()).padStart(2, "0");
          const eH = String(db.endsAt.getUTCHours()).padStart(2, "0");
          const eM = String(db.endsAt.getUTCMinutes()).padStart(2, "0");
          const dbSlot = `${sH}:${sM}-${eH}:${eM}`;
          if (dbSlot !== itemSlot) return false;
          const dbSubjNorm = normalize(`${db.subject.name}${db.subject.code}`);
          const dbClassNorm = normalize(
            `${db.branch.code}${db.branch.name}${db.semester.name}${db.section.name}`,
          );
          const subjMatches =
            dbSubjNorm.includes(itemSubjNorm) || itemSubjNorm.includes(normalize(db.subject.name));
          const classMatches =
            dbClassNorm.includes(itemClassNorm) ||
            itemClassNorm.includes(normalize(db.branch.code));
          return subjMatches && classMatches;
        });

        if (dbMatch) {
          matchedClasses.add(
            `${dbMatch.branch.code} · ${dbMatch.semester.name} (${dbMatch.section.name})`,
          );
          if (dbMatch.teacherId === null) {
            matchedEntryIdsToGrant.push(dbMatch.id);
          }
          continue;
        }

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
              ceSlot === itemSlot &&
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

      if (matchedEntryIdsToGrant.length > 0) {
        await options.prisma.timetableEntry.updateMany({
          where: { id: { in: matchedEntryIdsToGrant } },
          data: { teacherId: principal.userId },
        });
      }

      const matchedCount = body.entries.length - unmatchedSlots.length;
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
            ? `Timetable matched (${matchedCount}/${body.entries.length} periods). Access granted to: ${classList.join(", ")}.`
            : "No classes matched the department class timetables yet. Please verify class, subject, and time.",
        }),
      );
    },
  );

  return router;
}
