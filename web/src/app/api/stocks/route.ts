import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [rows] = await getDatabasePool().execute(
      `SELECT st.id, st.ticker, st.issuer_name AS issuerName, st.listing_status AS listingStatus,
              sc.id AS sectorId, sc.name AS sectorName
         FROM stocks st LEFT JOIN sectors sc ON sc.id = st.sector_id AND sc.user_id = st.user_id
        WHERE st.user_id = ? ORDER BY st.ticker`,
      [user.id],
    );
    return NextResponse.json({ stocks: rows });
  } catch {
    return NextResponse.json({ error: "Data saham belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const user = await getSessionUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data saham." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const ticker = typeof input.ticker === "string" ? input.ticker.trim().toUpperCase() : "";
  const issuerName = typeof input.issuerName === "string" ? input.issuerName.trim() : "";
  const sectorId = typeof input.sectorId === "string" && input.sectorId ? input.sectorId : null;
  if (!/^[A-Z0-9]{1,12}$/.test(ticker) || issuerName.length > 200) {
    return NextResponse.json({ error: "Kode saham wajib 1–12 karakter huruf/angka; nama emiten maksimal 200 karakter." }, { status: 400 });
  }

  const id = randomUUID();
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      "INSERT INTO stocks (id, user_id, sector_id, ticker, issuer_name) VALUES (?, ?, ?, ?, ?)",
      [id, user.id, sectorId, ticker, issuerName || null],
    );
    await connection.execute(
      "INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'stock', ?, 'created', ?)",
      [user.id, user.id, id, JSON.stringify({ ticker, issuerName: issuerName || null, sectorId })],
    );
    await connection.commit();
    return NextResponse.json({ stock: { id, ticker, issuerName: issuerName || null, sectorId } }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Saham tidak dapat disimpan. Periksa sektor dan kemungkinan kode duplikat." }, { status: 409 });
  } finally {
    connection.release();
  }
}
