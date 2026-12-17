import { Router } from "express";
import { z } from "zod";
import { success } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability } from "../authz/authorize.js";
import { ApiError } from "../lib/errors.js";
import { validate, validated } from "../lib/validation.js";
import { QUEUE_NAMES, type JobQueueService } from "../services/job-queue.js";

export interface AdminJobsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly jobQueue: JobQueueService;
}

const retryParamsSchema = z.object({
  queue: z.enum([
    QUEUE_NAMES.FILE_INGESTION,
    QUEUE_NAMES.NOTIFICATIONS_FANOUT,
    QUEUE_NAMES.REMINDERS_TICK,
  ]),
  jobId: z.string().uuid(),
});

export function createAdminJobsRouter(options: AdminJobsRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);

  router.get(
    "/admin/jobs",
    requireCapability({ capability: "platform.manage", resolvePrincipal: resolve }),
    async (_req, res) => {
      const summary = await options.jobQueue.getSummary();
      res.status(200).json(success(summary));
    },
  );

  router.post(
    "/admin/jobs/:queue/:jobId/retry",
    requireCapability({ capability: "platform.manage", resolvePrincipal: resolve }),
    csrf,
    validate({ params: retryParamsSchema }),
    async (req, res) => {
      if (!options.jobQueue.isStarted()) {
        throw new ApiError(
          503,
          "INTERNAL_ERROR",
          "Background job queue is not running on this instance.",
        );
      }
      const { params } = validated<{ params: z.infer<typeof retryParamsSchema> }>(req);
      await options.jobQueue.retryJob(params.queue, params.jobId);
      res.status(200).json(success({ retried: true, queue: params.queue, jobId: params.jobId }));
    },
  );

  return router;
}
