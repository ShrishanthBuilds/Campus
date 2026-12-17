import { NextResponse } from "next/server";
import { proxyApiRequest } from "../../../../lib/server-api-proxy";

export const dynamic = "force-dynamic";

async function handleProxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (path.some((segment) => segment === ".." || segment === ".")) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "Invalid path." } },
      { status: 400 },
    );
  }

  const reqUrl = new URL(request.url);
  const encodedPath = path.map((segment) => encodeURIComponent(segment)).join("/");
  return proxyApiRequest(request, `/${encodedPath}${reqUrl.search}`);
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
export const OPTIONS = handleProxy;
