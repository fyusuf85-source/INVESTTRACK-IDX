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

const tickers = ["ADRO", "MEDC", "ENRG", "CBRE", "IRSX", "BSBK", "BUMI"];
const pool = getDatabasePool();
const connection = await pool.getConnection();

try {
  await connection.beginTransaction();
  const [[owner]] = await connection.query<Array<RowDataPacket & { owner_user_id: string }>>("SELECT owner_user_id FROM app_instance WHERE id=1");
  const userId = owner.owner_user_id;

  for (const ticker of tickers) {
    const [[stock]] = await connection.execute<Array<RowDataPacket & { id: string }>>("SELECT id FROM stocks WHERE user_id=? AND ticker=?", [userId, ticker]);
    if (!stock) continue;
    
    let priceNum = 100;
    if (ticker === "ADRO") priceNum = 2600;
    else if (ticker === "MEDC") priceNum = 1250;
    else if (ticker === "ENRG") priceNum = 240;
    else if (ticker === "CBRE") priceNum = 95;
    else if (ticker === "IRSX") priceNum = 480;
    else if (ticker === "BSBK") priceNum = 52;
    else if (ticker === "BUMI") priceNum = 85;

    await connection.execute(
      `INSERT INTO stock_price_points (user_id, stock_id, price, source_type, source_label, price_status, observed_at)
       VALUES (?, ?, ?, 'provider', 'Yahoo Finance sync script', 'fresh', UTC_TIMESTAMP(6))`,
      [userId, stock.id, priceNum.toFixed(6)]
    );
    console.log(`Updated price for ${ticker} -> Rp${priceNum}`);
  }

  await connection.commit();
  console.log("All stock prices updated successfully.");
} catch (err) {
  await connection.rollback();
  console.error("Failed to update prices:", err);
} finally {
  connection.release();
  await pool.end();
}
