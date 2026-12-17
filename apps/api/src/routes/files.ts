import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { assertCanAccess, scopeFilterFor } from "@smartcampus/auth";
import { DOCUMENT_CATEGORIES, success } from "@smartcampus/contracts";
import {
  resolvePrincipal,
  scopeWhere,
  type Prisma,
  type PrismaClient,
} from "@smartcampus/database";
import type { FileStorageService } from "@smartcampus/storage";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { getCrClassIds, getTeacherClassIds } from "../lib/class-scope.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import { enforceUserQuota } from "../lib/quotas.js";
import { validate, validated } from "../lib/validation.js";
import { toFileRecordDto, type IngestionPipelineService } from "../services/ingestion.js";
import type { JobQueueService } from "../services/job-queue.js";
import { sharedRealtimeBus } from "../services/realtime-bus.js";

export interface FilesRouterOptions {
  readonly prisma: PrismaClient;
  readonly storage: FileStorageService;
  readonly ingestion: IngestionPipelineService;
  readonly jobQueue?: JobQueueService;
  readonly maxUploadBytes: number;
  readonly webOrigin: string;
}

const idParamSchema = z.object({ id: z.string().uuid() });

const listFilesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  subjectId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  category: z.string().trim().max(64).optional(),
});

const reviewDecisionSchema = z.object({
  decision: z.enum(["accept", "reject"]),
  subjectId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
  moduleName: z.string().trim().min(1).max(120).optional(),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  generatedName: z.string().trim().min(1).max(160).optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});

export function createFilesRouter(options: FilesRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const webOriginOrigin = new URL(options.webOrigin).origin;
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: options.maxUploadBytes, files: 1 },
  });

  router.post(
    "/files/upload",
    requireCapability({ capability: "files.write", resolvePrincipal: resolve }),
    csrf,
    upload.single("file"),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      if (principal.role !== "cr" && principal.role !== "teacher") {
        throw new ForbiddenError("Only class representatives (CR) and teachers can upload notes");
      }
      const uploaded = req.file;
      if (uploaded === undefined) {
        throw new BadRequestError('Missing multipart file field "file"');
      }

      await enforceUserQuota(options.prisma, {
        scope: "upload",
        userId: principal.userId,
        maxPerDay: 50,
      });

      const branchId =
        typeof (req.body as { branchId?: unknown })?.branchId === "string"
          ? (req.body as { branchId: string }).branchId
          : undefined;
      const rawClassId =
        typeof (req.body as { classId?: unknown })?.classId === "string"
          ? (req.body as { classId: string }).classId
          : undefined;

      let resolvedClassId = rawClassId;
      if (principal.role === "cr") {
        const crClassIds = await getCrClassIds(options.prisma, principal.userId);
        if (crClassIds.length === 0) {
          throw new ForbiddenError("CR is not assigned to any class.");
        }
        if (resolvedClassId === undefined) {
          if (crClassIds.length === 1) {
            resolvedClassId = crClassIds[0]!;
          } else {
            throw new ForbiddenError("CR must specify their assigned classId.");
          }
        } else if (!crClassIds.includes(resolvedClassId)) {
          throw new ForbiddenError("CR can only upload notes for their own assigned class.");
        }
      } else if (principal.role === "teacher" && resolvedClassId !== undefined) {
        const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
        if (!teacherClassIds.includes(resolvedClassId)) {
          throw new ForbiddenError("Teachers can only upload notes for classes they manage.");
        }
      }

      const wantAsync =
        String(req.query?.["async"] ?? "") === "true" ||
        String((req.body as { async?: unknown })?.async ?? "") === "true";

      if (wantAsync && options.jobQueue?.isStarted()) {
        const jobId = await options.jobQueue.enqueueFileIngestion({
          principal,
          filename: uploaded.originalname,
          declaredMimeType: uploaded.mimetype || "application/octet-stream",
          base64Bytes: uploaded.buffer.toString("base64"),
          ...(branchId === undefined ? {} : { branchId }),
          ...(resolvedClassId === undefined ? {} : { classId: resolvedClassId }),
          ...(req.ip === undefined ? {} : { ipAddress: req.ip }),
        });
        if (jobId) {
          const payload = {
            queued: true,
            jobId,
            status: "queued",
            filename: uploaded.originalname,
            classId: resolvedClassId ?? null,
          };
          sharedRealtimeBus.emitUserEvent(principal.userId, "file.status", payload);
          if (resolvedClassId) {
            sharedRealtimeBus.emitClassEvent(resolvedClassId, "file.status", payload);
          }
          res.status(202).json(success(payload));
          return;
        }
      }

      const outcome = await options.ingestion.ingest(
        principal,
        {
          filename: uploaded.originalname,
          declaredMimeType: uploaded.mimetype || "application/octet-stream",
          bytes: uploaded.buffer,
        },
        {
          ...(branchId === undefined ? {} : { branchId }),
          ...(req.ip === undefined ? {} : { ipAddress: req.ip }),
        },
      );

      if (resolvedClassId && outcome.file?.id) {
        await options.prisma.file.update({
          where: { id: outcome.file.id },
          data: { classId: resolvedClassId },
        });
        (outcome.file as { classId?: string | null }).classId = resolvedClassId;
      }

      const statusPayload = {
        filename: uploaded.originalname,
        status: outcome.outcome,
        fileId: outcome.file?.id ?? null,
        classId: resolvedClassId ?? null,
      };
      sharedRealtimeBus.emitUserEvent(principal.userId, "file.status", statusPayload);
      if (resolvedClassId) {
        sharedRealtimeBus.emitClassEvent(resolvedClassId, "file.status", statusPayload);
      }

      if (outcome.outcome === "rejected") {
        res.status(422).json(success(outcome));
        return;
      }
      if (outcome.outcome === "needs_review") {
        res.status(202).json(success(outcome));
        return;
      }
      res.status(201).json(success(outcome));
    },
  );

  router.get(
    "/files",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    validate({ query: listFilesQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const scope = scopeFilterFor(principal, "notes.read");
      const { query } = validated<{ query: z.infer<typeof listFilesQuerySchema> }>(req);

      const clauses: Prisma.FileWhereInput[] = [
        { status: "accepted" },
        scopeWhere<Prisma.FileWhereInput>(scope, {
          owner: "uploadedById",
          branch: "branchId",
          subject: "subjectId",
          nullable: ["subject"],
        }),
      ];

      if (query.subjectId !== undefined) clauses.push({ subjectId: query.subjectId });
      if (query.semesterId !== undefined) clauses.push({ semesterId: query.semesterId });
      if (query.category !== undefined) clauses.push({ category: query.category });
      if (query.q !== undefined && query.q !== "") {
        clauses.push({
          OR: [
            { generatedName: { contains: query.q, mode: "insensitive" } },
            { originalName: { contains: query.q, mode: "insensitive" } },
            { moduleName: { contains: query.q, mode: "insensitive" } },
          ],
        });
      }

      const files = await options.prisma.file.findMany({
        where: { AND: clauses },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      res.status(200).json(success({ files: files.map(toFileRecordDto) }));
    },
  );

  router.get(
    "/files/review-queue",
    requireCapability({ capability: "ai.queue.read", resolvePrincipal: resolve }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const scope = scopeFilterFor(principal, "ai.queue.read");

      const files = await options.prisma.file.findMany({
        where: {
          AND: [
            { status: "needs_review" },
            scopeWhere<Prisma.FileWhereInput>(scope, { branch: "branchId" }),
          ],
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      });

      res.status(200).json(success({ files: files.map(toFileRecordDto) }));
    },
  );

  router.post(
    "/files/:id/decide",
    requireCapability({ capability: "ai.queue.decide", resolvePrincipal: resolve }),
    csrf,
    validate({ params: idParamSchema, body: reviewDecisionSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof idParamSchema>;
        body: z.infer<typeof reviewDecisionSchema>;
      }>(req);

      const updated = await options.ingestion.decideReview(
        principal,
        params.id,
        body,
        req.ip ?? undefined,
      );
      res.status(200).json(success({ file: updated }));
    },
  );

  router.get(
    "/files/:id/content",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null || file.status !== "accepted" || file.permanentKey === null) {
        throw new NotFoundError("File not found");
      }

      assertCanAccess(principal, "notes.read", {
        branchId: file.branchId,
        subjectId: file.subjectId,
        ownerId: file.uploadedById,
      });

      const stream = await options.storage.adapter.read("permanent", file.permanentKey);
      const displayName = (file.generatedName ?? file.originalName).replace(/["\r\n]/g, "_");
      const isInlineSafe =
        file.mimeType === "application/pdf" ||
        file.mimeType === "image/png" ||
        file.mimeType === "image/jpeg" ||
        file.mimeType === "image/webp";
      res.removeHeader("X-Frame-Options");
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader(
        "Content-Disposition",
        `${isInlineSafe ? "inline" : "attachment"}; filename="${displayName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self' ${webOriginOrigin}`,
      );
      stream.pipe(res);
    },
  );

  router.post(
    "/files/cleanup-quarantine",
    requireCapability({ capability: "platform.manage", resolvePrincipal: resolve }),
    csrf,
    async (_req, res) => {
      const result = await options.storage.cleanupExpired();
      res.status(200).json(success(result));
    },
  );

  return router;
}
