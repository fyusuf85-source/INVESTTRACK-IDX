import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, isSameOriginRequest } from "@/lib/auth";
import { getDatabasePool } from "@/lib/db";

export const runtime = "nodejs";

const percentageRate = /^(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/;

function percentageToRate(value: unknown): string | null {
  if (typeof value !== "string" || !percentageRate.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const scaledPercentage = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
  if (scaledPercentage > 100_000_000n) return null;
  return `${(scaledPercentage / 100_000_000n).toString()}.${(scaledPercentage % 100_000_000n).toString().padStart(8, "0")}`;
}

export async function GET(request: NextRequest) {
  try {
    const user = await getSessionUser(request);
    if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
    const [rows] = await getDatabasePool().execute(
      `SELECT a.id, a.security_id AS securityId, s.name AS securityName, a.account_label AS accountLabel,
              a.account_code AS accountCode, a.currency, a.lot_size AS lotSize,
              CAST(a.buy_fee_rate * 100 AS DECIMAL(12, 6)) AS buyFeeRate,
              CAST(a.sell_fee_rate * 100 AS DECIMAL(12, 6)) AS sellFeeRate,
              CAST(a.sell_tax_rate * 100 AS DECIMAL(12, 6)) AS sellTaxRate,
              CAST(a.other_fee_rate * 100 AS DECIMAL(12, 6)) AS otherFeeRate,
              a.fee_rounding_mode AS feeRoundingMode, a.is_active AS isActive
         FROM security_accounts a JOIN securities s ON s.id = a.security_id AND s.user_id = a.user_id
        WHERE a.user_id = ? ORDER BY s.name, a.account_label`,
      [user.id],
    );
    return NextResponse.json({ accounts: rows });
  } catch {
    return NextResponse.json({ error: "Data akun belum dapat dimuat." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Permintaan tidak valid." }, { status: 403 });
  const user = await getSessionUser(request).catch(() => null);
  if (!user) return NextResponse.json({ error: "Sesi tidak ditemukan." }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Format data tidak valid." }, { status: 400 }); }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Isi data akun sekuritas." }, { status: 400 });

  const input = body as Record<string, unknown>;
  const securityId = typeof input.securityId === "string" ? input.securityId : "";
  const accountLabel = typeof input.accountLabel === "string" ? input.accountLabel.trim() : "";
  const accountCode = typeof input.accountCode === "string" ? input.accountCode.trim() : "";
  const currency = typeof input.currency === "string" ? input.currency.trim().toUpperCase() : "IDR";
  const feeRoundingMode = input.feeRoundingMode ?? "half_up";
  const lotSize = input.lotSize === undefined ? 100 : Number(input.lotSize);
  const ratesPercent = [input.buyFeeRate ?? "0", input.sellFeeRate ?? "0", input.sellTaxRate ?? "0", input.otherFeeRate ?? "0"];
  const rates = ratesPercent.map(percentageToRate);
  if (!securityId || !accountLabel || accountLabel.length > 160 || accountCode.length > 120 || !/^[A-Z]{3}$/.test(currency) || !Number.isInteger(lotSize) || lotSize < 1 || lotSize > 1_000_000 || !["half_up", "up", "down"].includes(String(feeRoundingMode)) || rates.some((rate) => rate === null)) {
    return NextResponse.json({ error: "Periksa nama akun, sekuritas, ukuran lot, mata uang, dan tarif biaya." }, { status: 400 });
  }

  const id = randomUUID();
  const [buyFeeRate, sellFeeRate, sellTaxRate, otherFeeRate] = rates as [string, string, string, string];
  const [buyFeePercent, sellFeePercent, sellTaxPercent, otherFeePercent] = ratesPercent as [string, string, string, string];
  const normalizedFeeRoundingMode = feeRoundingMode as "half_up" | "up" | "down";
  const connection = await getDatabasePool().getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO security_accounts
        (id, user_id, security_id, account_label, account_code, currency, lot_size, buy_fee_rate, sell_fee_rate, sell_tax_rate, other_fee_rate, fee_rounding_mode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, user.id, securityId, accountLabel, accountCode || null, currency, lotSize, buyFeeRate, sellFeeRate, sellTaxRate, otherFeeRate, normalizedFeeRoundingMode],
    );
    await connection.execute(
      "INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state) VALUES (?, ?, 'security_account', ?, 'created', ?)",
      [user.id, user.id, id, JSON.stringify({ securityId, accountLabel, accountCode: accountCode || null, currency, lotSize, buyFeeRate, sellFeeRate, sellTaxRate, otherFeeRate, feeRoundingMode: normalizedFeeRoundingMode })],
    );
    await connection.commit();
    return NextResponse.json({ account: { id, securityId, accountLabel, accountCode: accountCode || null, currency, lotSize, buyFeeRate: buyFeePercent, sellFeeRate: sellFeePercent, sellTaxRate: sellTaxPercent, otherFeeRate: otherFeePercent, feeRoundingMode: normalizedFeeRoundingMode } }, { status: 201 });
  } catch {
    await connection.rollback();
    return NextResponse.json({ error: "Akun tidak dapat disimpan. Pastikan sekuritas terdaftar dan nama akun belum dipakai." }, { status: 409 });
  } finally {
    connection.release();
  }
}
