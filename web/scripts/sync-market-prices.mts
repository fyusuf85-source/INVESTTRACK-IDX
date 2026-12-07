import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabasePool } from "@/lib/db";
import { finishJobRun, startJobRun } from "@/lib/jobs";
import { syncMarketPrices } from "@/lib/market-data/sync";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`Penggunaan: npx tsx scripts/sync-market-prices.mts [opsi]

Opsi:
  --dry-run              Ambil harga dari penyedia tanpa menulis ke database
  --strict               Keluar dengan kode 1 jika ada saham yang gagal disinkronkan
  --tickers=ADRO,MEDC    Batasi sinkronisasi ke kode saham tertentu
  --user=<uuid|email>    Batasi ke satu pemilik data
  --help                 Tampilkan bantuan ini

Tanpa --user, script menyinkronkan seluruh pemilik data yang memiliki saham aktif.`);
  process.exit(0);
}

const dryRun = args.includes("--dry-run");
const strict = args.includes("--strict");
const tickerArg = args.find((arg) => arg.startsWith("--tickers="));
const userArg = args.find((arg) => arg.startsWith("--user="));
const tickers = tickerArg
  ? tickerArg
      .slice("--tickers=".length)
      .split(",")
      .map((ticker) => ticker.trim().toUpperCase())
      .filter(Boolean)
  : undefined;

type OwnerRow = RowDataPacket & { id: string; email: string; display_name: string };

const pool = getDatabasePool();
const startedAt = new Date();
let runId: number | null = null;
let ownerCount = 0;
const failedTickers: string[] = [];

async function recordFailure(error: unknown): Promise<void> {
  if (runId === null) return;
  try {
    await finishJobRun(pool, runId, {
      status: "failed",
      exitCode: 1,
      message: error instanceof Error ? error.message : String(error),
    });
  } catch (recordError) {
    console.warn(
      "Riwayat job gagal dicatat:",
      recordError instanceof Error ? recordError.message : recordError,
    );
  }
}

if (!dryRun) {
  try {
    runId = await startJobRun(pool, "sync_prices", {
      startedAt,
      summary: { tickers: tickers ?? null },
    });
  } catch (error) {
    console.warn(
      "Riwayat job tidak dapat dimulai:",
      error instanceof Error ? error.message : error,
    );
  }
}

try {
  const [owners] = userArg
    ? await pool.execute<OwnerRow[]>(
        `SELECT id, email, display_name FROM app_users
          WHERE is_active = TRUE AND (id = ? OR email = ?)
          ORDER BY created_at`,
        [userArg.slice("--user=".length), userArg.slice("--user=".length)],
      )
    : await pool.execute<OwnerRow[]>(
        `SELECT u.id, u.email, u.display_name
           FROM app_users u
          WHERE u.is_active = TRUE
            AND EXISTS (SELECT 1 FROM stocks s WHERE s.user_id = u.id AND s.listing_status <> 'delisted')
          ORDER BY u.created_at`,
      );

  if (owners.length === 0) {
    console.log("Tidak ada pemilik data dengan saham aktif.");
  } else {
    console.log(`Sinkronisasi harga pasar${dryRun ? " (dry run)" : ""} untuk ${owners.length} pemilik data...`);
  }
  ownerCount = owners.length;

  const totals = { updated: 0, skipped: 0, failed: 0, rows: 0 };
  for (const owner of owners) {
    console.log(`\n== ${owner.display_name} <${owner.email}> ==`);
    const summary = await syncMarketPrices({ pool, userId: owner.id, tickers, dryRun });

    for (const row of summary.rows) {
      const price = row.price ? `Rp${new Intl.NumberFormat("id-ID").format(Number(row.price))}` : "-";
      const observed = row.observedAt
        ? new Date(row.observedAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
        : "-";
      console.log(
        `${row.ticker.padEnd(6)} ${row.status.padEnd(8)} ${price.padEnd(14)} ${observed.padEnd(22)} ${row.reason ?? ""}`,
      );
      if (row.status === "failed") failedTickers.push(row.ticker);
    }

    console.log(
      `Ringkasan: ${summary.updated} diperbarui, ${summary.skipped} dilewati, ${summary.failed} gagal, batas stale ${summary.staleAfterDays} hari.`,
    );
    if (summary.rows.length === 0) console.log("Tidak ada saham yang perlu disinkronkan.");

    totals.updated += summary.updated;
    totals.skipped += summary.skipped;
    totals.failed += summary.failed;
    totals.rows += summary.rows.length;
  }

  console.log(
    `\nTotal: ${totals.updated} diperbarui, ${totals.skipped} dilewati, ${totals.failed} gagal dari ${totals.rows} saham.`,
  );

  let exitCode = 0;
  if (strict && totals.failed > 0) exitCode = 1;
  else if (totals.rows > 0 && totals.failed === totals.rows) exitCode = 1;
  process.exitCode = exitCode;

  if (runId !== null) {
    const status =
      totals.rows === 0 || totals.failed === 0
        ? "success"
        : totals.failed === totals.rows
          ? "failed"
          : "partial";
    try {
      await finishJobRun(pool, runId, {
        status,
        exitCode,
        summary: { ...totals, owners: ownerCount, failedTickers },
        message: failedTickers.length > 0 ? `Gagal: ${failedTickers.join(", ")}` : null,
      });
    } catch (error) {
      console.warn(
        "Riwayat job tidak dapat diselesaikan:",
        error instanceof Error ? error.message : error,
      );
    }
  }
} catch (error) {
  await recordFailure(error);
  console.error("Sinkronisasi harga gagal:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
