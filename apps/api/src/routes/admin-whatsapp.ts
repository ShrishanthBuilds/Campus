import { Router } from "express";
import { success } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireCapability, type AuthenticatedRequest } from "../authz/authorize.js";
import type { BaileysWhatsAppManager } from "../services/baileys-whatsapp.js";

export interface AdminWhatsAppRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly manager: BaileysWhatsAppManager;
}

export function createAdminWhatsAppRouter(options: AdminWhatsAppRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);
  const resolve = (userId: string) => resolvePrincipal(options.prisma, userId);
  const adminOnly = requireCapability({
    capability: "platform.manage",
    resolvePrincipal: resolve,
  });

  router.get("/admin/whatsapp/status", adminOnly, async (_req, res) => {
    const status = await options.manager.getAdminStatus();
    res.status(200).json(success(status));
  });

  router.post("/admin/whatsapp/connect", adminOnly, csrf, async (req, res) => {
    const actorId = (req as AuthenticatedRequest).principal!.userId;
    await options.manager.connect();
    await options.prisma.auditLog.create({
      data: {
        actorId,
        action: "authorize",
        entityType: "whatsapp_channel_connect",
        ipAddress: req.ip ?? null,
      },
    });
    const status = await options.manager.getAdminStatus();
    res.status(200).json(success(status));
  });

  router.post("/admin/whatsapp/disconnect", adminOnly, csrf, async (req, res) => {
    const actorId = (req as AuthenticatedRequest).principal!.userId;
    await options.manager.disconnect();
    await options.prisma.auditLog.create({
      data: {
        actorId,
        action: "update",
        entityType: "whatsapp_channel_disconnect",
        ipAddress: req.ip ?? null,
      },
    });
    const status = await options.manager.getAdminStatus();
    res.status(200).json(success(status));
  });

  router.post("/admin/whatsapp/logout", adminOnly, csrf, async (req, res) => {
    const actorId = (req as AuthenticatedRequest).principal!.userId;
    await options.manager.logout();
    await options.prisma.auditLog.create({
      data: {
        actorId,
        action: "delete",
        entityType: "whatsapp_channel_logout",
        ipAddress: req.ip ?? null,
      },
    });
    const status = await options.manager.getAdminStatus();
    res.status(200).json(success(status));
  });

  return router;
}
