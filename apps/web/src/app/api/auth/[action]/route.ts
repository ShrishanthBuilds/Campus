import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set(["login", "register", "forgot-password", "reset-password"]);

function resolveServerApiBase(): string {
  const raw =
    process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:4010";
  return raw.replace("://localhost:", "://127.0.0.1:").replace(/\/+$/, "");
}

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { ok: false, error: { code: "NOT_FOUND", message: "Unsupported auth action." } },
      { status: 404 },
    );
  }

  const apiBase = resolveServerApiBase();
  const body = await request.text();

  try {
    const upstream = await fetch(`${apiBase}/auth/${action}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    const payload = await upstream.json();
    const response = NextResponse.json(payload, {
      status: upstream.status,
      headers: {
        "Cache-Control": "no-store",
      },
    });

    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    for (const cookie of setCookies) {
      response.headers.append("Set-Cookie", cookie);
    }

    return response;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "UPSTREAM_UNAVAILABLE",
          message: "SmartCampus API is currently unreachable. Please try again.",
        },
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
