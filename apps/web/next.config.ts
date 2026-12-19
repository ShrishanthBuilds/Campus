import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * Load NEXT_PUBLIC_API_BASE_URL from `apps/web/.env.local` or the monorepo
 * root `.env` using Node 22's built-in `process.loadEnvFile` (handles quotes,
 * comments, `export`, and CRLF safely).
 */
function resolvePublicApiBaseUrl(): string | undefined {
  if (!process.env.NEXT_PUBLIC_API_BASE_URL) {
    const rootEnvPath = path.resolve(process.cwd(), "../../.env");
    if (existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
      try {
        process.loadEnvFile(rootEnvPath);
      } catch {
        // Ignore unreadable .env and fall back at runtime
      }
    }
  }
  const value = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
  return value && value.length > 0 ? value : undefined;
}

const resolvedPublicApiBaseUrl = resolvePublicApiBaseUrl();
const resolvedBuildId =
  process.env.NEXT_PUBLIC_BUILD_ID?.trim() ||
  process.env.RENDER_GIT_COMMIT?.slice(0, 12) ||
  `build-${Date.now()}`;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  generateBuildId: async () => resolvedBuildId,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "*.googleusercontent.com" },
    ],
  },
  env: {
    ...(resolvedPublicApiBaseUrl ? { NEXT_PUBLIC_API_BASE_URL: resolvedPublicApiBaseUrl } : {}),
    NEXT_PUBLIC_ENABLE_3D: process.env.NEXT_PUBLIC_ENABLE_3D ?? "true",
    NEXT_PUBLIC_BUILD_ID: resolvedBuildId,
  },
  async headers() {
    const baseHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-site" },
      { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    if (
      process.env.RENDER === "true" ||
      process.env.NETLIFY === "true" ||
      process.env.ENABLE_HSTS === "true"
    ) {
      baseHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
      });
    }
    return [
      {
        source: "/api/version",
        headers: [
          ...baseHeaders.filter((h) => h.key !== "Cross-Origin-Resource-Policy"),
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
      {
        source: "/((?!api/version$).*)",
        headers: baseHeaders,
      },
      {
        source: "/api/version",
        headers: [{ key: "Cross-Origin-Resource-Policy", value: "cross-origin" }],
      },
    ];
  },
};

export default nextConfig;
