import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
  try {
    const upstream = await fetch(`${apiBase}/auth/google/start?surface=web&format=json`, {
      method: "GET",
      cache: "no-store",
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
