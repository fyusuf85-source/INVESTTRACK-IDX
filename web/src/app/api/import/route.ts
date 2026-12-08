import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { createTrade, InsufficientPositionError, TradeValidationError } from "@/lib/trade-service";
import { logError } from "@/lib/log";
import { resolveSecurityId, resolveAccountId } from "@/lib/security-map";

export const runtime = "nodejs";

function stringField(value: unknown): string | null {
  return typeof value === "string" ? value.trim() : null;
}

async function sendTelegramNotification(message: string) {
  const token = process.env.TELEGRAM_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message }),
    });
  } catch (e) {
    console.error("Gagal kirim notifikasi Telegram:", e);
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  const batch = Array.isArray(body) ? body : body && typeof body === "object" && Array.isArray((body as Record<string, unknown>).transactions) ? (body as Record<string, unknown>).transactions as unknown[] : null;
  if (!batch || batch.length === 0) return NextResponse.json({ error: "Tidak ada transaksi untuk diimpor." }, { status: 400 });

  const results: Array<{ ok: boolean; error?: string; publicId?: string; duplicate?: boolean }> = [];
  const skipped: Array<{ symbol: string; reason: string }> = [];

  for (const raw of batch) {
    const value = raw as Record<string, unknown>;
    const symbol = stringField(value.symbol) ?? stringField(value.ticker);
    const side = stringField(value.side);
    const accountKey = stringField(value.accountId) ?? stringField(value.accountLabel) ?? stringField(value.account);
    const occurredAt = stringField(value.occurredAt) ?? stringField(value.date) ?? stringField(value.tanggal);
    const quantityShares = stringField(value.quantityShares) ?? stringField(value.quantity) ?? stringField(value.lembar);
    const unitPrice = stringField(value.unitPrice) ?? stringField(value.price) ?? stringField(value.harga);
    const feeSource = (stringField(value.feeSource) ?? "estimated") as "estimated" | "actual";
    const actualFeesRaw = value.actualFees && typeof value.actualFees === "object" ? (value.actualFees as Record<string, unknown>) : null;

    if (!symbol || (side !== "buy" && side !== "sell") || !accountKey || !occurredAt || !quantityShares || !unitPrice) {
      skipped.push({ symbol: symbol ?? "?", reason: "Field wajib tidak lengkap." });
      results.push({ ok: false, error: "Field wajib tidak lengkap." });
      continue;
    }

    try {
      const securityId = await resolveSecurityId(user.id, symbol);
      const accountId = await resolveAccountId(user.id, accountKey, securityId);
      const result = await createTrade(user.id, {
        idempotencyKey: stringField(value.idempotencyKey) ?? "",
        accountId,
        stockId: securityId,
        side: side as "buy" | "sell",
        occurredAt,
        quantityShares,
        unitPrice,
        feeSource,
        actualFees: actualFeesRaw ? {
          broker: stringField(actualFeesRaw.broker) ?? "",
          tax: stringField(actualFeesRaw.tax) ?? "",
          other: stringField(actualFeesRaw.other) ?? "",
        } : undefined,
        note: stringField(value.note),
        reasonCategory: stringField(value.reasonCategory),
      });
      results.push({ ok: true, publicId: result.publicId, duplicate: result.duplicate });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal menyimpan transaksi.";
      skipped.push({ symbol, reason: message });
      results.push({ ok: false, error: message });
    }
  }

  const importedCount = results.filter((r) => r.ok).length;
  if (importedCount > 0) {
    await sendTelegramNotification(`📢 InvestTrack: ${importedCount} transaksi baru telah diimpor oleh ${user.displayName || user.email}.`);
  }

  const failed = results.filter((r) => !r.ok).length;
  if (failed > 0) await logError("broker_import_failed", new Error(`Import dengan ${failed} transaksi gagal.`));
  return NextResponse.json({ imported: importedCount, failed, skipped, batchSize: batch.length });
}

export async function GET() {
  return NextResponse.json({ status: "ready", brokerFormat: "stockbit/ipot/ajaib-csv-json-compatible" });
}
