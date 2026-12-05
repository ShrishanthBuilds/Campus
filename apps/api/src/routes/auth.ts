import { Router } from "express";
import { createAuthRateLimiter, createPostgresRateLimitStore } from "../lib/rate-limit.js";
import { registerOAuthRoutes } from "./auth/oauth-routes.js";
import { registerPasswordRoutes } from "./auth/password-routes.js";
import { registerProfileRoutes } from "./auth/profile-routes.js";
import { type AuthRouterOptions } from "./auth/shared.js";

export type { AuthRouterOptions };

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const nowFn = options.now ?? (() => new Date());
  const rlStore = options.rateLimit?.store ?? createPostgresRateLimitStore(options.prisma);
  const rlWindow = options.rateLimit?.windowSeconds ?? 900;
  const rlMaxIp = options.rateLimit?.maxIp ?? 30;
  const rlMaxEmail = options.rateLimit?.maxEmail ?? 10;

  const limitRoute = (routeKey: string) =>
    createAuthRateLimiter({
      store: rlStore,
      routeKey,
      windowSeconds: rlWindow,
      maxIp: rlMaxIp,
      maxEmail: rlMaxEmail,
      now: nowFn,
    });

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  const ctx = { options, nowFn, limitRoute };
  registerOAuthRoutes(router, ctx);
  registerProfileRoutes(router, ctx);
  registerPasswordRoutes(router, ctx);

  return router;
}
