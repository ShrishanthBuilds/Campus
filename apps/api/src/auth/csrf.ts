import type { NextFunction, Request, RequestHandler, Response } from "express";
import { failure } from "@smartcampus/contracts";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { requestIdOf } from "../lib/request-context.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function extractOrigin(headerValue: string | undefined): string | undefined {
  if (headerValue === undefined || headerValue.trim() === "") return undefined;
  try {
    return new URL(headerValue).origin;
  } catch {
    return undefined;
  }
}

/**
 * Protect state-changing cookie-authenticated requests against CSRF.
 *
 * Bearer-authenticated mobile/API callers are immune to browser cookie CSRF and
 * pass through without an Origin check. Cookie-authenticated callers must
 * present an `Origin` (or `Referer`) matching the configured `webOrigin`.
 */
export function requireCsrfForCookieAuth(allowedWebOrigin: string): RequestHandler {
  const allowedOrigins = new Set<string>();
  const parsed = new URL(allowedWebOrigin);
  allowedOrigins.add(parsed.origin);
  if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
    const portPart = parsed.port ? `:${parsed.port}` : "";
    allowedOrigins.add(`${parsed.protocol}//localhost${portPart}`);
    allowedOrigins.add(`${parsed.protocol}//127.0.0.1${portPart}`);
    allowedOrigins.add(`${parsed.protocol}//[::1]${portPart}`);
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const authReq = req as AuthenticatedRequest;
    if (authReq.auth?.authMethod !== "cookie") {
      next();
      return;
    }

    const fetchSite =
      typeof req.headers["sec-fetch-site"] === "string"
        ? req.headers["sec-fetch-site"].toLowerCase().trim()
        : undefined;
    if (fetchSite === "cross-site") {
      res
        .status(403)
        .json(
          failure(
            "FORBIDDEN",
            "Cross-site request blocked",
            { reason: "sec_fetch_site_cross_site" },
            requestIdOf(req),
          ),
        );
      return;
    }

    const originHeader = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    const refererHeader = typeof req.headers.referer === "string" ? req.headers.referer : undefined;

    // Never fall back to Referer when an explicit Origin header is present (e.g. `Origin: null` or foreign origin).
    const callerOrigin =
      originHeader !== undefined ? extractOrigin(originHeader) : extractOrigin(refererHeader);

    if (!callerOrigin || !allowedOrigins.has(callerOrigin)) {
      res
        .status(403)
        .json(
          failure(
            "FORBIDDEN",
            "Cross-site request blocked",
            { reason: "csrf_origin_mismatch" },
            requestIdOf(req),
          ),
        );
      return;
    }

    next();
  };
}
