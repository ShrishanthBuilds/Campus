import { NextResponse } from "next/server";
import { proxyApiRequest } from "../../../../lib/server-api-proxy";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set(["login", "register", "forgot-password", "reset-password"]);

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { ok: false, error: { code: "NOT_FOUND", message: "Unsupported auth action." } },
      { status: 404 },
    );
  }

  return proxyApiRequest(request, `/auth/${action}`);
}
