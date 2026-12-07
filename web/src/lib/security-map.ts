import { getDatabasePool } from "@/lib/db";
import type { RowDataPacket } from "mysql2/promise";

export async function resolveSecurityId(userId: string, ticker: string): Promise<string> {
  const pool = getDatabasePool();
  const upper = ticker.toUpperCase();
  const [rows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
    `SELECT id FROM stocks WHERE user_id=? AND ticker=? LIMIT 1`,
    [userId, upper]
  );
  if (rows && rows.length > 0) {
    return rows[0].id;
  }
  // Auto-create stock if not exists
  const [insertResult] = await pool.execute<any>(
    `INSERT INTO stocks (user_id, ticker, issuer_name) VALUES (?, ?, ?)`,
    [userId, upper, upper]
  );
  return insertResult.insertId.toString();
}

export async function resolveAccountId(userId: string, accountKey: string, securityId: string): Promise<string> {
  const pool = getDatabasePool();
  const [rows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
    `SELECT a.id FROM security_accounts a WHERE a.user_id=? AND (a.id=? OR a.account_label=?) LIMIT 1`,
    [userId, accountKey, accountKey]
  );
  if (rows && rows.length > 0) {
    return rows[0].id;
  }
  // Fallback to first account of this user
  const [anyRows] = await pool.execute<Array<RowDataPacket & { id: string }>>(
    `SELECT id FROM security_accounts WHERE user_id=? LIMIT 1`,
    [userId]
  );
  if (anyRows && anyRows.length > 0) {
    return anyRows[0].id;
  }
  throw new Error("Akun sekuritas tidak ditemukan. Harap buat akun sekuritas terlebih dahulu.");
}
