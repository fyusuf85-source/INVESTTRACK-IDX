import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";
import Decimal from "decimal.js";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const pool = getDatabasePool();
const connection = await pool.getConnection();

try {
  await connection.beginTransaction();
  const [[owner]] = await connection.query<Array<RowDataPacket & { owner_user_id: string }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  const userId = owner.owner_user_id;

  const [[c]] = await connection.execute<Array<RowDataPacket & { count: number }>>("SELECT COUNT(*) count FROM portfolio_snapshots WHERE user_id=?", [userId]);
  console.log("Existing snapshot count:", c.count);

  const [[cash]] = await connection.execute<Array<RowDataPacket & { cash: string; external: string }>>("SELECT CAST(COALESCE(SUM(cash_delta),0) AS CHAR) cash, CAST(COALESCE(SUM(external_flow_delta),0) AS CHAR) external FROM cash_flow_events WHERE user_id=? AND status='posted'", [userId]);
  const [[trades]] = await connection.execute<Array<RowDataPacket & { cash: string }>>("SELECT CAST(COALESCE(SUM(cash_delta),0) AS CHAR) cash FROM stock_trades WHERE user_id=? AND status='posted'", [userId]);
  const [[market]] = await connection.execute<Array<RowDataPacket & { value: string; missing: number }>>("SELECT CAST(COALESCE(SUM(p.quantity_shares*pr.price),0) AS CHAR) value, SUM(pr.price IS NULL) missing FROM stock_positions p LEFT JOIN (SELECT z.*, ROW_NUMBER() OVER(PARTITION BY stock_id ORDER BY observed_at DESC, id DESC) rn FROM stock_price_points z WHERE user_id=?) pr ON pr.stock_id=p.stock_id AND pr.rn=1 WHERE p.user_id=?", [userId, userId]);

  const cashVal = new Decimal(cash.cash).plus(trades.cash);
  const stockVal = new Decimal(market.value);
  const totalVal = cashVal.plus(stockVal);
  const extVal = new Decimal(cash.external);

  const [res] = await connection.execute<ResultSetHeader>(
    "INSERT INTO portfolio_snapshots (user_id, account_id, snapshot_at, cash_value, stock_market_value, total_value, net_external_capital, source, note) VALUES (?, NULL, UTC_TIMESTAMP(6), ?, ?, ?, ?, 'system', ?)",
    [userId, cashVal.toFixed(6), stockVal.toFixed(6), totalVal.toFixed(6), extVal.toFixed(6), Number(market.missing) > 0 ? `Initial baseline snapshot (${market.missing} unpriced)` : null],
  );

  await connection.commit();
  console.log("New snapshot created with ID:", res.insertId, "Total Value:", totalVal.toFixed(2));
} catch (err) {
  await connection.rollback();
  console.error("Failed to create snapshot:", err);
} finally {
  connection.release();
  await pool.end();
}
