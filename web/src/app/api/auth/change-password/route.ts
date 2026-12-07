import { NextRequest, NextResponse } from "next/server";
import { changePassword, isSameOriginRequest } from "@/lib/auth";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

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
    return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 });
  }

  const body = value as Record<string, unknown>;
  if (
    typeof body.currentPassword !== "string" ||
    typeof body.newPassword !== "string" ||
    body.currentPassword.length === 0 ||
    body.currentPassword.length > MAX_PASSWORD_LENGTH ||
    body.newPassword.length < MIN_PASSWORD_LENGTH ||
    body.newPassword.length > MAX_PASSWORD_LENGTH
  ) {
    return NextResponse.json(
      { error: `Kata sandi baru harus ${MIN_PASSWORD_LENGTH}–${MAX_PASSWORD_LENGTH} karakter.` },
      { status: 400 },
    );
  }
  if (body.currentPassword === body.newPassword) {
    return NextResponse.json(
      { error: "Kata sandi baru harus berbeda dari kata sandi saat ini." },
      { status: 400 },
    );
  }

  try {
    const result = await changePassword(request, body.currentPassword, body.newPassword);
    if (result.outcome === "unauthenticated") {
      return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    }
    if (result.outcome === "invalid-current-password") {
      return NextResponse.json({ error: "Kata sandi saat ini salah." }, { status: 401 });
    }
    return NextResponse.json({ status: "ok", sessionsRevoked: result.sessionsRevoked });
  } catch (error) {
    await logError("change_password_failed", error);
    return NextResponse.json({ error: "Kata sandi belum dapat diperbarui." }, { status: 503 });
  }
}
