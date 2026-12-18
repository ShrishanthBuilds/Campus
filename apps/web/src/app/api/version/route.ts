import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function resolveCurrentBuildId(): string {
  const fromEnv = process.env.NEXT_PUBLIC_BUILD_ID?.trim();
  const buildIdFile = path.join(process.cwd(), ".next", "BUILD_ID");
  if (existsSync(buildIdFile)) {
    try {
      const id = readFileSync(buildIdFile, "utf8").trim();
      if (id) return id;
    } catch {
      // Fall back to build-time env ID
    }
  }
  return fromEnv || "dev";
}

export function GET() {
  return NextResponse.json(
    { buildId: resolveCurrentBuildId() },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Cross-Origin-Resource-Policy": "cross-origin",
      },
    },
  );
}
