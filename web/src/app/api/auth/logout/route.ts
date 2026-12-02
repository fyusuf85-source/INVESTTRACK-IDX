import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, isSameOriginRequest, revokeSession } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }
  try {
    await revokeSession(request);
    const response = NextResponse.json({ status: "ok" });
    clearSessionCookie(response);
    return response;
  } catch {
    return NextResponse.json({ error: "Logout belum dapat diproses." }, { status: 503 });
  }
}
