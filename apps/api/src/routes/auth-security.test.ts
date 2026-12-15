import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PrismaClient } from "@smartcampus/database";
import { createApp } from "../app.js";
import { UnconfiguredOAuthProviderAdapter } from "../auth/google-oauth.js";
import type { RateLimitStore } from "../lib/rate-limit.js";
import { createAuthRouter } from "./auth.js";
import { createWhatsAppWebhookRouter } from "./whatsapp-webhook.js";

function createMemoryRateLimitStore(): RateLimitStore {
  const counts = new Map<string, number>();
  return {
    async incrementAndCheck(key) {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return { count: next, retryAfterSeconds: 60 };
    },
  };
}

async function withServer(
  app: ReturnType<typeof createApp>,
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Phase 1 API security hardening", () => {
  it("sets JSON API security headers on responses", async () => {
    const app = createApp({
      serviceName: "api-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
    });

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/health`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-frame-options"), "DENY");
      assert.equal(
        res.headers.get("content-security-policy"),
        "default-src 'none'; frame-ancestors 'none'",
      );
      assert.equal(
        res.headers.get("permissions-policy"),
        "camera=(), microphone=(), geolocation=()",
      );
    });
  });

  it("returns 429 RATE_LIMITED envelope when auth rate limit is exceeded", async () => {
    const app = createApp({
      serviceName: "api-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
      routers: [
        createAuthRouter({
          prisma: {} as PrismaClient,
          oauthAdapter: new UnconfiguredOAuthProviderAdapter(),
          googleRedirectUri: "http://localhost:4000/auth/google/callback",
          webOrigin: "http://localhost:3000",
          sessionCookieName: "smartcampus_session",
          sessionTtlHours: 24,
          oauthTransactionTtlMinutes: 10,
          isProduction: false,
          rateLimit: {
            windowSeconds: 60,
            maxIp: 1,
            maxEmail: 1,
            store: createMemoryRateLimitStore(),
          },
        }),
      ],
    });

    await withServer(app, async (baseUrl) => {
      const first = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "not-an-email" }),
      });
      assert.equal(first.status, 400);

      const second = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "user@example.com" }),
      });
      assert.equal(second.status, 429);
      const body = (await second.json()) as { ok: boolean; error: { code: string } };
      assert.equal(body.ok, false);
      assert.equal(body.error.code, "RATE_LIMITED");
    });
  });

  it("verifies WhatsApp webhook token in constant time and fails closed without appSecret", async () => {
    const app = createApp({
      serviceName: "api-test",
      version: "0.1.0",
      webOrigin: "http://localhost:3000",
      routers: [
        createWhatsAppWebhookRouter({
          prisma: {} as PrismaClient,
          verifyToken: "test-check-value",
          isProduction: true,
        }),
      ],
    });

    await withServer(app, async (baseUrl) => {
      const ok = await fetch(
        `${baseUrl}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-check-value&hub.challenge=999`,
      );
      assert.equal(ok.status, 200);
      assert.equal(await ok.text(), "999");

      const bad = await fetch(
        `${baseUrl}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=999`,
      );
      assert.equal(bad.status, 403);

      const postNoSecret = await fetch(`${baseUrl}/webhooks/whatsapp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entry: [] }),
      });
      assert.equal(postNoSecret.status, 503);
    });
  });
});
