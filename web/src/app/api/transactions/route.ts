import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { createTrade, InsufficientPositionError, TradeValidationError } from "@/lib/trade-service";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

function stringField(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const query = request.nextUrl.searchParams;
    const accountId = query.get("accountId");
    const stockId = query.get("stockId");
    const limit = Math.min(200, Math.max(1, Number.parseInt(query.get("limit") ?? "100", 10) || 100));
    const offset = Math.max(0, Number.parseInt(query.get("offset") ?? "0", 10) || 0);
    const conditions = ["t.user_id = ?"];
    const params: Array<string | number> = [user.id];
    if (accountId) { conditions.push("t.account_id = ?"); params.push(accountId); }
    if (stockId) { conditions.push("t.stock_id = ?"); params.push(stockId); }
    params.push(limit, offset);
    const [rows] = await getDatabasePool().execute(
      `SELECT t.public_id AS publicId, t.side, t.entry_kind AS entryKind, t.status,
              DATE_FORMAT(t.occurred_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS occurredAt,
              CAST(t.quantity_shares AS CHAR) AS quantityShares, t.lot_size_snapshot AS lotSize,
              CAST(t.unit_price AS CHAR) AS unitPrice, CAST(t.gross_amount AS CHAR) AS grossAmount,
              CAST(t.broker_fee_amount AS CHAR) AS brokerFee, CAST(t.tax_amount AS CHAR) AS tax,
              CAST(t.other_fee_amount AS CHAR) AS otherFee, CAST(t.cash_delta AS CHAR) AS cashDelta,
              CAST(t.broker_fee_amount + t.tax_amount + t.other_fee_amount AS CHAR) AS totalFees,
              CAST(t.cost_basis_sold AS CHAR) AS costBasisSold, CAST(t.realized_pl AS CHAR) AS realizedPl,
              t.fee_source AS feeSource, t.note, t.reason_category AS reasonCategory,
              t.account_id AS accountId, a.account_label AS accountLabel, s.name AS securityName,
              t.stock_id AS stockId, st.ticker
         FROM stock_trades t
         JOIN security_accounts a ON a.id = t.account_id AND a.user_id = t.user_id
         JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
         JOIN stocks st ON st.id = t.stock_id AND st.user_id = t.user_id
        WHERE ${conditions.join(" AND ")}
        ORDER BY t.occurred_at DESC, t.id DESC LIMIT ? OFFSET ?`,
      params,
    );
    return NextResponse.json({ transactions: rows, limit, offset });
  } catch (error) {
    await logError("transactions_list_failed", error);
    return NextResponse.json({ error: "Data transaksi belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data transaksi." }, { status: 400 });
  const value = body as Record<string, unknown>;
  const side = value.side;
  const feeSource = value.feeSource ?? "estimated";
  const actualFeesValue = value.actualFees;
  const actualFees = actualFeesValue && typeof actualFeesValue === "object"
    ? {
        broker: stringField((actualFeesValue as Record<string, unknown>).broker) ?? "",
        tax: stringField((actualFeesValue as Record<string, unknown>).tax) ?? "",
        other: stringField((actualFeesValue as Record<string, unknown>).other) ?? "",
      }
    : undefined;

  if ((side !== "buy" && side !== "sell") || (feeSource !== "estimated" && feeSource !== "actual") ||
      !stringField(value.accountId) || !stringField(value.stockId) || !stringField(value.occurredAt) ||
      !stringField(value.quantityShares) || !stringField(value.unitPrice)) {
    return NextResponse.json({ error: "Lengkapi akun, saham, aksi, waktu, jumlah lembar, dan harga." }, { status: 400 });
  }

  try {
    const result = await createTrade(user.id, {
      idempotencyKey: request.headers.get("idempotency-key") ?? "",
      accountId: value.accountId as string,
      stockId: value.stockId as string,
      side,
      occurredAt: value.occurredAt as string,
      quantityShares: value.quantityShares as string,
      unitPrice: value.unitPrice as string,
      feeSource,
      actualFees,
      note: stringField(value.note)?.trim() || null,
      reasonCategory: stringField(value.reasonCategory)?.trim() || null,
    });
    return NextResponse.json({ transactionId: result.publicId, duplicate: result.duplicate }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    if (error instanceof TradeValidationError) return NextResponse.json({ error: error.message }, { status: 400 });
    if (error instanceof InsufficientPositionError) return NextResponse.json({ error: "Jumlah jual melebihi kepemilikan pada akun ini.", requiredShares: error.requiredShares, availableShares: error.availableShares }, { status: 409 });
    await logError("transaction_create_failed", error);
    return NextResponse.json({ error: "Transaksi belum dapat disimpan." }, { status: 503 });
  }
}
