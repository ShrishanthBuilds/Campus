import type { NextFunction, Request, Response } from "express";
import type { PrismaClient } from "@smartcampus/database";
import { RateLimitedError } from "./errors.js";

export interface RateLimitStore {
  incrementAndCheck(
    key: string,
    windowSeconds: number,
    now: Date,
  ): Promise<{ readonly count: number; readonly retryAfterSeconds: number }>;
}

/**
 * PostgreSQL-backed sliding-window rate-limit store.
 * Atomic across processes and restarts via `INSERT ... ON CONFLICT DO UPDATE`.
 */
export function createPostgresRateLimitStore(prisma: PrismaClient): RateLimitStore {
  return {
    async incrementAndCheck(key: string, windowSeconds: number, now: Date) {
      const expiresAt = new Date(now.getTime() + windowSeconds * 1000);
      const rows = await prisma.$queryRaw<Array<{ count: number; expires_at: Date }>>`
        INSERT INTO rate_limit_buckets (key, count, window_start, expires_at)
        VALUES (${key}, 1, ${now}, ${expiresAt})
        ON CONFLICT (key) DO UPDATE SET
          count = CASE
            WHEN rate_limit_buckets.expires_at <= ${now} THEN 1
            ELSE rate_limit_buckets.count + 1
          END,
          window_start = CASE
            WHEN rate_limit_buckets.expires_at <= ${now} THEN ${now}
            ELSE rate_limit_buckets.window_start
          END,
          expires_at = CASE
            WHEN rate_limit_buckets.expires_at <= ${now} THEN ${expiresAt}
            ELSE rate_limit_buckets.expires_at
          END
        RETURNING count, expires_at
      `;
      const row = rows[0];
      const retryAfterSeconds = row
        ? Math.max(1, Math.ceil((row.expires_at.getTime() - now.getTime()) / 1000))
        : windowSeconds;
      return { count: row?.count ?? 1, retryAfterSeconds };
    },
  };
}

export interface AuthRateLimiterOptions {
  readonly store: RateLimitStore;
  readonly routeKey: string;
  readonly windowSeconds: number;
  readonly maxIp: number;
  readonly maxEmail: number;
  readonly now?: () => Date;
}

function resolveClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function resolveBodyEmail(req: Request): string | null {
  if (req.body && typeof req.body === "object" && "email" in req.body) {
    const raw = (req.body as { email?: unknown }).email;
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim().toLowerCase();
    }
  }
  return null;
}

export function createAuthRateLimiter(options: AuthRateLimiterOptions) {
  const nowFn = options.now ?? (() => new Date());

  return async function authRateLimiter(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const now = nowFn();
    const ip = resolveClientIp(req);
    const ipResult = await options.store.incrementAndCheck(
      `ip:${options.routeKey}:${ip}`,
      options.windowSeconds,
      now,
    );
    if (ipResult.count > options.maxIp) {
      res.setHeader("Retry-After", String(ipResult.retryAfterSeconds));
      next(new RateLimitedError("Too many authentication attempts. Please try again later."));
      return;
    }

    const email = resolveBodyEmail(req);
    if (email) {
      const emailResult = await options.store.incrementAndCheck(
        `email:${options.routeKey}:${email}`,
        options.windowSeconds,
        now,
      );
      if (emailResult.count > options.maxEmail) {
        res.setHeader("Retry-After", String(emailResult.retryAfterSeconds));
        next(
          new RateLimitedError(
            "Too many attempts for this account. Please wait before trying again.",
          ),
        );
        return;
      }
    }

    next();
  };
}
