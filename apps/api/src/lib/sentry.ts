import type { Logger } from "./logger.js";

interface ParsedSentryDsn {
  readonly endpoint: string;
  readonly publicKey: string;
}

let cachedDsn: ParsedSentryDsn | null | undefined;

function resolveSentryDsn(): ParsedSentryDsn | null {
  if (cachedDsn !== undefined) return cachedDsn;
  const raw = process.env["SENTRY_DSN"]?.trim();
  if (!raw) {
    cachedDsn = null;
    return null;
  }
  try {
    const parsed = new URL(raw);
    const projectId = parsed.pathname.replace(/^\/+/, "");
    const publicKey = parsed.username;
    if (!projectId || !publicKey) {
      cachedDsn = null;
      return null;
    }
    cachedDsn = {
      endpoint: `${parsed.protocol}//${parsed.host}/api/${projectId}/store/`,
      publicKey,
    };
    return cachedDsn;
  } catch {
    cachedDsn = null;
    return null;
  }
}

/**
 * Lightweight, zero-dependency Sentry event reporter activated only when
 * `SENTRY_DSN` is configured in the environment. Never logs or forwards secrets.
 */
export function reportExceptionToSentry(
  err: unknown,
  context: {
    readonly requestId?: string;
    readonly path?: string;
    readonly method?: string;
    readonly service?: string;
  },
  logger?: Logger,
): void {
  const dsn = resolveSentryDsn();
  if (!dsn) return;

  const errorObj =
    err instanceof Error ? err : new Error(typeof err === "string" ? err : "Unknown");
  const payload = {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: new Date().toISOString(),
    platform: "node",
    level: "error",
    environment: process.env["NODE_ENV"] ?? "development",
    server_name: context.service ?? "smartcampus-api",
    exception: {
      values: [
        {
          type: errorObj.name,
          value: errorObj.message.slice(0, 500),
        },
      ],
    },
    tags: {
      ...(context.requestId ? { request_id: context.requestId } : {}),
      ...(context.method ? { method: context.method } : {}),
      ...(context.path ? { route: context.path } : {}),
    },
  };

  void fetch(dsn.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=smartcampus/0.1, sentry_key=${dsn.publicKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3000),
  }).catch((sendErr: unknown) => {
    logger?.warn("sentry capture failed", {
      reason: sendErr instanceof Error ? sendErr.message : "unknown",
    });
  });
}
