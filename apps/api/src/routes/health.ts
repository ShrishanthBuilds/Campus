import type { HealthPayload } from "@smartcampus/contracts";
import { Router } from "express";

export interface HealthCapabilities {
  readonly storageDriver: "local" | "s3";
  readonly pushFcm: boolean;
  readonly smtpEmail: boolean;
  readonly whatsappCloud: boolean;
  readonly ocrEngine: string;
}

export interface HealthRouterOptions {
  readonly serviceName: string;
  readonly version: string;
  readonly capabilities?: HealthCapabilities;
  readonly checkDatabase?: () => Promise<boolean>;
  readonly checkAiService?: () => Promise<boolean>;
}

/**
 * Liveness (`/health`, `/health/live`) and readiness (`/health/ready`) probes.
 */
export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();
  const startedAt = Date.now();

  const buildBasePayload = (): HealthPayload & { capabilities?: HealthCapabilities } => ({
    status: "ok",
    service: options.serviceName,
    version: options.version,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    ...(options.capabilities ? { capabilities: options.capabilities } : {}),
  });

  router.get("/", (_req, res) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.status(200).json({
      ...buildBasePayload(),
      ok: true,
      health: "/health",
      ready: "/health/ready",
      docs: "/docs",
      openapi: "/openapi.json",
    });
  });

  router.head("/", (_req, res) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.status(200).end();
  });

  router.get("/health", (_req, res) => {
    // Allow file:// launcher (loading.html) to probe liveness without CORP blocking
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.status(200).json(buildBasePayload());
  });

  router.get("/health/live", (_req, res) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.status(200).json(buildBasePayload());
  });

  router.get("/health/ready", async (_req, res) => {
    let dbOk = true;
    if (options.checkDatabase) {
      try {
        dbOk = await options.checkDatabase();
      } catch {
        dbOk = false;
      }
    }

    let aiOk = true;
    if (options.checkAiService) {
      try {
        aiOk = await options.checkAiService();
      } catch {
        aiOk = false;
      }
    }

    const ready = dbOk && aiOk;
    res.status(ready ? 200 : 503).json({
      ...buildBasePayload(),
      status: ready ? "ok" : "degraded",
      checks: {
        database: dbOk ? "ok" : "down",
        aiService: aiOk ? "ok" : "down",
      },
    });
  });

  return router;
}
