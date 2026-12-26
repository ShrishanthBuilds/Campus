import { NextResponse } from "next/server";

const DEFAULT_LOCAL_API_BASE = "http://127.0.0.1:4010";
const DEFAULT_UPSTREAM_TIMEOUT_MS = 55_000;
const MAX_BUFFERED_JSON_BYTES = 262_144;

function readRuntimeEnv(key: string): string | undefined {
  // Dynamic property lookup prevents Next.js build-time dead-code replacement.
  const env = process.env as Record<string, string | undefined>;
  const val = env[key]?.trim();
  return val && val.length > 0 ? val : undefined;
}

export function isLoopbackHostname(rawHost: string | null | undefined): boolean {
  if (!rawHost) return false;
  const host =
    rawHost
      .toLowerCase()
      .split(":")[0]
      ?.replace(/^\[|\]$/g, "") ?? "";
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function normalizeUpstreamUrl(raw: string): string | null {
  if (raw === "same-origin" || raw.startsWith("/")) {
    return null;
  }
  let candidate = raw.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(candidate)) {
    const scheme =
      isLoopbackHostname(candidate) || !candidate.includes(".") || candidate.endsWith(".internal")
        ? "http://"
        : "https://";
    candidate = `${scheme}${candidate}`;
  }
  return candidate.replace("://localhost:", "://127.0.0.1:");
}

export type ServerApiResolution =
  | { readonly ok: true; readonly baseUrl: string }
  | { readonly ok: false; readonly code: "API_NOT_CONFIGURED"; readonly message: string };

export type ServerApiPoolResolution =
  | { readonly ok: true; readonly baseUrls: readonly string[] }
  | { readonly ok: false; readonly code: "API_NOT_CONFIGURED"; readonly message: string };

function pushUniqueUrl(
  target: string[],
  seen: Set<string>,
  raw: string | undefined,
  incomingHost: string | null | undefined,
  isLocalIncoming: boolean,
): void {
  if (!raw) return;
  const normalized = normalizeUpstreamUrl(raw.trim());
  if (!normalized) return;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return;
    }
    if (!isLocalIncoming && incomingHost && isLoopbackHostname(parsed.hostname)) {
      // Ignore localhost fallback baked into production bundles when serving remote traffic.
      return;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      target.push(normalized);
    }
  } catch {
    // Ignore malformed URL entries cleanly.
  }
}

export function resolveServerApiBases(incomingHost?: string | null): ServerApiPoolResolution {
  const isLocalIncoming = isLoopbackHostname(incomingHost);
  const resolved: string[] = [];
  const seen = new Set<string>();

  const primaryCandidates = [
    readRuntimeEnv("API_CORE_URL"),
    readRuntimeEnv("API_INTERNAL_URL"),
    readRuntimeEnv("API_BASE_URL"),
    readRuntimeEnv("BACKEND_URL"),
    readRuntimeEnv("SMARTCAMPUS_API_URL"),
    readRuntimeEnv("NEXT_PUBLIC_API_BASE_URL"),
  ];
  for (const raw of primaryCandidates) {
    pushUniqueUrl(resolved, seen, raw, incomingHost, isLocalIncoming);
  }

  const fallbackRaw = readRuntimeEnv("API_FALLBACK_URLS");
  if (fallbackRaw) {
    for (const part of fallbackRaw.split(",")) {
      pushUniqueUrl(resolved, seen, part, incomingHost, isLocalIncoming);
    }
  }

  if (resolved.length > 0) {
    return { ok: true, baseUrls: resolved };
  }

  const isRemoteProduction =
    readRuntimeEnv("NODE_ENV") === "production" && Boolean(incomingHost) && !isLocalIncoming;

  if (
    isRemoteProduction ||
    ((readRuntimeEnv("RENDER") || readRuntimeEnv("NETLIFY")) && !isLocalIncoming)
  ) {
    return {
      ok: false,
      code: "API_NOT_CONFIGURED",
      message:
        "CampusArc API URL is not configured on the web server. Set API_CORE_URL or API_INTERNAL_URL (plus optional API_FALLBACK_URLS) in your Netlify or Render dashboard.",
    };
  }

  return { ok: true, baseUrls: [DEFAULT_LOCAL_API_BASE] };
}

export function resolveServerApiBase(incomingHost?: string | null): ServerApiResolution {
  const pool = resolveServerApiBases(incomingHost);
  if (!pool.ok) return pool;
  return { ok: true, baseUrl: pool.baseUrls[0]! };
}

export function resolveAiServiceBase(incomingHost?: string | null): string | null {
  const isLocalIncoming = isLoopbackHostname(incomingHost);
  const candidates = [readRuntimeEnv("AI_SERVICE_INTERNAL_URL"), readRuntimeEnv("AI_SERVICE_URL")];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    pushUniqueUrl(out, seen, raw, incomingHost, isLocalIncoming);
  }
  return out[0] ?? null;
}

function buildForwardHeaders(request: Request): Headers {
  const headers = new Headers();
  const forwardNames = [
    "cookie",
    "content-type",
    "authorization",
    "accept",
    "origin",
    "referer",
    "x-request-id",
    "user-agent",
  ];
  for (const name of forwardNames) {
    const val = request.headers.get(name);
    if (val) {
      headers.set(name, val);
    }
  }

  if (!headers.has("origin")) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const proto =
      request.headers.get("x-forwarded-proto") ??
      (host && !isLoopbackHostname(host) ? "https" : "http");
    if (host) {
      headers.set("origin", `${proto}://${host}`);
    }
  }

  const forwardedHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (forwardedHost && !headers.has("x-forwarded-host")) {
    headers.set("x-forwarded-host", forwardedHost);
  }
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto && !headers.has("x-forwarded-proto")) {
    headers.set("x-forwarded-proto", forwardedProto);
  }

  // Bypass ngrok free-tier HTML interstitial when proxying to a local tunnel.
  headers.set("ngrok-skip-browser-warning", "1");

  return headers;
}

function copyUpstreamHeaders(upstream: Response): Headers {
  const resHeaders = new Headers();
  const copyNames = [
    "content-type",
    "content-disposition",
    "x-request-id",
  ];
  for (const name of copyNames) {
    const val = upstream.headers.get(name);
    if (val) {
      resHeaders.set(name, val);
    }
  }
  const location = upstream.headers.get("location");
  if (location) {
    const trimmed = location.trim();
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      resHeaders.set("location", trimmed);
    } else {
      try {
        const parsedLoc = new URL(trimmed);
        if (parsedLoc.protocol === "http:" || parsedLoc.protocol === "https:") {
          resHeaders.set("location", trimmed);
        }
      } catch {
        // Drop invalid or dangerous Location schemes.
      }
    }
  }
  resHeaders.set("Cache-Control", upstream.headers.get("cache-control") ?? "no-store");

  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    resHeaders.append("Set-Cookie", cookie);
  }
  if (setCookies.length === 0) {
    const single = upstream.headers.get("set-cookie");
    if (single) resHeaders.append("Set-Cookie", single);
  }
  return resHeaders;
}

async function readJsonBodyWithLimit(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<{
  readonly bufferedBody?: ArrayBuffer;
  readonly streamBody?: ReadableStream<Uint8Array>;
  readonly canRetryBody: boolean;
}> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      let prefixSent = false;
      const streamBody = new ReadableStream<Uint8Array>({
        async pull(controller) {
          if (!prefixSent) {
            prefixSent = true;
            for (const chunk of chunks) {
              controller.enqueue(chunk);
            }
            return;
          }
          const next = await reader.read();
          if (next.done) {
            controller.close();
            return;
          }
          if (next.value) {
            controller.enqueue(next.value);
          }
        },
        async cancel(reason) {
          await reader.cancel(reason);
        },
      });
      return { streamBody, canRetryBody: false };
    }
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bufferedBody: combined.buffer, canRetryBody: true };
}

export async function proxyApiRequest(
  request: Request,
  upstreamPathWithQuery: string,
  options?: { readonly timeoutMs?: number },
): Promise<Response> {
  const incomingHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const pool = resolveServerApiBases(incomingHost);
  if (!pool.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: pool.code,
          message: pool.message,
        },
      },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const normalizedPath = `${upstreamPathWithQuery.startsWith("/") ? "" : "/"}${upstreamPathWithQuery}`;
  const method = request.method.toUpperCase();
  const headers = buildForwardHeaders(request);
  const isSseStream =
    method === "GET" &&
    ((request.headers.get("accept") ?? "").includes("text/event-stream") ||
      upstreamPathWithQuery.split("?")[0]?.endsWith("/stream") === true);
  const timeoutMs = options?.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

  const hasBody = method !== "GET" && method !== "HEAD" && request.body !== null;
  const contentLengthRaw = request.headers.get("content-length");
  const parsedContentLength = contentLengthRaw !== null ? Number(contentLengthRaw) : NaN;
  const knownSmallContentLength =
    Number.isFinite(parsedContentLength) && parsedContentLength >= 0
      ? parsedContentLength <= MAX_BUFFERED_JSON_BYTES
      : true;
  const isJsonBody = request.headers.get("content-type")?.includes("application/json") ?? false;

  let bufferedBody: ArrayBuffer | undefined;
  let passthroughBody: ReadableStream<Uint8Array> | null = request.body;
  let canRetryBody = !hasBody;

  if (hasBody && isJsonBody && knownSmallContentLength && request.body) {
    const readResult = await readJsonBodyWithLimit(request.body, MAX_BUFFERED_JSON_BYTES);
    bufferedBody = readResult.bufferedBody;
    passthroughBody = readResult.streamBody ?? null;
    canRetryBody = readResult.canRetryBody;
  }

  const attemptFetch = async (baseUrl: string): Promise<Response> => {
    const fetchInit: RequestInit & { duplex?: "half" } = {
      method,
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: isSseStream ? request.signal : AbortSignal.timeout(timeoutMs),
    };
    if (bufferedBody !== undefined) {
      fetchInit.body = bufferedBody;
    } else if (hasBody && passthroughBody !== null) {
      fetchInit.body = passthroughBody;
      fetchInit.duplex = "half";
    }
    return fetch(`${baseUrl}${normalizedPath}`, fetchInit);
  };

  for (let i = 0; i < pool.baseUrls.length; i++) {
    const baseUrl = pool.baseUrls[i]!;
    const hasFallback = i + 1 < pool.baseUrls.length && canRetryBody;
    try {
      let upstream = await attemptFetch(baseUrl);
      const isTransientGateway =
        (upstream.status === 502 || upstream.status === 503) &&
        !(upstream.headers.get("content-type") ?? "").includes("application/json");

      if (isTransientGateway && hasFallback) {
        continue;
      }
      if (isTransientGateway && canRetryBody) {
        if (request.signal.aborted) break;
        await new Promise<void>((resolve) => {
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(() => {
            request.signal.removeEventListener("abort", onAbort);
            resolve();
          }, 1500);
          request.signal.addEventListener("abort", onAbort, { once: true });
        });
        if (request.signal.aborted) break;
        upstream = await attemptFetch(baseUrl);
      }

      if (
        upstream.status >= 500 &&
        !(upstream.headers.get("content-type") ?? "").includes("application/json")
      ) {
        if (hasFallback) {
          continue;
        }
        return NextResponse.json(
          {
            ok: false,
            error: {
              code: "UPSTREAM_UNAVAILABLE",
              message:
                "CampusArc API is currently waking up or unreachable. Please try again in a few seconds.",
            },
          },
          { status: 502, headers: { "Cache-Control": "no-store" } },
        );
      }

      return new NextResponse(upstream.body, {
        status: upstream.status,
        headers: copyUpstreamHeaders(upstream),
      });
    } catch {
      if (hasFallback) {
        continue;
      }
      break;
    }
  }

  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "UPSTREAM_UNAVAILABLE",
        message: "CampusArc API is currently unreachable. Please try again.",
      },
    },
    { status: 502, headers: { "Cache-Control": "no-store" } },
  );
}
