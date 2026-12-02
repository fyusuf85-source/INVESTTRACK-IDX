import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";
import { replayRightsLedger, type RightsLedgerEvent } from "@/domain/rights-ledger";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const D = (value: string) => new Decimal(value);

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const { id } = await context.params;
    if (!uuidPattern.test(id)) return NextResponse.json({ error: "Aksi tidak ditemukan." }, { status: 404 });
    const [rows] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      `SELECT e.public_id AS publicId, e.account_id AS accountId, a.account_label AS accountLabel, s.name AS securityName,
              e.event_type AS eventType, DATE_FORMAT(e.occurred_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS occurredAt,
              CAST(e.right_quantity AS CHAR) AS rightQuantity, CAST(e.cash_delta AS CHAR) AS cashDelta,
              CAST(e.basis_cost_used AS CHAR) AS basisCostUsed, CAST(e.realized_pl AS CHAR) AS realizedPl, e.note, e.status
         FROM rights_events e JOIN security_accounts a ON a.id = e.account_id AND a.user_id = e.user_id
         JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
        WHERE e.user_id = ? AND e.rights_issue_id = ? ORDER BY e.occurred_at DESC, e.id DESC`, [user.id, id]);
    return NextResponse.json({ events: rows });
  } catch { return NextResponse.json({ error: "Event HMETD belum dapat dimuat." }, { status: 503 }); }
}

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  const { id } = await context.params;
  if (!uuidPattern.test(id)) return NextResponse.json({ error: "Aksi tidak ditemukan." }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data event HMETD." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const accountId = typeof input.accountId === "string" ? input.accountId : "";
  const eventType = input.eventType;
  const quantity = typeof input.quantity === "string" ? input.quantity : "";
  const cashAmount = typeof input.cashAmount === "string" ? input.cashAmount : "0";
  const occurredAtText = typeof input.occurredAt === "string" ? input.occurredAt : "";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  const date = new Date(occurredAtText);
  const occurredAt = /(?:Z|[+-]\d{2}:\d{2})$/i.test(occurredAtText) && Number.isFinite(date.getTime()) && date.getTime() <= Date.now()
    ? date.toISOString().replace("T", " ").replace("Z", "") : null;
  const supported = ["received", "purchased", "sold", "expired"];
  if (!uuidPattern.test(accountId) || !supported.includes(String(eventType)) || !/^\d{1,20}(?:\.\d{1,8})?$/.test(quantity) || D(quantity || "0").lte(0) || !/^\d{1,24}(?:\.\d{1,6})?$/.test(cashAmount) || D(cashAmount || "0").isNegative() || !occurredAt || note.length > 1000) {
    return NextResponse.json({ error: "Periksa akun, jenis event, jumlah hak, nilai kas, dan tanggal." }, { status: 400 });
  }
  const kind = eventType as "received" | "purchased" | "sold" | "expired";
  const cash = D(cashAmount || "0");
  if ((kind === "purchased" && cash.isZero()) || (kind === "sold" && cash.isZero()) || ((kind === "received" || kind === "expired") && !cash.isZero())) {
    return NextResponse.json({ error: "Event terima/hangus tidak memiliki kas; pembelian/penjualan harus memiliki nilai kas." }, { status: 400 });
  }
  const signedQuantity = kind === "sold" || kind === "expired" ? D(quantity).negated() : D(quantity);
  const cashDelta = kind === "purchased" ? cash.negated() : kind === "sold" ? cash : new Decimal(0);
  const idempotencyKey = request.headers.get("idempotency-key") ?? "";
  if (!uuidPattern.test(idempotencyKey)) return NextResponse.json({ error: "Kunci transaksi tidak valid." }, { status: 400 });
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [issueRows] = await connection.execute<Array<RowDataPacket & { id: string }>>("SELECT id FROM rights_issues WHERE id = ? AND user_id = ? FOR UPDATE", [id, user.id]);
    if (!issueRows.length) { await connection.rollback(); return NextResponse.json({ error: "Aksi right issue tidak ditemukan." }, { status: 404 }); }
    const [accounts] = await connection.execute<RowDataPacket[]>("SELECT id FROM security_accounts WHERE id = ? AND user_id = ? AND is_active = TRUE", [accountId, user.id]);
    if (!accounts.length) { await connection.rollback(); return NextResponse.json({ error: "Akun sekuritas tidak ditemukan." }, { status: 404 }); }
    const [existing] = await connection.execute<Array<RowDataPacket & { public_id: string }>>("SELECT public_id FROM rights_events WHERE user_id = ? AND idempotency_key = ?", [user.id, idempotencyKey]);
    if (existing[0]) { await connection.rollback(); return NextResponse.json({ eventId: existing[0].public_id, duplicate: true }); }
    const [previous] = await connection.execute<Array<RowDataPacket & { id: string; event_type: RightsLedgerEvent["eventType"]; occurred_at_iso: string; right_quantity: string; cash_delta: string; basis_delta: string; basis_cost_used: string }>>(
      `SELECT CAST(id AS CHAR) AS id, event_type, DATE_FORMAT(occurred_at,'%Y-%m-%dT%H:%i:%s.%fZ') AS occurred_at_iso,
              CAST(right_quantity AS CHAR) AS right_quantity, CAST(cash_delta AS CHAR) AS cash_delta,
              CAST(basis_delta AS CHAR) AS basis_delta, CAST(basis_cost_used AS CHAR) AS basis_cost_used
         FROM rights_events WHERE user_id=? AND rights_issue_id=? AND account_id=? AND status='posted' ORDER BY occurred_at,id FOR UPDATE`,
      [user.id, id, accountId]);
    const latestAt = previous.at(-1)?.occurred_at_iso;
    if (latestAt && new Date(occurredAt.replace(" ", "T") + "Z") < new Date(latestAt)) { await connection.rollback(); return NextResponse.json({ error: "Tanggal event harus sama atau sesudah event HMETD terakhir pada akun ini." }, { status: 409 }); }
    const priorState = replayRightsLedger(previous.map((event) => ({ id: event.id, occurredAt: event.occurred_at_iso, eventType: event.event_type, rightQuantity: event.right_quantity, cashDelta: event.cash_delta, basisDelta: event.basis_delta, basisCostUsed: event.basis_cost_used })));
    let basisCostUsed = new Decimal(0);
    let basisDelta = new Decimal(0);
    let realizedPl = new Decimal(0);
    if (signedQuantity.isNegative()) {
      if (signedQuantity.abs().greaterThan(priorState.quantity)) { await connection.rollback(); return NextResponse.json({ error: "Jumlah hak melebihi saldo HMETD yang tersedia di akun ini." }, { status: 409 }); }
      basisCostUsed = new Decimal(priorState.averageCost).mul(signedQuantity.abs()).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      basisDelta = basisCostUsed.negated();
      if (kind === "sold") realizedPl = cashDelta.minus(basisCostUsed);
      if (kind === "expired") realizedPl = basisCostUsed.negated();
    } else if (kind === "purchased") basisDelta = cash.abs();
    const eventId = randomUUID();
    await connection.execute(
      `INSERT INTO rights_events (public_id,user_id,rights_issue_id,account_id,idempotency_key,event_type,occurred_at,right_quantity,cash_delta,basis_delta,basis_cost_used,realized_pl,note)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [eventId,user.id,id,accountId,idempotencyKey,kind,occurredAt,signedQuantity.toFixed(8),cashDelta.toFixed(6),basisDelta.toFixed(6),basisCostUsed.toFixed(6),realizedPl.toFixed(6),note || null]);
    if (!cashDelta.isZero()) {
      await connection.execute(
        `INSERT INTO cash_flow_events (public_id, user_id, account_id, idempotency_key, event_type, occurred_at, amount, cash_delta, external_flow_delta, note)
         VALUES (?, ?, ?, ?, 'correction', ?, ?, ?, 0, ?)`,
        [randomUUID(), user.id, accountId, randomUUID(), occurredAt, cashDelta.abs().toFixed(6), cashDelta.toFixed(6), `HMETD: ${note || kind} (event ${eventId})`]);
    }
    await connection.execute("INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'rights_event', ?, 'created', ?)", [user.id, user.id, eventId, JSON.stringify({ issueId: id, accountId, eventType: kind, quantity, cashDelta: cashDelta.toFixed(6), occurredAt, note })]);
    await connection.commit();
    return NextResponse.json({ eventId, duplicate: false }, { status: 201 });
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") return NextResponse.json({ error: "Event duplikat; muat ulang daftar event." }, { status: 409 });
    return NextResponse.json({ error: "Event HMETD belum dapat disimpan." }, { status: 503 });
  } finally { connection.release(); }
}
