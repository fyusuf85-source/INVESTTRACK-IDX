import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [rows] = await getDatabasePool().execute("SELECT id, name FROM sectors WHERE user_id = ? ORDER BY name", [user.id]);
    return NextResponse.json({ sectors: rows });
  } catch {
    return NextResponse.json({ error: "Data sektor belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const user = await getSessionUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  const name = body && typeof body === "object" && "name" in body && typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 120) return NextResponse.json({ error: "Nama sektor wajib diisi dan maksimal 120 karakter." }, { status: 400 });

  const id = randomUUID();
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute("INSERT INTO sectors (id, user_id, name) VALUES (?, ?, ?)", [id, user.id, name]);
    await connection.execute(
      "INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'sector', ?, 'created', ?)",
      [user.id, user.id, id, JSON.stringify({ name })],
    );
    await connection.commit();
    return NextResponse.json({ sector: { id, name } }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Sektor tidak dapat disimpan. Nama mungkin sudah digunakan." }, { status: 409 });
  } finally {
    connection.release();
  }
}
