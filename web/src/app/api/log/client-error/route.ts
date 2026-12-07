import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

const MAX_MESSAGE_LENGTH = 1000;
const MAX_STACK_LENGTH = 4000;
const MAX_CONTEXT_LENGTH = 200;

function field(value: unknown, limit: number): string | undefined {
  return typeof value === "string" && value.length > 0 ? value.slice(0, limit) : undefined;
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  }

  let user;
  try {
    user = await getSessionUser(request);
  } catch {
    return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 });
  }

  const value = body as Record<string, unknown>;
  const message = field(value.message, MAX_MESSAGE_LENGTH);
  if (!message) {
    return NextResponse.json({ error: "Pesan kesalahan wajib diisi." }, { status: 400 });
  }

  await logError("client_error", new Error(message), {
    userId: user.id,
    source: field(value.source, MAX_CONTEXT_LENGTH),
    path: field(value.path, MAX_CONTEXT_LENGTH),
    digest: field(value.digest, MAX_CONTEXT_LENGTH),
    stack: field(value.stack, MAX_STACK_LENGTH),
  });

  return new NextResponse(null, { status: 204 });
}
