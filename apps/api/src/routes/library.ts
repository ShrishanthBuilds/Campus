import { Router } from "express";
import { z } from "zod";
import { assertCanAccess, scopeFilterFor, type AuthPrincipal } from "@smartcampus/auth";
import {
  DOCUMENT_CATEGORIES,
  success,
  type LibraryResourceDto,
  type RelevantResourcesPayload,
} from "@smartcampus/contracts";
import {
  resolvePrincipal,
  scopeWhere,
  type Prisma,
  type PrismaClient,
} from "@smartcampus/database";
import type { FileStorageService } from "@smartcampus/storage";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import {
  assertFileVisibleInClassScope,
  resolveNotesClassScope,
  type NotesClassScopeContext,
} from "../lib/notes-scope.js";
import { getCrClassIds, getTeacherClassIds } from "../lib/class-scope.js";
import { createHash } from "node:crypto";
import { validate, validated } from "../lib/validation.js";
import { toFileRecordDto } from "../services/ingestion.js";

export interface LibraryRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly storage?: FileStorageService;
}

const idParamSchema = z.object({ id: z.string().uuid() });

const listResourcesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  classId: z.string().uuid().optional(),
  cursor: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  branchId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  category: z.string().trim().max(64).optional(),
  bookmarked: z.enum(["true", "false"]).optional(),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseKeysetCursor(raw: string | undefined): { createdAt: Date; id: string } | null {
  if (!raw) return null;
  const parts = raw.split("|");
  if (parts.length !== 2 || !parts[0] || !parts[1] || !UUID_RE.test(parts[1])) return null;
  const d = new Date(parts[0]);
  if (Number.isNaN(d.getTime())) return null;
  return { createdAt: d, id: parts[1] };
}

const updateResourceSchema = z.object({
  subjectId: z.string().uuid().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  moduleName: z.string().trim().min(1).max(120).nullable().optional(),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  generatedName: z.string().trim().min(1).max(160).optional(),
});

async function hydrateResources(
  prisma: PrismaClient,
  principal: AuthPrincipal,
  files: Awaited<ReturnType<PrismaClient["file"]["findMany"]>>,
  classScope?: NotesClassScopeContext,
): Promise<LibraryResourceDto[]> {
  if (files.length === 0) return [];

  const fileIds = files.map((f) => f.id);
  const uploaderIds = [...new Set(files.map((f) => f.uploadedById))];
  const subjectIds = [
    ...new Set(files.map((f) => f.subjectId).filter((id): id is string => id !== null)),
  ];

  const [uploaders, aiResults, subjects, bookmarks] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: uploaderIds } },
      select: { id: true, name: true },
    }),
    prisma.fileAiResult.findMany({
      where: { fileId: { in: fileIds } },
      select: { fileId: true, summary: true },
    }),
    subjectIds.length === 0
      ? Promise.resolve([])
      : prisma.subject.findMany({
          where: { id: { in: subjectIds } },
          select: {
            id: true,
            name: true,
            code: true,
            colorSlot: { select: { hexColor: true } },
          },
        }),
    prisma.fileBookmark.findMany({
      where: { userId: principal.userId, fileId: { in: fileIds } },
      select: { fileId: true },
    }),
  ]);

  const uploaderMap = new Map(uploaders.map((u) => [u.id, u.name]));
  const summaryMap = new Map(aiResults.map((a) => [a.fileId, a.summary]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const bookmarkedSet = new Set(bookmarks.map((b) => b.fileId));

  return files.map((f) => {
    const sub = f.subjectId !== null ? subjectMap.get(f.subjectId) : undefined;
    const canSeeUploaderIdentity =
      principal.role === "admin" ||
      principal.userId === f.uploadedById ||
      (principal.role === "teacher" &&
        f.branchId !== null &&
        principal.branchIds.includes(f.branchId));

    return {
      ...toFileRecordDto(f),
      classId: f.classId,
      className: f.classId ? (classScope?.classesById.get(f.classId)?.name ?? null) : null,
      uploadedByName: canSeeUploaderIdentity
        ? (uploaderMap.get(f.uploadedById) ?? "Unknown")
        : null,
      summary: summaryMap.get(f.id) ?? null,
      isBookmarked: bookmarkedSet.has(f.id),
      subjectName: sub?.name ?? null,
      subjectCode: sub?.code ?? null,
      colorHex: sub?.colorSlot.hexColor ?? null,
    };
  });
}

export function createLibraryRouter(options: LibraryRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);

  router.get(
    "/library/resources",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    validate({ query: listResourcesQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const scope = scopeFilterFor(principal, "notes.read");
      const { query } = validated<{ query: z.infer<typeof listResourcesQuerySchema> }>(req);
      const classScope = await resolveNotesClassScope(options.prisma, principal);

      const clauses: Prisma.FileWhereInput[] = [{ status: "accepted" }];

      if (principal.role !== "admin") {
        if (query.classId !== undefined) {
          if (!classScope.allowedClassIds.has(query.classId)) {
            res.status(200).json(success({ resources: [], nextCursor: null }));
            return;
          }
          clauses.push({ classId: query.classId });
        } else if (classScope.allowedClassIds.size > 0) {
          clauses.push({ classId: { in: [...classScope.allowedClassIds] } });
        } else {
          clauses.push(
            scopeWhere<Prisma.FileWhereInput>(scope, {
              owner: "uploadedById",
              branch: "branchId",
              subject: "subjectId",
              nullable: ["subject"],
            }),
          );
          let effectiveBranchIds = [...principal.branchIds];
          let effectiveSemesterIds = [...principal.semesterIds];

          if (effectiveBranchIds.length === 0) {
            const profile = await options.prisma.studentProfile.findUnique({
              where: { userId: principal.userId },
              select: {
                collegeId: true,
                branchId: true,
                universityId: true,
              },
            });
            if (profile?.branchId) {
              const validBranch = await options.prisma.branch.findFirst({
                where: {
                  id: profile.branchId,
                  collegeId: profile.collegeId,
                  college: { universityId: profile.universityId },
                },
                select: { id: true },
              });
              if (validBranch) effectiveBranchIds = [validBranch.id];
            }
          }
          if (effectiveSemesterIds.length === 0 && effectiveBranchIds.length > 0) {
            const activeSemesters = await options.prisma.semester.findMany({
              where: {
                branchId: { in: effectiveBranchIds },
                isActive: true,
              },
              select: { id: true },
              take: 200,
            });
            effectiveSemesterIds = activeSemesters.map((s) => s.id);
          }

          if (effectiveBranchIds.length === 0) {
            res.status(200).json(success({ resources: [], nextCursor: null }));
            return;
          }
          clauses.push({ classId: null }, { branchId: { in: effectiveBranchIds } });
          if (principal.collegeIds.length > 0) {
            const collegeBranches = await options.prisma.branch.findMany({
              where: {
                id: { in: effectiveBranchIds },
                collegeId: { in: [...principal.collegeIds] },
              },
              select: { id: true },
              take: 200,
            });
            clauses.push({ branchId: { in: collegeBranches.map((b) => b.id) } });
          }
          if (effectiveSemesterIds.length > 0) {
            clauses.push({
              OR: [{ semesterId: { in: effectiveSemesterIds } }, { semesterId: null }],
            });
          }
        }
      } else {
        if (query.classId !== undefined) clauses.push({ classId: query.classId });
        if (query.branchId !== undefined) clauses.push({ branchId: query.branchId });
        if (query.semesterId !== undefined) clauses.push({ semesterId: query.semesterId });
      }

      if (query.subjectId !== undefined) clauses.push({ subjectId: query.subjectId });
      if (query.category !== undefined) clauses.push({ category: query.category });
      if (query.bookmarked === "true") {
        clauses.push({ bookmarks: { some: { userId: principal.userId } } });
      }
      if (query.q !== undefined && query.q !== "") {
        const matchingSubjects = await options.prisma.subject.findMany({
          where: {
            ...(principal.role !== "admin" && principal.branchIds.length > 0
              ? { branchId: { in: [...principal.branchIds] } }
              : {}),
            OR: [
              { name: { contains: query.q, mode: "insensitive" } },
              { code: { contains: query.q, mode: "insensitive" } },
            ],
          },
          select: { id: true },
          take: 200,
        });
        const matchedSubjectIds = matchingSubjects.map((s) => s.id);

        clauses.push({
          OR: [
            { generatedName: { contains: query.q, mode: "insensitive" } },
            { originalName: { contains: query.q, mode: "insensitive" } },
            { moduleName: { contains: query.q, mode: "insensitive" } },
            { aiResult: { summary: { contains: query.q, mode: "insensitive" } } },
            ...(matchedSubjectIds.length > 0 ? [{ subjectId: { in: matchedSubjectIds } }] : []),
          ],
        });
      }

      const parsedCursor = parseKeysetCursor(query.cursor);
      if (parsedCursor) {
        clauses.push({
          OR: [
            { createdAt: { lt: parsedCursor.createdAt } },
            { createdAt: parsedCursor.createdAt, id: { lt: parsedCursor.id } },
          ],
        });
      }

      const pageLimit = query.limit ?? 100;
      const files = await options.prisma.file.findMany({
        where: { AND: clauses },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageLimit + 1,
      });

      const hasMore = files.length > pageLimit;
      const pageFiles = hasMore ? files.slice(0, pageLimit) : files;
      const resources = await hydrateResources(options.prisma, principal, pageFiles, classScope);
      const last = pageFiles[pageFiles.length - 1];
      const nextCursor = hasMore && last ? `${last.createdAt.toISOString()}|${last.id}` : null;

      const etagPayload = [
        nextCursor ?? "",
        ...resources.map(
          (r) =>
            `${r.id}:${r.version}:${r.isBookmarked ? 1 : 0}:${r.generatedName}:${r.moduleName ?? ""}:${r.category}:${r.subjectId ?? ""}`,
        ),
      ].join("|");
      const etag = `"${createHash("sha1").update(etagPayload).digest("hex")}"`;
      res.setHeader("ETag", etag);
      if (req.headers["if-none-match"] === etag) {
        res.status(304).end();
        return;
      }

      res.status(200).json(success({ resources, nextCursor }));
    },
  );

  router.get(
    "/library/relevant",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const scope = scopeFilterFor(principal, "notes.read");
      const classScope = await resolveNotesClassScope(options.prisma, principal);

      const baseWhere: Prisma.FileWhereInput = {
        AND: [
          { status: "accepted" },
          ...(principal.role !== "admin" && classScope.allowedClassIds.size > 0
            ? [{ classId: { in: [...classScope.allowedClassIds] } }]
            : principal.role !== "admin"
              ? [
                  { classId: null },
                  scopeWhere<Prisma.FileWhereInput>(scope, {
                    owner: "uploadedById",
                    branch: "branchId",
                    subject: "subjectId",
                    nullable: ["subject"],
                  }),
                ]
              : [
                  scopeWhere<Prisma.FileWhereInput>(scope, {
                    owner: "uploadedById",
                    branch: "branchId",
                    subject: "subjectId",
                    nullable: ["subject"],
                  }),
                ]),
        ],
      };

      const [recentRows, relevantRows, bookmarkedRows] = await Promise.all([
        options.prisma.file.findMany({
          where: baseWhere,
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
        options.prisma.file.findMany({
          where: {
            AND: [
              baseWhere,
              ...(principal.subjectIds.length > 0
                ? [{ subjectId: { in: [...principal.subjectIds] } }]
                : []),
              ...(principal.semesterIds.length > 0
                ? [
                    {
                      OR: [
                        { semesterId: { in: [...principal.semesterIds] } },
                        { semesterId: null },
                      ],
                    },
                  ]
                : []),
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
        options.prisma.file.findMany({
          where: {
            AND: [baseWhere, { bookmarks: { some: { userId: principal.userId } } }],
          },
          orderBy: { createdAt: "desc" },
          take: 20,
        }),
      ]);

      const [relevant, recent, bookmarked] = await Promise.all([
        hydrateResources(options.prisma, principal, relevantRows, classScope),
        hydrateResources(options.prisma, principal, recentRows, classScope),
        hydrateResources(options.prisma, principal, bookmarkedRows, classScope),
      ]);

      const payload: RelevantResourcesPayload = { relevant, recent, bookmarked };
      res.status(200).json(success(payload));
    },
  );

  router.get(
    "/library/resources/:id/versions",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null || file.status !== "accepted") {
        throw new NotFoundError("Resource not found");
      }

      const classScope = await resolveNotesClassScope(options.prisma, principal);
      assertFileVisibleInClassScope(principal, file, classScope);

      if (file.classId === null) {
        assertCanAccess(principal, "notes.read", {
          branchId: file.branchId,
          subjectId: file.subjectId,
          ownerId: file.uploadedById,
        });
      }

      const versions = await options.prisma.file.findMany({
        where: {
          status: "accepted",
          classId: file.classId,
          branchId: file.branchId,
          subjectId: file.subjectId,
          category: file.category,
          moduleName: file.moduleName,
        },
        orderBy: { version: "desc" },
        take: 50,
      });

      const hydrated = await hydrateResources(options.prisma, principal, versions);
      res.status(200).json(success({ versions: hydrated }));
    },
  );

  router.patch(
    "/library/resources/:id",
    requireCapability({ capability: "notes.write", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema, body: updateResourceSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof idParamSchema>;
        body: z.infer<typeof updateResourceSchema>;
      }>(req);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null || file.status !== "accepted") {
        throw new NotFoundError("Resource not found");
      }

      assertCanAccess(principal, "notes.write", {
        branchId: file.branchId,
        subjectId: file.subjectId,
        ownerId: file.uploadedById,
      });

      if (principal.role !== "teacher" && principal.role !== "cr" && principal.role !== "admin") {
        throw new ForbiddenError("Only teachers or CRs can modify notes.");
      }

      if (principal.role === "cr") {
        const crClassIds = await getCrClassIds(options.prisma, principal.userId);
        if (!file.classId || !crClassIds.includes(file.classId)) {
          throw new ForbiddenError("CR can only modify notes belonging to their own class.");
        }
      } else if (principal.role === "teacher" && file.classId !== null) {
        const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
        if (file.uploadedById !== principal.userId && !teacherClassIds.includes(file.classId)) {
          throw new ForbiddenError("Teacher can only modify notes belonging to classes they teach.");
        }
      }

      if (body.subjectId !== undefined) {
        const subject = await options.prisma.subject.findUnique({ where: { id: body.subjectId } });
        if (subject === null || (file.branchId !== null && subject.branchId !== file.branchId)) {
          throw new BadRequestError("Target subject does not belong to the resource's branch");
        }
      }
      if (body.semesterId !== undefined && body.semesterId !== null) {
        const semester = await options.prisma.semester.findUnique({
          where: { id: body.semesterId },
          select: { id: true, branchId: true },
        });
        if (semester === null || (file.branchId !== null && semester.branchId !== file.branchId)) {
          throw new BadRequestError("Target semester does not belong to the resource's branch");
        }
      }

      const updated = await options.prisma.$transaction(async (tx) => {
        const record = await tx.file.update({
          where: { id: file.id },
          data: {
            ...(body.subjectId === undefined ? {} : { subjectId: body.subjectId }),
            ...(body.semesterId === undefined ? {} : { semesterId: body.semesterId }),
            ...(body.moduleName === undefined ? {} : { moduleName: body.moduleName }),
            ...(body.category === undefined ? {} : { category: body.category }),
            ...(body.generatedName === undefined ? {} : { generatedName: body.generatedName }),
          },
        });

        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "update",
            entityType: "library_resource",
            entityId: record.id,
            ipAddress: req.ip ?? null,
            metadata: {
              subjectId: record.subjectId,
              moduleName: record.moduleName,
              category: record.category,
            },
          },
        });

        return record;
      });

      const [hydrated] = await hydrateResources(options.prisma, principal, [updated]);
      res.status(200).json(success({ resource: hydrated }));
    },
  );

  router.post(
    "/library/resources/:id/bookmark",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null || file.status !== "accepted") {
        throw new NotFoundError("Resource not found");
      }

      const classScope = await resolveNotesClassScope(options.prisma, principal);
      assertFileVisibleInClassScope(principal, file, classScope);

      if (file.classId === null) {
        assertCanAccess(principal, "notes.read", {
          branchId: file.branchId,
          subjectId: file.subjectId,
          ownerId: file.uploadedById,
        });
      }

      await options.prisma.fileBookmark.upsert({
        where: { userId_fileId: { userId: principal.userId, fileId: file.id } },
        update: {},
        create: { userId: principal.userId, fileId: file.id },
      });

      res.status(200).json(success({ bookmarked: true, fileId: file.id }));
    },
  );

  router.delete(
    "/library/resources/:id/bookmark",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      await options.prisma.fileBookmark.deleteMany({
        where: { userId: principal.userId, fileId: params.id },
      });

      res.status(200).json(success({ bookmarked: false, fileId: params.id }));
    },
  );

  router.delete(
    "/library/resources/:id",
    requireCapability({ capability: "notes.write", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null) {
        throw new NotFoundError("Resource not found");
      }

      if (principal.role === "cr") {
        const crClassIds = await getCrClassIds(options.prisma, principal.userId);
        if (!file.classId || !crClassIds.includes(file.classId)) {
          throw new ForbiddenError("CR can only delete notes belonging to their own class.");
        }
      } else if (principal.role === "teacher") {
        const canDelete =
          file.uploadedById === principal.userId ||
          (file.classId !== null
            ? (await getTeacherClassIds(options.prisma, principal.userId)).includes(file.classId)
            : file.branchId !== null && principal.branchIds.includes(file.branchId));
        if (!canDelete) {
          throw new ForbiddenError("Not authorized to delete this resource.");
        }
      } else if (principal.role !== "admin") {
        throw new ForbiddenError("Only teachers, CRs, or admins can delete resources.");
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.file.delete({ where: { id: file.id } });
        await tx.auditLog.create({
          data: {
            actorId: principal.userId,
            action: "delete",
            entityType: "library_resource",
            entityId: file.id,
            ipAddress: req.ip ?? null,
            metadata: { originalName: file.originalName },
          },
        });
      });

      if (options.storage) {
        if (file.permanentKey) {
          try {
            await options.storage.adapter.delete("permanent", file.permanentKey);
          } catch {
            // Storage cleanup is best-effort once DB row is removed
          }
        }
        if (file.quarantineKey) {
          try {
            await options.storage.adapter.delete("quarantine", file.quarantineKey);
          } catch {
            // Storage cleanup is best-effort once DB row is removed
          }
        }
      }

      res.status(200).json(success({ deleted: true, id: file.id }));
    },
  );

  return router;
}
