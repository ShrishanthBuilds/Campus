// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxyApiRequest, resolveServerApiBase, resolveServerApiBases } from "./server-api-proxy";

describe("resolveServerApiBase", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("uses local loopback default on localhost when unset", () => {
    vi.stubEnv("API_INTERNAL_URL", "");
    vi.stubEnv("API_BASE_URL", "");
    vi.stubEnv("BACKEND_URL", "");
    vi.stubEnv("SMARTCAMPUS_API_URL", "");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");

    expect(resolveServerApiBase("localhost:3010")).toEqual({
      ok: true,
      baseUrl: "http://127.0.0.1:4010",
    });
  });

  it("returns API_NOT_CONFIGURED on remote Render host when no upstream API URL is set", () => {
    vi.stubEnv("API_INTERNAL_URL", "");
    vi.stubEnv("API_BASE_URL", "");
    vi.stubEnv("BACKEND_URL", "");
    vi.stubEnv("SMARTCAMPUS_API_URL", "");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://localhost:4010");
    vi.stubEnv("NODE_ENV", "production");

    const res = resolveServerApiBase("smartcampus-web-c25i.onrender.com");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("API_NOT_CONFIGURED");
    }
  });

  it("resolves API_INTERNAL_URL including Render internal hostport without scheme", () => {
    vi.stubEnv("API_INTERNAL_URL", "smartcampus-api:10000");
    vi.stubEnv("NODE_ENV", "production");

    expect(resolveServerApiBase("smartcampus-web-c25i.onrender.com")).toEqual({
      ok: true,
      baseUrl: "http://smartcampus-api:10000",
    });
  });

  it("resolves public HTTPS Render API URLs cleanly", () => {
    vi.stubEnv("API_INTERNAL_URL", "");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://smartcampus-api-demo.onrender.com/");
    vi.stubEnv("NODE_ENV", "production");

    expect(resolveServerApiBase("smartcampus-web-c25i.onrender.com")).toEqual({
      ok: true,
      baseUrl: "https://smartcampus-api-demo.onrender.com",
    });
  });

  it("builds a deduplicated multi-backend failover pool from API_CORE_URL and API_FALLBACK_URLS", () => {
    vi.stubEnv("API_CORE_URL", "https://api-primary.onrender.com/");
    vi.stubEnv(
      "API_FALLBACK_URLS",
      "https://api-backup-1.onrender.com, http://localhost:4010, https://api-primary.onrender.com, https://api-backup-2.onrender.com/",
    );
    vi.stubEnv("NETLIFY", "true");
    vi.stubEnv("NODE_ENV", "production");

    expect(resolveServerApiBases("campusarc.netlify.app")).toEqual({
      ok: true,
      baseUrls: [
        "https://api-primary.onrender.com",
        "https://api-backup-1.onrender.com",
        "https://api-backup-2.onrender.com",
      ],
    });
  });
});

describe("proxyApiRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("omits upstream content-length header when forwarding responses", async () => {
    vi.stubEnv("API_CORE_URL", "https://api-primary.onrender.com");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: {
            "content-type": "application/json",
            "content-length": "999",
          },
        });
      }),
    );

    const req = new Request("https://campusarc.netlify.app/api/backend/health");
    const res = await proxyApiRequest(req, "/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-length")).toBeNull();
  });

  it("does not buffer oversized chunked JSON bodies beyond 262144 bytes for retry", async () => {
    vi.stubEnv("API_CORE_URL", "https://api-primary.onrender.com");
    vi.stubEnv("API_FALLBACK_URLS", "https://api-backup.onrender.com");
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(init?.body).toBeInstanceOf(ReadableStream);
      const text = await new Response(init?.body as BodyInit).text();
      expect(text.length).toBeGreaterThan(262_144);
      throw new Error("primary failed");
    });
    vi.stubGlobal("fetch", fetchMock);

    const bigPayload = JSON.stringify({ data: "a".repeat(300_000) });
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder().encode(bigPayload);
        controller.enqueue(enc.slice(0, 150_000));
        controller.enqueue(enc.slice(150_000));
        controller.close();
      },
    });
    const req = new Request("https://campusarc.netlify.app/api/backend/notes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const res = await proxyApiRequest(req, "/notes");
    expect(res.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const json = (await res.json()) as { error: { message: string } };
    expect(json.error.message).toContain("CampusArc API");
  });
});
