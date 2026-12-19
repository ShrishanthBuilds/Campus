import { NextResponse } from "next/server";
import { resolveAiServiceBase, resolveServerApiBases } from "../../../../lib/server-api-proxy";

export const dynamic = "force-dynamic";

async function probe(url: string): Promise<"up" | "down"> {
  try {
    const res = await fetch(`${url}/health`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return res.ok ? "up" : "down";
  } catch {
    return "down";
  }
}

export async function GET(request: Request) {
  const incomingHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const corePool = resolveServerApiBases(incomingHost);
  const aiBase = resolveAiServiceBase(incomingHost);

  const [coreStatuses, aiStatus] = await Promise.all([
    corePool.ok
      ? Promise.all(corePool.baseUrls.map((u) => probe(u)))
      : Promise.resolve([] as ("up" | "down")[]),
    aiBase ? probe(aiBase) : Promise.resolve("unconfigured" as const),
  ]);

  const coreApi = !corePool.ok ? "unconfigured" : coreStatuses.includes("up") ? "up" : "down";

  return NextResponse.json(
    {
      ok: coreApi === "up",
      services: {
        coreApi,
        coreApiCount: corePool.ok ? corePool.baseUrls.length : 0,
        aiService: aiStatus,
      },
      checkedAt: new Date().toISOString(),
    },
    { status: coreApi === "up" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
