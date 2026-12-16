import { Router, type NextFunction, type Request, type Response } from "express";
import { resolvePrincipal } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { type AuthenticatedRequest } from "../authz/authorize.js";
import { UnauthenticatedRequestError } from "../lib/errors.js";
import { registerClassManagementRoutes } from "./classes/management-routes.js";
import { registerClassMembershipRoutes } from "./classes/membership-routes.js";
import { registerClassMessageRoutes } from "./classes/messages-routes.js";
import { type ClassesRouterOptions } from "./classes/shared.js";

export type { ClassesRouterOptions };

export function createClassesRouter(options: ClassesRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);

  const attachPrincipal = (req: Request, _res: Response, next: NextFunction) => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      next(new UnauthenticatedRequestError());
      return;
    }
    resolvePrincipal(options.prisma, authReq.auth.userId)
      .then((principal) => {
        if (!principal) {
          next(new UnauthenticatedRequestError());
          return;
        }
        authReq.principal = principal;
        next();
      })
      .catch(next);
  };

  const ctx = { options, csrf, attachPrincipal };
  registerClassManagementRoutes(router, ctx);
  registerClassMembershipRoutes(router, ctx);
  registerClassMessageRoutes(router, ctx);

  return router;
}
