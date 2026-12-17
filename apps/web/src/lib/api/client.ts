import type { ApiResult, HealthPayload } from "@smartcampus/contracts";
import { SwrLruCache } from "../motion-algorithms";

const apiCache = new SwrLruCache<ApiResult<unknown>>(128);
let authListenerBound = false;
let cacheEnabled = !(typeof process !== "undefined" && Boolean(process.env.VITEST));

export function clearApiCache(): void {
  apiCache.clear();
}

export function setApiCacheEnabledForTest(enabled: boolean): void {
  cacheEnabled = enabled;
  if (!enabled) apiCache.clear();
}

export function getApiCacheStats() {
  return apiCache.getStats();
}

function bindAuthCacheInvalidation(): void {
  if (authListenerBound || typeof window === "undefined") return;
  authListenerBound = true;
  window.addEventListener("sc-auth-changed", () => {
    apiCache.clear();
  });
}

function resolveGetCacheWindow(path: string): { freshTtlMs: number; staleTtlMs: number } {
  if (path.includes("/messages") || path.startsWith("/health")) {
    return { freshTtlMs: 0, staleTtlMs: 0 };
  }
  if (path.startsWith("/onboarding/catalog") || path.startsWith("/academic/")) {
    return { freshTtlMs: 30_000, staleTtlMs: 120_000 };
  }
  if (path.startsWith("/auth/me")) {
    return { freshTtlMs: 6_000, staleTtlMs: 30_000 };
  }
  return { freshTtlMs: 4_000, staleTtlMs: 25_000 };
}

function invalidateAfterMutation(path: string): void {
  const seg = path.split("?")[0]?.split("/")[1] ?? "";
  if (seg === "auth" || seg === "onboarding" || seg === "students" || seg === "teachers") {
    apiCache.clear();
    return;
  }
  if (seg === "classes") {
    apiCache.invalidatePrefix("/classes");
    apiCache.invalidatePrefix("/events");
    apiCache.invalidatePrefix("/timetable");
    apiCache.invalidatePrefix("/assignments");
    apiCache.invalidatePrefix("/notifications");
    apiCache.invalidatePrefix("/auth/me");
    return;
  }
  if (seg === "approvals") {
    apiCache.invalidatePrefix("/approvals");
    apiCache.invalidatePrefix("/classes");
    apiCache.invalidatePrefix("/notifications");
    apiCache.invalidatePrefix("/auth/me");
    return;
  }
  if (seg) {
    apiCache.invalidatePrefix(`/${seg}`);
  }
  apiCache.invalidatePrefix("/notifications");
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export function apiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/+$/, "");

  if (typeof window !== "undefined" && !isLocalHostname(window.location.hostname)) {
    return "/api/backend";
  }

  if (configured && configured !== "same-origin") {
    if (typeof window !== "undefined" && isLocalHostname(window.location.hostname)) {
      try {
        const u = new URL(configured);
        if (isLocalHostname(u.hostname)) {
          u.hostname = window.location.hostname;
          return u.toString().replace(/\/+$/, "");
        }
      } catch {
        // Fall through
      }
    }
    return configured;
  }
  if (typeof window !== "undefined" && window.location.hostname === "127.0.0.1") {
    return "http://127.0.0.1:4010";
  }
  return "http://localhost:4010";
}

async function rawFetchJson<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${apiBaseUrl()}${path}`, {
      ...init,
      credentials: "include",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const text = await response.text();
    try {
      return JSON.parse(text) as ApiResult<T>;
    } catch {
      return {
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          message:
            response.status >= 500
              ? "SmartCampus API is currently unreachable. Please try again."
              : "Unexpected response from the SmartCampus API",
        },
      };
    }
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "Unable to reach the SmartCampus API" },
    };
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  bindAuthCacheInvalidation();
  const method = (init?.method ?? "GET").toUpperCase();

  if (method !== "GET") {
    const result = await rawFetchJson<T>(path, init);
    invalidateAfterMutation(path);
    return result;
  }

  const bypassCache = !cacheEnabled || init?.cache === "no-store" || Boolean(init?.signal);
  const { freshTtlMs, staleTtlMs } = resolveGetCacheWindow(path);

  const result = await apiCache.resolve(
    path,
    () => rawFetchJson<T>(path, init) as Promise<ApiResult<unknown>>,
    {
      freshTtlMs: cacheEnabled ? freshTtlMs : 0,
      staleTtlMs: cacheEnabled ? staleTtlMs : 0,
      bypassCache,
      shouldCache: (res) => cacheEnabled && res.ok === true && freshTtlMs > 0,
    },
  );
  return result as ApiResult<T>;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthPayload | null> {
  try {
    const response = await fetch(`${apiBaseUrl()}/health`, { signal, cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as HealthPayload;
  } catch {
    return null;
  }
}

export interface ProgressStageEvent {
  readonly stage: "reading" | "ai_thinking" | "parsing";
  readonly label: string;
}

/**
 * Send a request with `?stream=true` expecting newline-delimited stage/result events,
 * while transparently accepting standard JSON responses (such as errors or mocks).
 */
export async function streamProgressRequest<T>(
  path: string,
  init: RequestInit & { readonly fallbackErrorMessage?: string },
  onStage?: (event: ProgressStageEvent) => void,
): Promise<ApiResult<T>> {
  bindAuthCacheInvalidation();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${apiBaseUrl()}${path}${sep}stream=true`;
  const { fallbackErrorMessage, ...fetchInit } = init;
  try {
    const response = await fetch(url, {
      ...fetchInit,
      credentials: "include",
      cache: "no-store",
      headers: {
        Accept: "application/x-ndjson, application/json",
        ...(fetchInit.headers ?? {}),
      },
    });

    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/x-ndjson") || !response.body) {
      const text = await response.text();
      try {
        const parsed = JSON.parse(text) as ApiResult<T>;
        if ((fetchInit.method ?? "GET").toUpperCase() !== "GET") {
          invalidateAfterMutation(path);
        }
        return parsed;
      } catch {
        return {
          ok: false,
          error: {
            code: "INTERNAL_ERROR",
            message: fallbackErrorMessage ?? "Unexpected response from the SmartCampus API",
          },
        };
      }
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalResult: ApiResult<T> | null = null;

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      try {
        const msg = JSON.parse(line) as {
          type?: string;
          stage?: ProgressStageEvent["stage"];
          label?: string;
          payload?: ApiResult<T>;
        };
        if (msg.type === "stage" && msg.stage && msg.label) {
          onStage?.({ stage: msg.stage, label: msg.label });
        } else if (msg.type === "result" && msg.payload) {
          finalResult = msg.payload;
        }
      } catch {
        // Ignore malformed partial chunk
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        handleLine(buffer.slice(0, newlineIdx));
        buffer = buffer.slice(newlineIdx + 1);
        newlineIdx = buffer.indexOf("\n");
      }
    }
    if (buffer.trim()) {
      handleLine(buffer);
    }

    if (finalResult) {
      if ((fetchInit.method ?? "GET").toUpperCase() !== "GET") {
        invalidateAfterMutation(path);
      }
      return finalResult;
    }

    return {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: fallbackErrorMessage ?? "Stream ended without a final response.",
      },
    };
  } catch {
    return {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: fallbackErrorMessage ?? "Unable to reach the SmartCampus API",
      },
    };
  }
}
