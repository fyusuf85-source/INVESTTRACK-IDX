import { randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;
const decimalPattern = /^\d{1,20}(?:\.\d{1,8})?$/;
function dateValue(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [issues] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      `SELECT r.id, r.issue_name AS issueName, st.id AS stockId, st.ticker, st.issuer_name AS issuerName,
              CAST(r.old_shares_ratio AS CHAR) AS oldSharesRatio, CAST(r.new_shares_ratio AS CHAR) AS newSharesRatio,
              CAST(r.subscription_price AS CHAR) AS subscriptionPrice, r.cum_date AS cumDate, r.ex_date AS exDate,
              DATE_FORMAT(r.recording_date,'%Y-%m-%d') AS recordingDate, r.subscription_deadline AS subscriptionDeadline,
              r.entitlement_rounding AS entitlementRounding, r.status,
              (SELECT COUNT(*) FROM rights_events e WHERE e.user_id = r.user_id AND e.rights_issue_id = r.id AND e.status = 'posted') AS eventCount
         FROM rights_issues r JOIN stocks st ON st.id = r.stock_id AND st.user_id = r.user_id
        WHERE r.user_id = ? ORDER BY COALESCE(r.cum_date, r.created_at) DESC, r.created_at DESC`, [user.id]);
    const [stocks] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      "SELECT id, ticker, issuer_name AS issuerName FROM stocks WHERE user_id = ? ORDER BY ticker", [user.id]);
    const [accounts] = await getDatabasePool().execute<Array<RowDataPacket & Record<string, unknown>>>(
      `SELECT a.id, a.account_label AS accountLabel, s.name AS securityName
         FROM security_accounts a JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
        WHERE a.user_id = ? AND a.is_active = TRUE ORDER BY s.name, a.account_label`, [user.id]);
    return NextResponse.json({ issues, stocks, accounts });
  } catch {
    return NextResponse.json({ error: "Data right issue belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data aksi right issue." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const stockId = typeof input.stockId === "string" ? input.stockId : "";
  const issueName = typeof input.issueName === "string" ? input.issueName.trim() : "";
  const oldRatio = typeof input.oldSharesRatio === "string" ? input.oldSharesRatio : "";
  const newRatio = typeof input.newSharesRatio === "string" ? input.newSharesRatio : "";
  const price = typeof input.subscriptionPrice === "string" ? input.subscriptionPrice : "";
  const roundingValue = input.entitlementRounding;
  const optionalDate = (key: string) => input[key] === "" || input[key] === null || input[key] === undefined ? null : dateValue(input[key]);
  const dateKeys = ["cumDate", "exDate", "recordingDate", "distributionDate", "tradingStartDate", "tradingEndDate", "subscriptionDeadline"];
  const dates = Object.fromEntries(dateKeys.map((key) => [key, optionalDate(key)]));
  if (!uuidPattern.test(stockId) || !issueName || issueName.length > 160 || !decimalPattern.test(oldRatio) || !decimalPattern.test(newRatio) || !decimalPattern.test(price) || Number(oldRatio) <= 0 || Number(newRatio) <= 0 || Number(price) <= 0 || !["official","down","nearest","up"].includes(String(roundingValue)) || dateKeys.some((key) => input[key] && !dates[key])) {
    return NextResponse.json({ error: "Periksa saham, nama aksi, rasio, harga tebus, dan tanggal." }, { status: 400 });
  }
  const rounding = String(roundingValue);
  const id = randomUUID();
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [stock] = await connection.execute<RowDataPacket[]>("SELECT id FROM stocks WHERE id = ? AND user_id = ? FOR UPDATE", [stockId, user.id]);
    if (!stock.length) { await connection.rollback(); return NextResponse.json({ error: "Saham tidak ditemukan." }, { status: 404 }); }
    await connection.execute(
      `INSERT INTO rights_issues (id, user_id, stock_id, issue_name, old_shares_ratio, new_shares_ratio, subscription_price, entitlement_rounding,
        cum_date, ex_date, recording_date, distribution_date, trading_start_date, trading_end_date, subscription_deadline,
        source_label, prospectus_url, note, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      [id, user.id, stockId, issueName, oldRatio, newRatio, price, rounding, dates.cumDate, dates.exDate, dates.recordingDate,
        dates.distributionDate, dates.tradingStartDate, dates.tradingEndDate, dates.subscriptionDeadline,
        typeof input.sourceLabel === "string" ? input.sourceLabel.slice(0, 255) : null,
        typeof input.prospectusUrl === "string" && input.prospectusUrl.length <= 2048 ? input.prospectusUrl || null : null,
        typeof input.note === "string" ? input.note.slice(0, 1000) || null : null]);
    await connection.execute("INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'rights_issue', ?, 'created', ?)", [user.id, user.id, id, JSON.stringify(input)]);
    await connection.commit();
    return NextResponse.json({ issueId: id }, { status: 201 });
  } catch (error) {
    await connection.rollback();
    if ((error as { code?: string }).code === "ER_NO_REFERENCED_ROW_2") return NextResponse.json({ error: "Saham tidak ditemukan." }, { status: 404 });
    return NextResponse.json({ error: "Aksi right issue belum dapat disimpan." }, { status: 503 });
  } finally { connection.release(); }
}
