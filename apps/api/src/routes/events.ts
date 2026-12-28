import { Router } from "express";
import { z } from "zod";
import { assertCanAccess } from "@smartcampus/auth";
import { EVENT_STATUSES, EVENT_TYPES, success, type EventDto } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { ApiError, BadRequestError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import { getCrClassIds, getTeacherClassIds } from "../lib/class-scope.js";
import { validate, validated } from "../lib/validation.js";
import { listVisibleEvents, toEventDto } from "../services/events.js";
import {
  dispatchNotificationToUsers,
  NoopPushNotificationAdapter,
  resolveTargetStudentIds,
  type PushNotificationAdapter,
} from "../services/notifications.js";

export interface EventsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly now?: () => Date;
}

const idParamSchema = z.object({ id: z.string().uuid() });

const listEventsQuerySchema = z.object({
  type: z.enum(EVENT_TYPES).optional(),
  status: z.enum(EVENT_STATUSES).optional(),
  branchId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  includeExpired: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  includeUnpublished: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const createEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  type: z.enum(EVENT_TYPES).default("academic"),
  status: z.enum(["draft", "pending_approval", "published"]).optional(),
  branchId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  location: z.string().trim().max(160).optional(),
  organizer: z.string().trim().max(120).optional(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime().optional(),
  expiresAt: z.iso.datetime().optional(),
});

const updateEventSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  type: z.enum(EVENT_TYPES).optional(),
  status: z.enum(EVENT_STATUSES).optional(),
  semesterId: z.string().uuid().nullable().optional(),
  subjectId: z.string().uuid().nullable().optional(),
  sectionId: z.string().uuid().nullable().optional(),
  classId: z.string().uuid().nullable().optional(),
  location: z.string().trim().max(160).nullable().optional(),
  organizer: z.string().trim().max(120).nullable().optional(),
  isPostponed: z.boolean().optional(),
  startsAt: z.iso.datetime().optional(),
  endsAt: z.iso.datetime().nullable().optional(),
  expiresAt: z.iso.datetime().nullable().optional(),
});

const EVENT_FULL_SELECT = {
  id: true,
  title: true,
  description: true,
  type: true,
  status: true,
  branchId: true,
  semesterId: true,
  subjectId: true,
  sectionId: true,
  classId: true,
  location: true,
  organizer: true,
  isPostponed: true,
  startsAt: true,
  endsAt: true,
  expiresAt: true,
  createdById: true,
  approvedById: true,
  approvedAt: true,
  subject: {
    select: {
      id: true,
      name: true,
      code: true,
      colorSlotId: true,
    },
  },
} as const;

const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function asiaKolkataDateKey(isoTimestamp: string): string {
  return IST_DATE_FORMATTER.format(new Date(isoTimestamp));
}

export function createEventsRouter(options: EventsRouterOptions): Router {
  const router = Router();
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);
  const pushAdapter = options.pushAdapter ?? new NoopPushNotificationAdapter();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const nowFn = options.now ?? (() => new Date());

  router.get(
    "/events",
    requireCapability({ capability: "events.read", resolvePrincipal: resolve }),
    validate({ query: listEventsQuerySchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { query: q } = validated<{ query: z.infer<typeof listEventsQuerySchema> }>(req);
        const isStudent = principal.role === "student";
        if (isStudent && (q.includeExpired || q.includeUnpublished || q.status)) {
          throw new ApiError(403, "FORBIDDEN", "Students may only view published active events");
        }

        const events = await listVisibleEvents(options.prisma, principal, {
          type: q.type,
          status: q.status,
          branchId: q.branchId,
          semesterId: q.semesterId,
          subjectId: q.subjectId,
          sectionId: q.sectionId,
          classId: q.classId,
          from: q.from ? new Date(q.from) : undefined,
          to: q.to ? new Date(q.to) : undefined,
          includeExpired: isStudent ? false : q.includeExpired,
          includeUnpublished: isStudent ? false : q.includeUnpublished,
          limit: q.limit,
          now: nowFn(),
        });
        res.status(200).json(success({ events }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/events/calendar",
    requireCapability({ capability: "events.read", resolvePrincipal: resolve }),
    validate({ query: listEventsQuerySchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { query: q } = validated<{ query: z.infer<typeof listEventsQuerySchema> }>(req);
        const events = await listVisibleEvents(options.prisma, principal, {
          type: q.type,
          branchId: q.branchId,
          semesterId: q.semesterId,
          subjectId: q.subjectId,
          sectionId: q.sectionId,
          classId: q.classId,
          from: q.from ? new Date(q.from) : undefined,
          to: q.to ? new Date(q.to) : undefined,
          includeExpired: false,
          includeUnpublished: false,
          limit: q.limit ?? 200,
          now: nowFn(),
        });

        const byDate: Record<string, EventDto[]> = {};
        for (const event of events) {
          const dayKey = asiaKolkataDateKey(event.startsAt);
          const list = byDate[dayKey] ?? [];
          list.push(event);
          byDate[dayKey] = list;
        }
        res.status(200).json(success({ events, byDate }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/events/history",
    requireCapability({ capability: "events.read", resolvePrincipal: resolve }),
    validate({ query: listEventsQuerySchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        if (principal.role === "student") {
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Expired event history is restricted to faculty and admins",
          );
        }
        const { query: q } = validated<{ query: z.infer<typeof listEventsQuerySchema> }>(req);
        const now = nowFn();
        const all = await listVisibleEvents(options.prisma, principal, {
          type: q.type,
          branchId: q.branchId,
          semesterId: q.semesterId,
          subjectId: q.subjectId,
          sectionId: q.sectionId,
          classId: q.classId,
          includeExpired: true,
          includeUnpublished: true,
          limit: q.limit ?? 100,
          now,
        });
        const events = all.filter((e) => e.isExpired || e.status === "cancelled");
        res.status(200).json(success({ events }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/events",
    requireCapability({ capability: "events.write", resolvePrincipal: resolve }),
    csrf,
    validate({ body: createEventSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { body } = validated<{ body: z.infer<typeof createEventSchema> }>(req);
        const startsAt = new Date(body.startsAt);
        const endsAt = body.endsAt ? new Date(body.endsAt) : null;
        const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;

        if (endsAt && endsAt <= startsAt) {
          throw new BadRequestError("endsAt must be after startsAt");
        }

        let resolvedBranchId = body.branchId ?? "";
        let targetClassRecord: { id: string; collegeId: string; branchId: string | null } | null =
          null;
        if (body.classId) {
          targetClassRecord = await options.prisma.classRoom.findUnique({
            where: { id: body.classId },
            select: { id: true, collegeId: true, branchId: true },
          });
          if (!targetClassRecord) {
            throw new NotFoundError("Class not found");
          }
          if (
            targetClassRecord.branchId &&
            body.branchId &&
            body.branchId !== targetClassRecord.branchId
          ) {
            throw new ForbiddenError("Selected branch does not match the class's branch.");
          }
          if (!resolvedBranchId && targetClassRecord.branchId) {
            resolvedBranchId = targetClassRecord.branchId;
          }
          if (!resolvedBranchId) {
            const collegeBranch = await options.prisma.branch.findFirst({
              where: { collegeId: targetClassRecord.collegeId },
              orderBy: { name: "asc" },
              select: { id: true },
            });
            if (collegeBranch) resolvedBranchId = collegeBranch.id;
          }
        }

        if (!resolvedBranchId) {
          throw new BadRequestError("Department / branch is required for this event");
        }

        const branch = await options.prisma.branch.findUnique({
          where: { id: resolvedBranchId },
          select: { id: true, collegeId: true },
        });
        if (!branch) {
          throw new NotFoundError("Branch not found");
        }

        const [sem, sub, sec] = await Promise.all([
          body.semesterId
            ? options.prisma.semester.findUnique({
                where: { id: body.semesterId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
          body.subjectId
            ? options.prisma.subject.findUnique({
                where: { id: body.subjectId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
          body.sectionId
            ? options.prisma.section.findUnique({
                where: { id: body.sectionId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
        ]);
        if (body.semesterId && (!sem || sem.branchId !== resolvedBranchId)) {
          throw new BadRequestError("Semester does not belong to the selected branch");
        }
        if (body.subjectId && (!sub || sub.branchId !== resolvedBranchId)) {
          throw new BadRequestError("Subject does not belong to the selected branch");
        }
        if (body.sectionId && (!sec || sec.branchId !== resolvedBranchId)) {
          throw new BadRequestError("Section does not belong to the selected branch");
        }

        let resolvedClassId = body.classId ?? null;
        let teacherAuthorizedForClass = false;
        if (principal.role === "cr") {
          const crClassIds = await getCrClassIds(options.prisma, principal.userId);
          if (crClassIds.length === 0) {
            throw new ForbiddenError("You are not assigned as CR of any class.");
          }
          if (resolvedClassId === null) {
            if (crClassIds.length === 1) {
              resolvedClassId = crClassIds[0]!;
            } else {
              throw new ForbiddenError("CR must specify their assigned classId.");
            }
          } else if (!crClassIds.includes(resolvedClassId)) {
            throw new ForbiddenError(
              "CR can only create events or assignments for their own class.",
            );
          }
        } else if (principal.role === "teacher" && resolvedClassId !== null) {
          const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
          if (!teacherClassIds.includes(resolvedClassId)) {
            throw new ForbiddenError("Teachers can only target classes they manage or teach.");
          }
          teacherAuthorizedForClass = true;
        }

        if (!teacherAuthorizedForClass) {
          assertCanAccess(principal, "events.write", {
            branchId: resolvedBranchId,
            collegeId: branch.collegeId,
            subjectId: body.subjectId,
            sectionId: body.sectionId,
            ownerId: principal.userId,
          });

          if (principal.role === "teacher" && !principal.branchIds.includes(resolvedBranchId)) {
            throw new ForbiddenError("Teachers can only create events in their approved branch.");
          }
        }

        if (
          principal.role === "teacher" &&
          !body.sectionId &&
          !resolvedClassId &&
          body.status === "published"
        ) {
          throw new ApiError(403, "FORBIDDEN", "Branch-wide teacher events require Admin approval");
        }

        const requestedStatus =
          body.status ??
          (principal.role === "teacher" && !body.sectionId && !resolvedClassId
            ? "pending_approval"
            : "published");

        const now = nowFn();
        const created = await options.prisma.$transaction(async (tx) => {
          const event = await tx.event.create({
            data: {
              title: body.title,
              description: body.description ?? null,
              type: body.type,
              status: requestedStatus,
              branchId: resolvedBranchId,
              semesterId: body.semesterId ?? null,
              subjectId: body.subjectId ?? null,
              sectionId: body.sectionId ?? null,
              classId: resolvedClassId,
              location: body.location ?? null,
              organizer: body.organizer ?? null,
              startsAt,
              endsAt,
              expiresAt,
              createdById: principal.userId,
              approvedById: requestedStatus === "published" ? principal.userId : null,
              approvedAt: requestedStatus === "published" ? now : null,
            },
            select: EVENT_FULL_SELECT,
          });

          await tx.auditLog.create({
            data: {
              actorId: principal.userId,
              action: "create",
              entityType: "event",
              entityId: event.id,
              metadata: { title: event.title, type: event.type, status: event.status },
              ipAddress: req.ip ?? null,
            },
          });

          return event;
        });

        if (created.status === "published") {
          const studentIds = await resolveTargetStudentIds(options.prisma, {
            branchId: created.branchId,
            semesterId: created.semesterId,
            sectionId: created.sectionId,
            classId: created.classId,
          });
          await dispatchNotificationToUsers(options.prisma, pushAdapter, {
            userIds: studentIds,
            type: created.type === "assignment" ? "assignment_due" : "event_update",
            title: created.title,
            body: `Scheduled for ${created.startsAt.toISOString()}`,
            branchId: created.branchId,
            semesterId: created.semesterId,
            sectionId: created.sectionId,
            classId: created.classId,
            eventId: created.id,
          });
        }

        res.status(201).json(success({ event: toEventDto(created, nowFn()) }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/events/:id",
    requireCapability({ capability: "events.write", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema, body: updateEventSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { params, body } = validated<{
          params: z.infer<typeof idParamSchema>;
          body: z.infer<typeof updateEventSchema>;
        }>(req);

        const existing = await options.prisma.event.findUnique({
          where: { id: params.id },
          select: {
            ...EVENT_FULL_SELECT,
            branch: { select: { collegeId: true } },
          },
        });
        if (!existing) {
          throw new NotFoundError("Event not found");
        }

        assertCanAccess(principal, "events.write", {
          branchId: existing.branchId,
          collegeId: existing.branch.collegeId,
          subjectId: existing.subjectId ?? undefined,
          sectionId: existing.sectionId ?? undefined,
          ownerId: existing.createdById,
        });

        if (principal.role === "cr") {
          const crClassIds = await getCrClassIds(options.prisma, principal.userId);
          const targetClassId = body.classId === undefined ? existing.classId : body.classId;
          if (!targetClassId || !crClassIds.includes(targetClassId)) {
            throw new ForbiddenError("CR can only edit events or assignments for their own class.");
          }
        }

        const nextSectionId = body.sectionId === undefined ? existing.sectionId : body.sectionId;
        if (
          principal.role === "teacher" &&
          body.status === "published" &&
          (existing.status === "pending_approval" || !nextSectionId)
        ) {
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Teachers cannot self-approve or publish branch-wide events",
          );
        }

        const [sem, sub, sec] = await Promise.all([
          body.semesterId
            ? options.prisma.semester.findUnique({
                where: { id: body.semesterId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
          body.subjectId
            ? options.prisma.subject.findUnique({
                where: { id: body.subjectId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
          body.sectionId
            ? options.prisma.section.findUnique({
                where: { id: body.sectionId },
                select: { branchId: true },
              })
            : Promise.resolve(undefined),
        ]);
        if (body.semesterId && (!sem || sem.branchId !== existing.branchId)) {
          throw new BadRequestError("Semester does not belong to the event's branch");
        }
        if (body.subjectId && (!sub || sub.branchId !== existing.branchId)) {
          throw new BadRequestError("Subject does not belong to the event's branch");
        }
        if (body.sectionId && (!sec || sec.branchId !== existing.branchId)) {
          throw new BadRequestError("Section does not belong to the event's branch");
        }

        const nextStartsAt = body.startsAt ? new Date(body.startsAt) : existing.startsAt;
        const nextEndsAt =
          body.endsAt === undefined
            ? existing.endsAt
            : body.endsAt === null
              ? null
              : new Date(body.endsAt);
        if (nextEndsAt && nextEndsAt <= nextStartsAt) {
          throw new BadRequestError("endsAt must be after startsAt");
        }

        const updated = await options.prisma.$transaction(async (tx) => {
          const event = await tx.event.update({
            where: { id: params.id },
            data: {
              ...(body.title === undefined ? {} : { title: body.title }),
              ...(body.description === undefined ? {} : { description: body.description }),
              ...(body.type === undefined ? {} : { type: body.type }),
              ...(body.status === undefined ? {} : { status: body.status }),
              ...(body.semesterId === undefined ? {} : { semesterId: body.semesterId }),
              ...(body.subjectId === undefined ? {} : { subjectId: body.subjectId }),
              ...(body.sectionId === undefined ? {} : { sectionId: body.sectionId }),
              ...(body.location === undefined ? {} : { location: body.location }),
              ...(body.organizer === undefined ? {} : { organizer: body.organizer }),
              ...(body.isPostponed === undefined ? {} : { isPostponed: body.isPostponed }),
              ...(body.startsAt === undefined ? {} : { startsAt: nextStartsAt }),
              ...(body.endsAt === undefined ? {} : { endsAt: nextEndsAt }),
              ...(body.expiresAt === undefined
                ? {}
                : { expiresAt: body.expiresAt === null ? null : new Date(body.expiresAt) }),
            },
            select: EVENT_FULL_SELECT,
          });

          await tx.auditLog.create({
            data: {
              actorId: principal.userId,
              action: "update",
              entityType: "event",
              entityId: event.id,
              metadata: {
                status: event.status,
                isPostponed: event.isPostponed,
              },
              ipAddress: req.ip ?? null,
            },
          });

          return event;
        });

        const shouldNotify =
          updated.status === "published" &&
          ((body.isPostponed === true && !existing.isPostponed) ||
            (body.startsAt !== undefined &&
              nextStartsAt.getTime() !== existing.startsAt.getTime()) ||
            (body.status === "published" && existing.status !== "published"));
        if (shouldNotify) {
          const studentIds = await resolveTargetStudentIds(options.prisma, {
            branchId: updated.branchId,
            semesterId: updated.semesterId,
            sectionId: updated.sectionId,
            classId: updated.classId,
          });
          await dispatchNotificationToUsers(options.prisma, pushAdapter, {
            userIds: studentIds,
            type: "event_update",
            title: updated.isPostponed
              ? `Postponed: ${updated.title}`
              : `Updated: ${updated.title}`,
            body: `New time: ${updated.startsAt.toISOString()}`,
            branchId: updated.branchId,
            semesterId: updated.semesterId,
            sectionId: updated.sectionId,
            classId: updated.classId,
            eventId: updated.id,
          });
        }

        res.status(200).json(success({ event: toEventDto(updated, nowFn()) }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/events/:id/approve",
    requireCapability({ capability: "events.write", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        if (principal.role !== "admin") {
          throw new ApiError(403, "FORBIDDEN", "Only Admin can approve events");
        }
        const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
        const existing = await options.prisma.event.findUnique({
          where: { id: params.id },
          select: EVENT_FULL_SELECT,
        });
        if (!existing) {
          throw new NotFoundError("Event not found");
        }
        assertCanAccess(principal, "events.write", { branchId: existing.branchId });

        const now = nowFn();
        const updated = await options.prisma.$transaction(async (tx) => {
          const event = await tx.event.update({
            where: { id: params.id },
            data: {
              status: "published",
              approvedById: principal.userId,
              approvedAt: now,
            },
            select: EVENT_FULL_SELECT,
          });

          await tx.auditLog.create({
            data: {
              actorId: principal.userId,
              action: "promote",
              entityType: "event",
              entityId: event.id,
              metadata: {
                eventAction: "approve",
                previousStatus: existing.status,
                status: "published",
              },
              ipAddress: req.ip ?? null,
            },
          });

          return event;
        });

        if (existing.status !== "published") {
          const studentIds = await resolveTargetStudentIds(options.prisma, {
            branchId: updated.branchId,
            semesterId: updated.semesterId,
            sectionId: updated.sectionId,
            classId: updated.classId,
          });
          await dispatchNotificationToUsers(options.prisma, pushAdapter, {
            userIds: studentIds,
            type: "event_update",
            title: updated.title,
            body: `Scheduled for ${updated.startsAt.toISOString()}`,
            branchId: updated.branchId,
            semesterId: updated.semesterId,
            sectionId: updated.sectionId,
            classId: updated.classId,
            eventId: updated.id,
          });
        }

        res.status(200).json(success({ event: toEventDto(updated, now) }));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/events/:id",
    requireCapability({ capability: "events.write", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res, next) => {
      try {
        const principal = (req as AuthenticatedRequest).principal!;
        const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
        const existing = await options.prisma.event.findUnique({
          where: { id: params.id },
          select: {
            ...EVENT_FULL_SELECT,
            branch: { select: { collegeId: true } },
          },
        });
        if (!existing) {
          throw new NotFoundError("Event not found");
        }
        assertCanAccess(principal, "events.write", {
          branchId: existing.branchId,
          collegeId: existing.branch.collegeId,
          subjectId: existing.subjectId ?? undefined,
          sectionId: existing.sectionId ?? undefined,
          ownerId: existing.createdById,
        });
        if (principal.role === "cr") {
          const crClassIds = await getCrClassIds(options.prisma, principal.userId);
          if (!existing.classId || !crClassIds.includes(existing.classId)) {
            throw new ForbiddenError("CR can only delete events or assignments for their own class.");
          }
        }

        await options.prisma.$transaction(async (tx) => {
          await tx.event.delete({ where: { id: params.id } });
          await tx.auditLog.create({
            data: {
              actorId: principal.userId,
              action: "delete",
              entityType: "event",
              entityId: params.id,
              metadata: { title: existing.title },
              ipAddress: req.ip ?? null,
            },
          });
        });
        res.status(200).json(success({ deleted: true, id: params.id }));
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
