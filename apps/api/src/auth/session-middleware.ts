import { createHash } from "node:crypto";
import { parseCookie } from "cookie";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { AuthPrincipal } from "@smartcampus/auth";
import { failure } from "@smartcampus/contracts";
import {
  findActiveSessionByToken,
  PrincipalResolutionError,
  resolvePrincipal,
  type PrismaClient,
} from "@smartcampus/database";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import { requestIdOf } from "../lib/request-context.js";

export interface ExtractedToken {
  readonly token: string;
  readonly authMethod: "bearer" | "cookie";
}

/**
 * Extract an opaque session token from either `Authorization: Bearer <token>`
 * (mobile/API) or the configured `HttpOnly` session cookie (web).
 */
export function extractSessionToken(
  req: Request,
  sessionCookieName: string,
): ExtractedToken | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string") {
    const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
    if (match?.[1] !== undefined && match[1].length > 0) {
      return { token: match[1], authMethod: "bearer" };
    }
  }

  const cookieHeader = req.headers.cookie;
  if (typeof cookieHeader === "string" && cookieHeader.length > 0) {
    const cookies = parseCookie(cookieHeader);
    const cookieToken = cookies[sessionCookieName];
    if (typeof cookieToken === "string" && cookieToken.length > 0) {
      return { token: cookieToken, authMethod: "cookie" };
    }
  }

  return undefined;
}

export interface SessionMiddlewareOptions {
  readonly prisma: PrismaClient;
  readonly sessionCookieName: string;
  readonly now?: () => Date;
}

/**
 * Resolve the active server-side session and scoped principal on each request.
 *
 * Invalid, expired, revoked, or suspended/deactivated sessions leave `req.auth`
 * unset so protected routes fail closed with `401 UNAUTHORIZED`.
 */
interface CachedSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly principal: AuthPrincipal;
  readonly cacheUntil: number;
}

const SESSION_CACHE_TTL_MS = 3_000;
const MAX_CACHE_ENTRIES = 500;
const activeSessionCaches = new Set<Map<string, CachedSession>>();

function hashSessionCacheKey(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Immediately evict cached principal entries for a user whose role/scope changed (e.g. CR promotion). */
export function invalidateSessionCacheForUser(userId: string): void {
  for (const cache of activeSessionCaches) {
    for (const [token, entry] of cache.entries()) {
      if (entry.userId === userId) {
        cache.delete(token);
      }
    }
  }
}

export function createSessionMiddleware(options: SessionMiddlewareOptions): RequestHandler {
  const nowFn = options.now ?? (() => new Date());
  const cache = new Map<string, CachedSession>();
  activeSessionCaches.add(cache);
  const inflight = new Map<string, Promise<CachedSession | null>>();

  async function resolveWithRetry(token: string, now: Date): Promise<CachedSession | null> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const session = await findActiveSessionByToken(options.prisma, token, now);
        if (session === null) {
          return null;
        }
        const principal = await resolvePrincipal(options.prisma, session.userId);
        return {
          userId: session.userId,
          sessionId: session.id,
          principal,
          cacheUntil: Date.now() + SESSION_CACHE_TTL_MS,
        };
      } catch (err) {
        if (err instanceof PrincipalResolutionError) {
          return null;
        }
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 35));
        }
      }
    }
    throw lastErr;
  }

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const extracted = extractSessionToken(req, options.sessionCookieName);
    if (extracted === undefined) {
      next();
      return;
    }

    const cacheKey = hashSessionCacheKey(extracted.token);
    const isReadOnly = req.method === "GET" || req.method === "HEAD";
    if (!isReadOnly) {
      cache.delete(cacheKey);
      res.once("finish", () => {
        cache.clear();
      });
    } else {
      const hit = cache.get(cacheKey);
      if (hit !== undefined && hit.cacheUntil > Date.now()) {
        try {
          const sessionRepo = (options.prisma as unknown as { session?: PrismaClient["session"] })
            .session;
          const [status, sessionStatus] = await Promise.all([
            options.prisma.user.findUnique({
              where: { id: hit.userId },
              select: { isActive: true, accountStatus: true },
            }),
            sessionRepo && typeof sessionRepo.findUnique === "function"
              ? sessionRepo.findUnique({
                  where: { id: hit.sessionId },
                  select: { revokedAt: true, expiresAt: true },
                })
              : Promise.resolve(null),
          ]);
          const sessionValid =
            !(sessionRepo && typeof sessionRepo.findUnique === "function") ||
            (sessionStatus !== null &&
              sessionStatus.revokedAt === null &&
              sessionStatus.expiresAt > nowFn());
          if (!status || !status.isActive || status.accountStatus !== "active" || !sessionValid) {
            cache.delete(cacheKey);
            next();
            return;
          }
          const authReq = req as AuthenticatedRequest;
          authReq.auth = {
            userId: hit.userId,
            sessionId: hit.sessionId,
            authMethod: extracted.authMethod,
          };
          authReq.principal = hit.principal;
          next();
          return;
        } catch {
          cache.delete(cacheKey);
          next();
          return;
        }
      }
    }

    try {
      let pending = isReadOnly ? inflight.get(cacheKey) : undefined;
      if (pending === undefined) {
        pending = resolveWithRetry(extracted.token, nowFn()).finally(() => {
          if (isReadOnly) inflight.delete(cacheKey);
        });
        if (isReadOnly) inflight.set(cacheKey, pending);
      }

      const resolved = await pending;
      if (resolved === null) {
        cache.delete(cacheKey);
        next();
        return;
      }

      if (isReadOnly) {
        if (cache.size >= MAX_CACHE_ENTRIES) {
          const nowMs = Date.now();
          for (const [tokenHash, entry] of cache) {
            if (entry.cacheUntil <= nowMs) {
              cache.delete(tokenHash);
            }
          }
          while (cache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey === undefined) break;
            cache.delete(oldestKey);
          }
        }
        cache.set(cacheKey, resolved);
      }

      const authReq = req as AuthenticatedRequest;
      authReq.auth = {
        userId: resolved.userId,
        sessionId: resolved.sessionId,
        authMethod: extracted.authMethod,
      };
      authReq.principal = resolved.principal;
      next();
    } catch {
      // Unknown, deactivated, or suspended user — fail closed.
      next();
    }
  };
}

/** Require an authenticated session (regardless of role capability). */
export function requireAuth(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (authReq.auth === undefined || authReq.principal === undefined) {
      res
        .status(401)
        .json(failure("UNAUTHORIZED", "Authentication is required", undefined, requestIdOf(req)));
      return;
    }
    next();
  };
}
