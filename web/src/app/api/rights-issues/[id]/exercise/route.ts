import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { exerciseRights, TradeConflictError, TradeValidationError } from "@/lib/trade-service";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  const { id: issueId } = await context.params;
  if (!uuidPattern.test(issueId)) return NextResponse.json({ error: "Aksi HMETD tidak ditemukan." }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi detail penebusan." }, { status: 400 });
  const input = body as Record<string, unknown>;
  if (typeof input.accountId !== "string" || typeof input.quantity !== "string" || typeof input.occurredAt !== "string") return NextResponse.json({ error: "Lengkapi akun, jumlah hak, dan tanggal tebus." }, { status: 400 });
  try {
    const result = await exerciseRights(user.id, {
      idempotencyKey: request.headers.get("idempotency-key") ?? "", issueId,
      accountId: input.accountId, quantity: input.quantity, occurredAt: input.occurredAt,
      note: typeof input.note === "string" ? input.note.trim() || null : null,
    });
    return NextResponse.json({ eventId: result.publicId, duplicate: result.duplicate, sharesIssued: result.sharesIssued, rightsBasisTransferred: result.rightsBasisTransferred }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    if (error instanceof TradeValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof TradeConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ error: "Penebusan HMETD belum dapat disimpan." }, { status: 503 });
  }
}
