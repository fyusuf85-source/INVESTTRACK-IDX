import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Decimal from "decimal.js";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Penggunaan: npx tsx scripts/create-snapshot.mts [opsi]

Opsi:
  --all-users          Buat snapshot untuk semua pemilik data
  --user=<uuid|email>  Batasi ke satu pemilik data
  --force              Izinkan lebih dari satu snapshot pada hari yang sama
  --help               Tampilkan bantuan ini`);
  process.exit(0);
}

const allUsers = args.includes("--all-users");
const force = args.includes("--force");
const userArg = args.find((arg) => arg.startsWith("--user="));
const staleAfterDays = 7;

type OwnerRow = RowDataPacket & { id: string; email: string; display_name: string };
type SnapshotExistsRow = RowDataPacket & { n: number };
type CashRow = RowDataPacket & { cash: string; external: string };
type MarketRow = RowDataPacket & { value: string; missing: number; stale: number };

const pool = getDatabasePool();
try {
  let owners: OwnerRow[];
  if (userArg) {
    const value = userArg.slice("--user=".length);
    [owners] = await pool.execute<OwnerRow[]>(
      "SELECT id, email, display_name FROM app_users WHERE is_active = TRUE AND (id = ? OR email = ?)",
      [value, value],
    );
  } else if (allUsers) {
    [owners] = await pool.execute<OwnerRow[]>(
      "SELECT id, email, display_name FROM app_users WHERE is_active = TRUE ORDER BY created_at",
    );
  } else {
    [owners] = await pool.execute<OwnerRow[]>(
      `SELECT u.id, u.email, u.display_name
         FROM app_users u
         JOIN app_instance i ON i.owner_user_id = u.id
        WHERE u.is_active = TRUE`,
    );
  }

  if (owners.length === 0) {
    console.log("Tidak ada pemilik data yang dapat dibuatkan snapshot.");
    process.exit(0);
  }

  for (const owner of owners) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      if (!force) {
        const [[existing]] = await connection.execute<SnapshotExistsRow[]>(
          `SELECT COUNT(*) AS n FROM portfolio_snapshots
            WHERE user_id = ? AND account_id IS NULL AND DATE(snapshot_at) = UTC_DATE()`,
          [owner.id],
        );
        if (Number(existing.n) > 0) {
          console.log(`${owner.email}: snapshot hari ini sudah ada, dilewati.`);
          await connection.rollback();
          continue;
        }
      }

      const [[cash]] = await connection.execute<CashRow[]>(
        `SELECT CAST(COALESCE(SUM(cash_delta),0) AS CHAR) AS cash,
                CAST(COALESCE(SUM(external_flow_delta),0) AS CHAR) AS external
           FROM cash_flow_events
          WHERE user_id = ? AND status = 'posted'`,
        [owner.id],
      );
      const [[trades]] = await connection.execute<Array<RowDataPacket & { cash: string }>>(
        `SELECT CAST(COALESCE(SUM(cash_delta),0) AS CHAR) AS cash
           FROM stock_trades
          WHERE user_id = ? AND status = 'posted'`,
        [owner.id],
      );
      const [[market]] = await connection.execute<MarketRow[]>(
        `SELECT CAST(COALESCE(SUM(p.quantity_shares * latest.price),0) AS CHAR) AS value,
                SUM(latest.price IS NULL) AS missing,
                SUM(latest.price IS NOT NULL AND DATEDIFF(UTC_TIMESTAMP(), latest.observed_at) > ?) AS stale
           FROM stock_positions p
           LEFT JOIN (
                 SELECT x.stock_id, x.price, x.observed_at,
                        ROW_NUMBER() OVER (PARTITION BY x.stock_id ORDER BY x.observed_at DESC, x.id DESC) AS rn
                   FROM stock_price_points x
                  WHERE x.user_id = ?
                ) latest ON latest.stock_id = p.stock_id AND latest.rn = 1
          WHERE p.user_id = ?`,
        [staleAfterDays, owner.id, owner.id],
      );

      const cashValue = new Decimal(cash.cash).plus(trades.cash);
      const stockValue = new Decimal(market.value);
      const totalValue = cashValue.plus(stockValue);
      const external = new Decimal(cash.external);
      const missing = Number(market.missing ?? 0);
      const stale = Number(market.stale ?? 0);
      const note =
        missing > 0
          ? `Snapshot tanpa harga untuk ${missing} posisi; nilai aset belum lengkap.`
          : stale > 0
            ? `Snapshot memakai harga lebih dari ${staleAfterDays} hari untuk ${stale} posisi.`
            : null;

      const [insert] = await connection.execute<ResultSetHeader>(
        `INSERT INTO portfolio_snapshots
           (user_id, account_id, snapshot_at, cash_value, stock_market_value, total_value, net_external_capital, source, note)
         VALUES (?, NULL, UTC_TIMESTAMP(6), ?, ?, ?, ?, 'system', ?)`,
        [
          owner.id,
          cashValue.toFixed(6),
          stockValue.toFixed(6),
          totalValue.toFixed(6),
          external.toFixed(6),
          note,
        ],
      );
      await connection.execute(
        `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
         VALUES (?, NULL, 'portfolio_snapshot', ?, 'created', ?)`,
        [
          owner.id,
          String(insert.insertId),
          JSON.stringify({
            source: "system",
            cashValue: cashValue.toFixed(6),
            stockMarketValue: stockValue.toFixed(6),
            totalValue: totalValue.toFixed(6),
            netExternalCapital: external.toFixed(6),
            missingPrices: missing,
            stalePrices: stale,
          }),
        ],
      );

      await connection.commit();
      console.log(
        `${owner.email}: snapshot #${insert.insertId} dibuat, total Rp${new Intl.NumberFormat("id-ID").format(Number(totalValue.toFixed(0)))}${note ? ` (${note})` : ""}.`,
      );
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
} catch (error) {
  console.error("Pembuatan snapshot gagal:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
