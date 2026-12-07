import { NextRequest, NextResponse } from "next/server";
import { hashPassword, isSameOriginRequest, isValidSetupToken, registerOwner, setSessionCookie } from "@/lib/auth";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

function validInput(value: unknown): value is { email: string; displayName: string; password: string; setupToken: string } {
  if (!value || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  return typeof input.email === "string" && input.email.length <= 320 && /^[\x21-\x7e]+$/.test(input.email) &&
    typeof input.displayName === "string" && input.displayName.trim().length > 0 && input.displayName.trim().length <= 160 &&
    typeof input.password === "string" && input.password.length >= 12 && input.password.length <= 128 &&
    typeof input.setupToken === "string" && input.setupToken.length <= 512;
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 });
  }
  if (!validInput(input) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return NextResponse.json({ error: "Isi nama, email, dan kata sandi minimal 12 karakter." }, { status: 400 });
  }
  if (!isValidSetupToken(input.setupToken)) {
    return NextResponse.json({ error: "Kunci setup tidak valid." }, { status: 403 });
  }

  try {
    const result = await registerOwner({
      email: input.email.trim().toLowerCase(),
      displayName: input.displayName.trim(),
      passwordHash: await hashPassword(input.password),
    });
    if (!result) {
      return NextResponse.json({ error: "Akun pemilik sudah dibuat." }, { status: 409 });
    }
    const response = NextResponse.json({ status: "ok" }, { status: 201 });
    setSessionCookie(response, result.sessionToken);
    return response;
  } catch (error) {
    await logError("setup_failed", error);
    return NextResponse.json({ error: "Setup belum dapat diselesaikan." }, { status: 503 });
  }
}
