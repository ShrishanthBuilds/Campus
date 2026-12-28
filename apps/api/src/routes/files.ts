import { randomBytes } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { assertCanAccess, scopeFilterFor } from "@smartcampus/auth";
import { DOCUMENT_CATEGORIES, success } from "@smartcampus/contracts";
import {
  PrincipalResolutionError,
  resolvePrincipal,
  scopeWhere,
  type Prisma,
  type PrismaClient,
} from "@smartcampus/database";
import type { FileStorageService } from "@smartcampus/storage";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import { appendChainedAuditLog } from "../lib/audit-chain.js";
import { getCrClassIds, getTeacherClassIds } from "../lib/class-scope.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../lib/errors.js";
import {
  assertFileVisibleInClassScope,
  canUploadToClassInfo,
  resolveNotesClassScope,
} from "../lib/notes-scope.js";
import { enforceUserQuota } from "../lib/quotas.js";
import { createSignedFileToken, verifySignedFileToken } from "../lib/signed-url.js";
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
  readonly signingSecret?: string;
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

const DANGEROUS_ACTIVE_MIME_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/xml",
  "application/xml",
  "application/javascript",
  "text/javascript",
]);

function encodeContentDisposition(disposition: "inline" | "attachment", filename: string): string {
  const sanitized = filename.replace(/[\x00-\x1f\x7f"\\/\r\n]+/g, "_").trim() || "download";
  const asciiFallback = sanitized.replace(/[^\x20-\x7e]+/g, "_");
  const utf8Encoded = encodeURIComponent(sanitized);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${utf8Encoded}`;
}

export function createFilesRouter(options: FilesRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const webOriginOrigin = new URL(options.webOrigin).origin;
  let signingSecret = options.signingSecret?.trim();
  if (!signingSecret) {
    if (process.env["NODE_ENV"] === "production") {
      throw new Error("FilesRouter requires an explicit signingSecret in production");
    }
    signingSecret = randomBytes(32).toString("base64url");
  }
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: options.maxUploadBytes, files: 1 },
  });

  router.post("/files/upload", requireAuth(), csrf, upload.single("file"), async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;
    const bodyObj = (req.body ?? {}) as Record<string, unknown>;
    const rawClassId =
      typeof bodyObj["classId"] === "string" && bodyObj["classId"].trim()
        ? bodyObj["classId"].trim()
        : undefined;
    const customModuleName =
      typeof bodyObj["moduleName"] === "string" && bodyObj["moduleName"].trim()
        ? bodyObj["moduleName"].trim().slice(0, 120)
        : undefined;
    const customGeneratedName =
      typeof bodyObj["generatedName"] === "string" && bodyObj["generatedName"].trim()
        ? bodyObj["generatedName"].trim().slice(0, 160)
        : undefined;
    const customCategory =
      typeof bodyObj["category"] === "string" &&
      (DOCUMENT_CATEGORIES as readonly string[]).includes(bodyObj["category"])
        ? (bodyObj["category"] as (typeof DOCUMENT_CATEGORIES)[number])
        : undefined;
    const classScope = await resolveNotesClassScope(options.prisma, principal);

    let resolvedClassId = rawClassId;
    if (principal.role === "student") {
      if (!resolvedClassId) {
        throw new ForbiddenError("Students can only upload notes directly into a permitted class.");
      }
      const clsInfo = classScope.classesById.get(resolvedClassId);
      if (!clsInfo || !canUploadToClassInfo(principal, clsInfo)) {
        throw new ForbiddenError("You do not have permission to upload notes to this class.");
      }
    } else if (principal.role === "cr") {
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
      const clsInfo = classScope.classesById.get(resolvedClassId);
      if (clsInfo && !canUploadToClassInfo(principal, clsInfo)) {
        throw new ForbiddenError("Teachers disabled CR resource uploads for this class.");
      }
    } else if (principal.role === "teacher" && resolvedClassId !== undefined) {
      const teacherClassIds = await getTeacherClassIds(options.prisma, principal.userId);
      if (!teacherClassIds.includes(resolvedClassId)) {
        throw new ForbiddenError("Teachers can only upload notes for classes they manage.");
      }
    } else if (principal.role !== "teacher" && principal.role !== "admin") {
      throw new ForbiddenError("Not authorized to upload resources.");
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

    const requestedBranchId = typeof bodyObj["branchId"] === "string" ? bodyObj["branchId"] : undefined;
    const classBranchId = resolvedClassId
      ? (classScope.classesById.get(resolvedClassId)?.branchId ?? undefined)
      : undefined;
    if (resolvedClassId && classBranchId && requestedBranchId && requestedBranchId !== classBranchId) {
      throw new ForbiddenError("Selected branch does not match the class's branch.");
    }
    const branchId = classBranchId ?? requestedBranchId;

    const wantAsync =
      String(req.query?.["async"] ?? "") === "true" ||
      String((req.body as { async?: unknown })?.async ?? "") === "true";

    if (wantAsync && options.jobQueue?.isStarted()) {
      const jobId = await options.jobQueue.enqueueFileIngestion({
        principal,
        filename: uploaded.originalname,
        declaredMimeType: uploaded.mimetype || "application/octet-stream",
        base64Bytes: uploaded.buffer.toString("base64"),
        skipAiAnalysis: true,
        ...(branchId === undefined ? {} : { branchId }),
        ...(resolvedClassId === undefined ? {} : { classId: resolvedClassId }),
        ...(customModuleName === undefined ? {} : { moduleName: customModuleName }),
        ...(customGeneratedName === undefined ? {} : { generatedName: customGeneratedName }),
        ...(customCategory === undefined ? {} : { category: customCategory }),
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

    const effectivePrincipal =
      resolvedClassId &&
      classBranchId &&
      !principal.branchIds.includes(classBranchId) &&
      (principal.role === "student" || principal.role === "cr" || principal.role === "teacher")
        ? {
            ...principal,
            branchIds: [classBranchId],
          }
        : principal;

    const outcome = await options.ingestion.ingest(
      effectivePrincipal,
      {
        filename: uploaded.originalname,
        declaredMimeType: uploaded.mimetype || "application/octet-stream",
        bytes: uploaded.buffer,
      },
      {
        skipAiAnalysis: true,
        ...(branchId === undefined
          ? resolvedClassId && classScope.classesById.get(resolvedClassId)?.branchId
            ? { branchId: classScope.classesById.get(resolvedClassId)!.branchId! }
            : {}
          : { branchId }),
        ...(customModuleName === undefined ? {} : { moduleName: customModuleName }),
        ...(customGeneratedName === undefined ? {} : { generatedName: customGeneratedName }),
        ...(customCategory === undefined ? {} : { category: customCategory }),
        ...(resolvedClassId &&
        (principal.role === "teacher" || principal.role === "cr" || principal.role === "admin")
          ? { autoAcceptClassUpload: true }
          : {}),
        ...(req.ip === undefined ? {} : { ipAddress: req.ip }),
      },
    );

    if (
      outcome.file?.id &&
      (resolvedClassId || customModuleName || customGeneratedName || customCategory)
    ) {
      await options.prisma.file.update({
        where: { id: outcome.file.id },
        data: {
          ...(resolvedClassId ? { classId: resolvedClassId } : {}),
          ...(customModuleName ? { moduleName: customModuleName } : {}),
          ...(customGeneratedName ? { generatedName: customGeneratedName } : {}),
          ...(customCategory ? { category: customCategory } : {}),
        },
      });
      if (resolvedClassId) (outcome.file as { classId?: string | null }).classId = resolvedClassId;
      if (customModuleName)
        (outcome.file as { moduleName?: string | null }).moduleName = customModuleName;
      if (customGeneratedName)
        (outcome.file as { generatedName?: string | null }).generatedName = customGeneratedName;
      if (customCategory) (outcome.file as { category?: string | null }).category = customCategory;
      await appendChainedAuditLog(options.prisma, {
        actorId: principal.userId,
        action: "create",
        entityType: "class_note_upload",
        entityId: outcome.file.id,
        metadata: { classId: resolvedClassId ?? null, filename: uploaded.originalname },
        ipAddress: req.ip ?? null,
      }).catch(() => undefined);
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
  });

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

      if (principal.role !== "admin") {
        const classScope = await resolveNotesClassScope(options.prisma, principal);
        clauses.push({
          OR: [
            { classId: null },
            ...(classScope.allowedClassIds.size > 0
              ? [{ classId: { in: [...classScope.allowedClassIds] } }]
              : []),
          ],
        });
      }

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

      const reviewClauses: Prisma.FileWhereInput[] = [
        { status: "needs_review" },
        scopeWhere<Prisma.FileWhereInput>(scope, { branch: "branchId" }),
      ];
      if (principal.role !== "admin") {
        const classScope = await resolveNotesClassScope(options.prisma, principal);
        reviewClauses.push({
          OR: [
            { classId: null },
            ...(classScope.allowedClassIds.size > 0
              ? [{ classId: { in: [...classScope.allowedClassIds] } }]
              : []),
          ],
        });
      }

      const files = await options.prisma.file.findMany({
        where: {
          AND: reviewClauses,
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
    "/files/:id/signed-url",
    requireCapability({ capability: "notes.read", resolvePrincipal: resolve }),
    validate({ params: idParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
      const mode =
        req.query?.["mode"] === "attachment" ? ("attachment" as const) : ("inline" as const);

      const file = await options.prisma.file.findUnique({ where: { id: params.id } });
      if (file === null || file.status !== "accepted" || file.permanentKey === null) {
        throw new NotFoundError("File not found");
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

      const expMs = Date.now() + 60_000;
      const signed = createSignedFileToken({
        fileId: file.id,
        userId: principal.userId,
        expMs,
        disposition: mode,
        secret: signingSecret,
      });
      const qs = new URLSearchParams({
        exp: signed.exp,
        sig: signed.sig,
        uid: signed.uid,
        mode: signed.mode,
      }).toString();

      res.status(200).json(
        success({
          fileId: file.id,
          url: `/files/${file.id}/content?${qs}`,
          expiresAt: new Date(expMs).toISOString(),
        }),
      );
    },
  );

  router.get("/files/:id/content", validate({ params: idParamSchema }), async (req, res) => {
    const { params } = validated<{ params: z.infer<typeof idParamSchema> }>(req);
    const authReq = req as AuthenticatedRequest;
    const expQ = typeof req.query?.["exp"] === "string" ? req.query["exp"] : undefined;
    const sigQ = typeof req.query?.["sig"] === "string" ? req.query["sig"] : undefined;
    const uidQ = typeof req.query?.["uid"] === "string" ? req.query["uid"] : undefined;
    const modeQ =
      req.query?.["mode"] === "attachment" ? ("attachment" as const) : ("inline" as const);

    const hasCompleteSignedParams = Boolean(expQ && sigQ && uidQ);
    if (!hasCompleteSignedParams && !authReq.principal) {
      throw new ForbiddenError("Authentication is required");
    }

    if (hasCompleteSignedParams) {
      const validSig = verifySignedFileToken({
        fileId: params.id,
        userId: uidQ!,
        exp: expQ!,
        sig: sigQ!,
        disposition: modeQ,
        secret: signingSecret,
      });
      if (!validSig) {
        throw new ForbiddenError("Signed download link is invalid or expired.");
      }
    }

    const file = await options.prisma.file.findUnique({ where: { id: params.id } });
    if (file === null || file.status !== "accepted" || file.permanentKey === null) {
      throw new NotFoundError("File not found");
    }

    if (hasCompleteSignedParams) {
      let signedPrincipal;
      try {
        signedPrincipal = await resolve(uidQ!);
      } catch (err) {
        if (err instanceof PrincipalResolutionError) {
          throw new ForbiddenError("Signed download link is no longer valid.");
        }
        throw err;
      }
      const signedScope = await resolveNotesClassScope(options.prisma, signedPrincipal);
      assertFileVisibleInClassScope(signedPrincipal, file, signedScope);
      if (file.classId === null) {
        assertCanAccess(signedPrincipal, "notes.read", {
          branchId: file.branchId,
          subjectId: file.subjectId,
          ownerId: file.uploadedById,
        });
      }
    } else {
      const principal = authReq.principal!;
      const classScope = await resolveNotesClassScope(options.prisma, principal);
      assertFileVisibleInClassScope(principal, file, classScope);
      if (file.classId === null) {
        assertCanAccess(principal, "notes.read", {
          branchId: file.branchId,
          subjectId: file.subjectId,
          ownerId: file.uploadedById,
        });
      }
    }

    const stream = await options.storage.adapter.read("permanent", file.permanentKey);
    const displayName = file.generatedName ?? file.originalName;
    const normalizedMime = file.mimeType.toLowerCase().split(";", 1)[0]?.trim() ?? "";
    const isDangerousActiveMime = DANGEROUS_ACTIVE_MIME_TYPES.has(normalizedMime);
    const isInlineSafe =
      modeQ !== "attachment" &&
      !isDangerousActiveMime &&
      (normalizedMime === "application/pdf" ||
        normalizedMime === "image/png" ||
        normalizedMime === "image/jpeg" ||
        normalizedMime === "image/webp" ||
        normalizedMime === "text/plain");
    res.removeHeader("X-Frame-Options");
    res.setHeader("Content-Type", isDangerousActiveMime ? "application/octet-stream" : file.mimeType);
    res.setHeader(
      "Content-Disposition",
      encodeContentDisposition(isInlineSafe ? "inline" : "attachment", displayName),
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader(
      "Content-Security-Policy",
      isInlineSafe
        ? normalizedMime === "application/pdf"
          ? `sandbox; default-src 'none'; object-src 'self'; frame-ancestors 'self' ${webOriginOrigin}`
          : `sandbox; default-src 'none'; object-src 'none'; frame-ancestors 'self' ${webOriginOrigin}`
        : "sandbox; default-src 'none'; frame-ancestors 'none'",
    );
    stream.on("error", () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    res.on("close", () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.pipe(res);
  });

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
