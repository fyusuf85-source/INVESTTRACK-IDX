import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

interface SystemPosition extends RowDataPacket {
  stock_id: string;
  ticker: string;
  quantity_shares: string;
}

function money(value: string): string | null {
  if (!/^\d{1,24}(?:\.\d{1,6})?$/.test(value)) return null;
  try { return new Decimal(value).toDecimalPlaces(6).toFixed(6); } catch { return null; }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [rows] = await getDatabasePool().execute(
      `SELECT r.id, r.account_id AS accountId, a.account_label AS accountLabel, s.name AS securityName,
              DATE_FORMAT(r.as_of, '%Y-%m-%dT%H:%i:%s.%fZ') AS asOf,
              CAST(r.system_cash AS CHAR) AS systemCash, CAST(r.actual_cash AS CHAR) AS actualCash,
              CAST(r.cash_variance AS CHAR) AS cashVariance, r.status, r.note,
              (SELECT COUNT(*) FROM reconciliation_stock_items i WHERE i.reconciliation_id = r.id AND i.share_variance <> 0) AS stockDifferences
         FROM reconciliation_runs r
         JOIN security_accounts a ON a.id = r.account_id AND a.user_id = r.user_id
         JOIN securities s ON s.id = a.security_id AND a.user_id = s.user_id
        WHERE r.user_id = ? ORDER BY r.as_of DESC LIMIT 50`,
      [user.id],
    );
    return NextResponse.json({ reconciliations: rows });
  } catch {
    return NextResponse.json({ error: "Riwayat rekonsiliasi belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data rekonsiliasi." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const accountId = typeof input.accountId === "string" ? input.accountId : "";
  const actualCash = typeof input.actualCash === "string" ? money(input.actualCash) : null;
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(accountId) || !actualCash || note.length > 1000 || !Array.isArray(input.stocks)) {
    return NextResponse.json({ error: "Periksa akun, saldo kas aktual, catatan, dan jumlah saham aktual." }, { status: 400 });
  }
  const actuals = new Map<string, string>();
  for (const item of input.stocks) {
    if (!item || typeof item !== "object") return NextResponse.json({ error: "Data jumlah saham aktual tidak valid." }, { status: 400 });
    const row = item as Record<string, unknown>;
    if (typeof row.stockId !== "string" || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(row.stockId) ||
        typeof row.actualShares !== "string" || !/^\d{1,20}$/.test(row.actualShares) || actuals.has(row.stockId)) {
      return NextResponse.json({ error: "Kode saham harus unik dan jumlah aktual berupa lembar utuh." }, { status: 400 });
    }
    if (BigInt(row.actualShares) > 18_446_744_073_709_551_615n) return NextResponse.json({ error: "Jumlah saham terlalu besar." }, { status: 400 });
    actuals.set(row.stockId, row.actualShares);
  }

  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [accounts] = await connection.execute<RowDataPacket[]>(
      "SELECT id FROM security_accounts WHERE id = ? AND user_id = ? AND is_active = TRUE FOR UPDATE",
      [accountId, user.id],
    );
    if (!accounts[0]) {
      await connection.rollback();
      return NextResponse.json({ error: "Akun sekuritas tidak ditemukan atau tidak aktif." }, { status: 404 });
    }
    const [cashRows] = await connection.execute<Array<RowDataPacket & { system_cash: string }>>(
      `SELECT CAST(
          COALESCE((SELECT SUM(cash_delta) FROM cash_flow_events WHERE user_id = ? AND account_id = ? AND status = 'posted'), 0) +
          COALESCE((SELECT SUM(cash_delta) FROM stock_trades WHERE user_id = ? AND account_id = ? AND status = 'posted'), 0)
        AS CHAR) AS system_cash`,
      [user.id, accountId, user.id, accountId],
    );
    const systemCash = new Decimal(cashRows[0].system_cash).toDecimalPlaces(6).toFixed(6);
    const [positionRows] = await connection.execute<SystemPosition[]>(
      `SELECT p.stock_id, st.ticker, CAST(p.quantity_shares AS CHAR) AS quantity_shares
         FROM stock_positions p JOIN stocks st ON st.id = p.stock_id AND st.user_id = p.user_id
        WHERE p.user_id = ? AND p.account_id = ? ORDER BY st.ticker`,
      [user.id, accountId],
    );
    for (const position of positionRows) {
      if (!actuals.has(position.stock_id)) {
        await connection.rollback();
        return NextResponse.json({ error: `Isi jumlah aktual untuk ${position.ticker}.` }, { status: 400 });
      }
    }
    if (actuals.size > 0) {
      const ids = [...actuals.keys()];
      const placeholders = ids.map(() => "?").join(",");
      const [stockRows] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM stocks WHERE user_id = ? AND id IN (${placeholders})`,
        [user.id, ...ids],
      );
      if (stockRows.length !== ids.length) {
        await connection.rollback();
        return NextResponse.json({ error: "Salah satu kode saham tidak ditemukan." }, { status: 400 });
      }
    }

    const runId = randomUUID();
    const variance = new Decimal(actualCash).minus(systemCash).toDecimalPlaces(6).toFixed(6);
    const systemByStock = new Map(positionRows.map((row) => [row.stock_id, row.quantity_shares]));
    const shareDiffers = [...actuals.entries()].some(([stockId, shares]) => BigInt(shares) !== BigInt(systemByStock.get(stockId) ?? "0"));
    const status = new Decimal(variance).isZero() && !shareDiffers ? "resolved" : "open";
    await connection.execute(
      `INSERT INTO reconciliation_runs (id, user_id, account_id, as_of, system_cash, actual_cash, cash_variance, status, note)
       VALUES (?, ?, ?, UTC_TIMESTAMP(6), ?, ?, ?, ?, ?)`,
      [runId, user.id, accountId, systemCash, actualCash, variance, status, note || null],
    );
    for (const [stockId, actualShares] of actuals.entries()) {
      const systemShares = systemByStock.get(stockId) ?? "0";
      const shareVariance = (BigInt(actualShares) - BigInt(systemShares)).toString();
      await connection.execute(
        `INSERT INTO reconciliation_stock_items (reconciliation_id, user_id, account_id, stock_id, system_shares, actual_shares, share_variance)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [runId, user.id, accountId, stockId, systemShares, actualShares, shareVariance],
      );
    }
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
       VALUES (?, ?, 'reconciliation', ?, 'created', ?)`,
      [user.id, user.id, runId, JSON.stringify({ accountId, systemCash, actualCash, cashVariance: variance, stockCount: actuals.size, status })],
    );
    await connection.commit();
    return NextResponse.json({ reconciliationId: runId, systemCash, actualCash, cashVariance: variance, status }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Rekonsiliasi belum dapat disimpan." }, { status: 503 });
  } finally {
    connection.release();
  }
}
