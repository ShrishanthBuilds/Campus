import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Request, Response } from "express";
import { RateLimitedError } from "./errors.js";
import { createAuthRateLimiter, type RateLimitStore } from "./rate-limit.js";

function createInMemoryStore(): RateLimitStore {
  const buckets = new Map<string, { count: number; expiresAt: number }>();
  return {
    async incrementAndCheck(key, windowSeconds, now) {
      const existing = buckets.get(key);
      if (!existing || existing.expiresAt <= now.getTime()) {
        const expiresAt = now.getTime() + windowSeconds * 1000;
        buckets.set(key, { count: 1, expiresAt });
        return { count: 1, retryAfterSeconds: windowSeconds };
      }
      existing.count += 1;
      return {
        count: existing.count,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.expiresAt - now.getTime()) / 1000)),
      };
    },
  };
}

describe("createAuthRateLimiter", () => {
  it("blocks requests exceeding per-IP or per-email limits with RateLimitedError (429)", async () => {
    const store = createInMemoryStore();
    const limiter = createAuthRateLimiter({
      store,
      routeKey: "login",
      windowSeconds: 60,
      maxIp: 5,
      maxEmail: 2,
    });

    const makeReq = (ip: string, email?: string) =>
      ({
        ip,
        socket: { remoteAddress: ip },
        body: email ? { email } : {},
      }) as unknown as Request;

    const headers: Record<string, string> = {};
    const res = {
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
    } as unknown as Response;

    const call = (req: Request) =>
      new Promise<unknown>((resolve) => {
        void limiter(req, res, (err?: unknown) => resolve(err));
      });

    assert.equal(await call(makeReq("1.1.1.1", "user@test.com")), undefined);
    assert.equal(await call(makeReq("1.1.1.2", "USER@test.com")), undefined);
    const emailBlocked = await call(makeReq("1.1.1.3", "user@test.com"));
    assert.ok(emailBlocked instanceof RateLimitedError);
    assert.equal(emailBlocked.status, 429);
    assert.ok(Number(headers["Retry-After"]) >= 1);

    for (let i = 0; i < 5; i += 1) {
      assert.equal(await call(makeReq("9.9.9.9")), undefined);
    }
    const ipBlocked = await call(makeReq("9.9.9.9"));
    assert.ok(ipBlocked instanceof RateLimitedError);
    assert.equal(ipBlocked.status, 429);
  });
});
