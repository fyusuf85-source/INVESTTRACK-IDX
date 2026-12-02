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
      "SELECT id, name, broker_name AS brokerName, is_active AS isActive FROM securities WHERE user_id = ? ORDER BY name",
      [user.id],
    );
    return NextResponse.json({ securities: rows });
  } catch {
    return NextResponse.json({ error: "Data sekuritas belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const user = await getSessionUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi nama sekuritas." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const brokerName = typeof input.brokerName === "string" ? input.brokerName.trim() : "";
  if (!name || name.length > 160 || brokerName.length > 160) {
    return NextResponse.json({ error: "Nama sekuritas wajib diisi dan maksimal 160 karakter." }, { status: 400 });
  }

  const id = randomUUID();
  const pool = getDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("INSERT INTO securities (id, user_id, name, broker_name) VALUES (?, ?, ?, ?)", [id, user.id, name, brokerName || null]);
    await connection.execute(
      "INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'security', ?, 'created', ?)",
      [user.id, user.id, id, JSON.stringify({ name, brokerName: brokerName || null })],
    );
    await connection.commit();
    return NextResponse.json({ security: { id, name, brokerName: brokerName || null } }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Sekuritas tidak dapat disimpan. Periksa apakah namanya sudah digunakan." }, { status: 409 });
  } finally {
    connection.release();
  }
}
