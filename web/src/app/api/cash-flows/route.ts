import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

const flowTypes = ["starting_cash", "deposit", "withdrawal", "admin_fee", "interest", "other_income", "correction"] as const;
type FlowType = typeof flowTypes[number];

function mysqlDateTime(value: string): string | null {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() <= Date.now() ? date.toISOString().replace("T", " ").replace("Z", "") : null;
}

function fixedAmount(value: string): string | null {
  if (!/^-?\d{1,24}(?:\.\d{1,6})?$/.test(value)) return null;
  try {
    const amount = new Decimal(value);
    if (amount.isZero() || amount.decimalPlaces() > 6) return null;
    return amount.toDecimalPlaces(6).toFixed(6);
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const accountId = request.nextUrl.searchParams.get("accountId");
    const accountWhere = accountId ? "AND a.id = ?" : "";
    const eventWhere = accountId ? "AND account_id = ?" : "";
    const balanceParams = accountId
      ? [user.id, accountId, user.id, accountId, user.id, accountId]
      : [user.id, user.id, user.id];
    const [balances] = await getDatabasePool().execute(
      `SELECT a.id AS accountId, a.account_label AS accountLabel, s.name AS securityName,
              CAST(COALESCE(cf.cash_total, 0) + COALESCE(tr.cash_total, 0) AS CHAR) AS systemCash,
              CAST(COALESCE(cf.external_total, 0) AS CHAR) AS netExternalCapital
         FROM security_accounts a
         JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
         LEFT JOIN (
           SELECT account_id, SUM(cash_delta) AS cash_total, SUM(external_flow_delta) AS external_total
             FROM cash_flow_events WHERE user_id = ? AND status = 'posted' ${eventWhere} GROUP BY account_id
         ) cf ON cf.account_id = a.id
         LEFT JOIN (
           SELECT account_id, SUM(cash_delta) AS cash_total FROM stock_trades
            WHERE user_id = ? AND status = 'posted' ${eventWhere} GROUP BY account_id
         ) tr ON tr.account_id = a.id
        WHERE a.user_id = ? ${accountWhere}
        ORDER BY s.name, a.account_label`,
      balanceParams,
    );
    const eventParams = accountId ? [user.id, accountId] : [user.id];
    const [events] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      `SELECT e.public_id AS publicId, e.account_id AS accountId, a.account_label AS accountLabel,
              s.name AS securityName, e.event_type AS eventType,
              DATE_FORMAT(e.occurred_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS occurredAt,
              CAST(e.amount AS CHAR) AS amount, CAST(e.cash_delta AS CHAR) AS cashDelta,
              CAST(e.external_flow_delta AS CHAR) AS externalFlowDelta, e.note, e.status
         FROM cash_flow_events e
         JOIN security_accounts a ON a.id = e.account_id AND a.user_id = e.user_id
         JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
        WHERE e.user_id = ? ${eventWhere}
        ORDER BY e.occurred_at DESC, e.id DESC LIMIT 100`,
      eventParams,
    );
    return NextResponse.json({ balances, events });
  } catch {
    return NextResponse.json({ error: "Data arus kas belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data arus kas." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const accountId = typeof input.accountId === "string" ? input.accountId : "";
  const eventType = input.eventType;
  const occurredAt = typeof input.occurredAt === "string" ? mysqlDateTime(input.occurredAt) : null;
  const rawAmount = typeof input.amount === "string" ? input.amount : "";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(accountId) || !flowTypes.includes(eventType as FlowType) || !occurredAt || note.length > 1000) {
    return NextResponse.json({ error: "Periksa akun, jenis arus kas, tanggal, dan catatan." }, { status: 400 });
  }
  const normalizedEventType = eventType as FlowType;

  let amount: string;
  let cashDelta: string;
  let externalFlowDelta = "0.000000";
  if (normalizedEventType === "correction") {
    const signed = fixedAmount(rawAmount);
    if (!signed) return NextResponse.json({ error: "Koreksi harus berupa nilai rupiah positif atau negatif." }, { status: 400 });
    const signedDecimal = new Decimal(signed);
    amount = signedDecimal.abs().toFixed(6);
    cashDelta = signed;
  } else {
    const positive = fixedAmount(rawAmount);
    if (!positive || new Decimal(positive).lessThan(0)) return NextResponse.json({ error: "Jumlah harus lebih besar dari nol." }, { status: 400 });
    amount = new Decimal(positive).abs().toFixed(6);
    const negative = normalizedEventType === "withdrawal" || normalizedEventType === "admin_fee";
    cashDelta = negative ? new Decimal(amount).negated().toFixed(6) : amount;
    if (normalizedEventType === "starting_cash" || normalizedEventType === "deposit" || normalizedEventType === "withdrawal") externalFlowDelta = cashDelta;
  }

  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(idempotencyKey)) return NextResponse.json({ error: "Kunci transaksi tidak valid." }, { status: 400 });
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [accountRows] = await connection.execute<RowDataPacket[]>(
      "SELECT id FROM security_accounts WHERE id = ? AND user_id = ? AND is_active = TRUE FOR UPDATE",
      [accountId, user.id],
    );
    if (!accountRows[0]) {
      await connection.rollback();
      return NextResponse.json({ error: "Akun sekuritas tidak ditemukan atau tidak aktif." }, { status: 404 });
    }
    const [existing] = await connection.execute<Array<RowDataPacket & { public_id: string }>>(
      "SELECT public_id FROM cash_flow_events WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
      [user.id, idempotencyKey],
    );
    if (existing[0]) {
      await connection.rollback();
      return NextResponse.json({ eventId: existing[0].public_id, duplicate: true }, { status: 200 });
    }
    const publicId = randomUUID();
    await connection.execute(
      `INSERT INTO cash_flow_events (public_id, user_id, account_id, idempotency_key, event_type, occurred_at, amount, cash_delta, external_flow_delta, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [publicId, user.id, accountId, idempotencyKey, normalizedEventType, occurredAt, amount, cashDelta, externalFlowDelta, note || null],
    );
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
       VALUES (?, ?, 'cash_flow', ?, 'created', ?)`,
      [user.id, user.id, publicId, JSON.stringify({ accountId, eventType: normalizedEventType, occurredAt, amount, cashDelta, externalFlowDelta, note: note || null })],
    );
    await connection.commit();
    return NextResponse.json({ eventId: publicId, duplicate: false }, { status: 201 });
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      const [rows] = await getDatabasePool().execute<Array<RowDataPacket & { public_id: string }>>(
        "SELECT public_id FROM cash_flow_events WHERE user_id = ? AND idempotency_key = ? LIMIT 1",
        [user.id, idempotencyKey],
      );
      if (rows[0]) return NextResponse.json({ eventId: rows[0].public_id, duplicate: true }, { status: 200 });
    }
    return NextResponse.json({ error: "Arus kas belum dapat disimpan." }, { status: 503 });
  } finally {
    connection.release();
  }
}
