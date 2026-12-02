import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { editTrade, InsufficientPositionError, TradeConflictError, TradeValidationError, voidTrade } from "@/lib/trade-service";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ publicId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi perubahan transaksi." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const { publicId } = await context.params;

  try {
    if (input.status === "voided") {
      if (typeof input.reason !== "string") return NextResponse.json({ error: "Alasan pembatalan wajib diisi." }, { status: 400 });
      await voidTrade(user.id, publicId, input.reason);
      return NextResponse.json({ status: "voided" });
    }
    if (typeof input.occurredAt !== "string" || typeof input.quantityShares !== "string" || typeof input.unitPrice !== "string") {
      return NextResponse.json({ error: "Tanggal, jumlah lembar, dan harga wajib diisi." }, { status: 400 });
    }
    const actualValue = input.actualFees;
    const actualFees = actualValue && typeof actualValue === "object"
      ? {
          broker: typeof (actualValue as Record<string, unknown>).broker === "string" ? (actualValue as Record<string, string>).broker : "",
          tax: typeof (actualValue as Record<string, unknown>).tax === "string" ? (actualValue as Record<string, string>).tax : "",
          other: typeof (actualValue as Record<string, unknown>).other === "string" ? (actualValue as Record<string, string>).other : "",
        }
      : undefined;
    await editTrade(user.id, publicId, {
      occurredAt: input.occurredAt,
      quantityShares: input.quantityShares,
      unitPrice: input.unitPrice,
      note: typeof input.note === "string" ? input.note.trim() || null : null,
      reasonCategory: typeof input.reasonCategory === "string" ? input.reasonCategory.trim() || null : null,
      actualFees,
    });
    return NextResponse.json({ status: "updated" });
  } catch (error) {
    if (error instanceof TradeValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof TradeConflictError) return NextResponse.json({ error: error.message }, { status: 409 });
    if (error instanceof InsufficientPositionError) return NextResponse.json({ error: "Perubahan membuat transaksi jual berikutnya melebihi kepemilikan.", requiredShares: error.requiredShares, availableShares: error.availableShares }, { status: 409 });
    return NextResponse.json({ error: "Perubahan belum dapat disimpan." }, { status: 503 });
  }
}
