import { NextRequest, NextResponse } from "next/server";
import {
  clearFailedLogins,
  createSession,
  findOwnerByEmail,
  isLoginLocked,
  isSameOriginRequest,
  recordFailedLogin,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 });
  }
  if (!value || typeof value !== "object") {
    return NextResponse.json({ error: "Email atau kata sandi salah." }, { status: 401 });
  }
  const body = value as Record<string, unknown>;
  if (typeof body.email !== "string" || typeof body.password !== "string" || body.email.length > 320 || body.password.length > 128) {
    return NextResponse.json({ error: "Email atau kata sandi salah." }, { status: 401 });
  }
  const email = body.email.trim().toLowerCase();

  try {
    if (await isLoginLocked(email)) {
      return NextResponse.json({ error: "Terlalu banyak percobaan. Coba lagi beberapa saat." }, { status: 429 });
    }
    const owner = await findOwnerByEmail(email);
    const passwordValid = await verifyPassword(body.password, owner?.password_hash ?? null);
    if (!owner || !passwordValid) {
      await recordFailedLogin(email);
      return NextResponse.json({ error: "Email atau kata sandi salah." }, { status: 401 });
    }
    const token = await createSession(owner.id);
    await clearFailedLogins(email);
    const response = NextResponse.json({ status: "ok" });
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    await logError("login_failed", error, { email });
    return NextResponse.json({ error: "Login belum dapat diproses." }, { status: 503 });
  }
}
