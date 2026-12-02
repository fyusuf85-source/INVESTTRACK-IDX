import Decimal from "decimal.js";
import type { RowDataPacket } from "mysql2/promise";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

function normalizeDate(value: string): string | null {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now()) return null;
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [rows] = await getDatabasePool().execute(
      `SELECT p.stock_id AS stockId, st.ticker, CAST(p.price AS CHAR) AS price,
              p.source_type AS sourceType, p.source_label AS sourceLabel,
              p.price_status AS status,
              DATE_FORMAT(p.observed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS observedAt
         FROM (
           SELECT point.*, ROW_NUMBER() OVER (PARTITION BY point.stock_id ORDER BY point.observed_at DESC, point.id DESC) AS row_num
             FROM stock_price_points point WHERE point.user_id = ?
         ) p JOIN stocks st ON st.id = p.stock_id AND st.user_id = ?
        WHERE p.row_num = 1 ORDER BY st.ticker`,
      [user.id, user.id],
    );
    return NextResponse.json({ prices: rows });
  } catch {
    return NextResponse.json({ error: "Harga saham belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  let user;
  try { user = await getSessionUser(request); } catch { return NextResponse.json({ error: "Layanan database belum tersedia." }, { status: 503 }); }
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data harga." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const stockId = typeof input.stockId === "string" ? input.stockId : "";
  const rawPrice = typeof input.price === "string" ? input.price : "";
  const sourceLabel = typeof input.sourceLabel === "string" ? input.sourceLabel.trim() : "";
  const status = input.status;
  const observedAt = typeof input.observedAt === "string" ? normalizeDate(input.observedAt) : null;
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(stockId) || !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,6})?$/.test(rawPrice) ||
      !new Decimal(rawPrice).greaterThan(0) || sourceLabel.length > 120 ||
      (status !== "fresh" && status !== "stale") || !observedAt) {
    return NextResponse.json({ error: "Periksa kode saham, harga, sumber, status, dan waktu pengamatan." }, { status: 400 });
  }

  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    const [stockRows] = await connection.execute<RowDataPacket[]>("SELECT ticker FROM stocks WHERE id = ? AND user_id = ?", [stockId, user.id]);
    if (!stockRows[0]) {
      await connection.rollback();
      return NextResponse.json({ error: "Kode saham tidak ditemukan." }, { status: 404 });
    }
    await connection.execute(
      `INSERT INTO stock_price_points (user_id, stock_id, price, source_type, source_label, price_status, observed_at)
       VALUES (?, ?, ?, 'manual', ?, ?, ?)`,
      [user.id, stockId, new Decimal(rawPrice).toFixed(6), sourceLabel || "Input manual", status, observedAt],
    );
    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
       VALUES (?, ?, 'stock_price', ?, 'manual_price_added', ?)`,
      [user.id, user.id, `${stockId}:${observedAt}`, JSON.stringify({ stockId, ticker: stockRows[0].ticker, price: rawPrice, sourceLabel: sourceLabel || "Input manual", status, observedAt })],
    );
    await connection.commit();
    return NextResponse.json({ status: "saved" }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Harga belum dapat disimpan." }, { status: 503 });
  } finally {
    connection.release();
  }
}
