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
}

/**
 * Liveness/readiness probe. Kept dependency-free so it stays available even
 * when a downstream service is degraded.
 */
export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();
  const startedAt = Date.now();

  router.get("/health", (_req, res) => {
    const payload: HealthPayload & { capabilities?: HealthCapabilities } = {
      status: "ok",
      service: options.serviceName,
      version: options.version,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      ...(options.capabilities ? { capabilities: options.capabilities } : {}),
    };
    res.status(200).json(payload);
  });

  return router;
}
