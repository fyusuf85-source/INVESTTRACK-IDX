import type { Pool, RowDataPacket } from "mysql2/promise";
import Decimal from "decimal.js";
import { fetchYahooQuote, type YahooQuote } from "./yahoo";

export type PriceStatus = "fresh" | "stale";
export type SyncRowStatus = "updated" | "skipped" | "failed";

export type MarketPriceSyncRow = {
  ticker: string;
  status: SyncRowStatus;
  price: string | null;
  observedAt: string | null;
  priceStatus: PriceStatus | null;
  reason: string | null;
};

export type MarketPriceSyncSummary = {
  dryRun: boolean;
  startedAt: string;
  finishedAt: string;
  staleAfterDays: number;
  updated: number;
  skipped: number;
  failed: number;
  rows: MarketPriceSyncRow[];
};

export type MarketPriceSyncOptions = {
  pool: Pool;
  userId: string;
  tickers?: string[];
  now?: Date;
  dryRun?: boolean;
  staleAfterDays?: number;
  delayMs?: number;
  fetchQuote?: (ticker: string) => Promise<YahooQuote>;
};

type StockRow = RowDataPacket & { id: string; ticker: string; currency: string };
type LatestPriceRow = RowDataPacket & { price: string; source_type: string; observed_epoch: string | number };

const DAY_MS = 24 * 60 * 60 * 1000;

export function determinePriceStatus(observedAt: Date, now: Date, staleAfterDays = 7): PriceStatus {
  const threshold = Math.max(0, staleAfterDays) * DAY_MS;
  return now.getTime() - observedAt.getTime() > threshold ? "stale" : "fresh";
}

function toMysqlDateTime(date: Date): string {
  return date.toISOString().slice(0, 23).replace("T", " ");
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Sinkronisasi harga gagal.";
}

export async function syncMarketPrices(options: MarketPriceSyncOptions): Promise<MarketPriceSyncSummary> {
  const { pool, userId } = options;
  const now = options.now ?? new Date();
  const startedAt = now.toISOString();
  const staleAfterDays = options.staleAfterDays ?? 7;
  const dryRun = options.dryRun ?? false;
  const delayMs = Math.max(0, options.delayMs ?? 350);
  const fetchQuote = options.fetchQuote ?? ((ticker: string) => fetchYahooQuote(ticker));
  const requested = options.tickers
    ? Array.from(new Set(options.tickers.map((ticker) => ticker.trim().toUpperCase()).filter(Boolean)))
    : undefined;

  // Only price stocks that are actually held or watched. Explicit --tickers values
  // bypass that filter so an operator can test a symbol before adding it.
  const [stockRows] = requested?.length
    ? await pool.execute<StockRow[]>(
        `SELECT id, ticker, currency
           FROM stocks
          WHERE user_id = ? AND ticker IN (${requested.map(() => "?").join(",")})
          ORDER BY ticker`,
        [userId, ...requested],
      )
    : await pool.execute<StockRow[]>(
        `SELECT s.id, s.ticker, s.currency
           FROM stocks s
          WHERE s.user_id = ? AND s.listing_status <> 'delisted'
            AND (
              EXISTS (SELECT 1 FROM stock_positions p
                       WHERE p.user_id = s.user_id AND p.stock_id = s.id AND p.quantity_shares > 0)
              OR EXISTS (SELECT 1 FROM watchlist_items w
                          WHERE w.user_id = s.user_id AND w.stock_id = s.id AND w.status <> 'removed')
            )
          ORDER BY s.ticker`,
        [userId],
      );

  const rows: MarketPriceSyncRow[] = [];

  if (requested?.length) {
    for (const ticker of requested) {
      if (!stockRows.some((stock) => stock.ticker === ticker)) {
        rows.push({
          ticker,
          status: "failed",
          price: null,
          observedAt: null,
          priceStatus: null,
          reason: "Saham tidak terdaftar atau berstatus delisted.",
        });
      }
    }
  }

  type PendingInsert = { stock: StockRow; quote: YahooQuote; priceStatus: PriceStatus };
  const pending: PendingInsert[] = [];

  for (let index = 0; index < stockRows.length; index += 1) {
    const stock = stockRows[index];
    try {
      const quote = await fetchQuote(stock.ticker);
      const observedAt = new Date(quote.observedAt);
      if (!Number.isFinite(observedAt.getTime())) {
        throw new Error("Waktu harga dari penyedia data tidak valid.");
      }

      const [latestRows] = await pool.execute<LatestPriceRow[]>(
        `SELECT CAST(price AS CHAR) AS price, source_type, UNIX_TIMESTAMP(observed_at) AS observed_epoch
           FROM stock_price_points
          WHERE user_id = ? AND stock_id = ?
          ORDER BY observed_at DESC, id DESC
          LIMIT 1`,
        [userId, stock.id],
      );
      const latest = latestRows[0];
      const latestEpoch = latest ? Number(latest.observed_epoch) : null;
      const quoteEpoch = observedAt.getTime() / 1000;

      if (latestEpoch !== null && Number.isFinite(latestEpoch) && quoteEpoch <= latestEpoch + 0.000001) {
        rows.push({
          ticker: stock.ticker,
          status: "skipped",
          price: quote.price,
          observedAt: quote.observedAt,
          priceStatus: determinePriceStatus(observedAt, now, staleAfterDays),
          reason: "Tidak ada harga pasar yang lebih baru dari titik harga tersimpan.",
        });
        continue;
      }

      const priceStatus = determinePriceStatus(observedAt, now, staleAfterDays);
      pending.push({ stock, quote, priceStatus });
      rows.push({
        ticker: stock.ticker,
        status: "updated",
        price: quote.price,
        observedAt: quote.observedAt,
        priceStatus,
        reason: priceStatus === "stale" ? "Harga pasar sudah lebih lama dari batas kesegaran." : null,
      });
    } catch (error) {
      rows.push({
        ticker: stock.ticker,
        status: "failed",
        price: null,
        observedAt: null,
        priceStatus: null,
        reason: errorMessage(error),
      });
    }

    if (delayMs > 0 && index < stockRows.length - 1) {
      await sleep(delayMs);
    }
  }

  if (!dryRun) {
    const cutoff = toMysqlDateTime(new Date(now.getTime() - Math.max(0, staleAfterDays) * DAY_MS));
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        `UPDATE stock_price_points
            SET price_status = 'stale'
          WHERE user_id = ? AND source_type = 'provider' AND price_status = 'fresh' AND observed_at < ?`,
        [userId, cutoff],
      );

      for (const item of pending) {
        await connection.execute(
          `INSERT INTO stock_price_points (user_id, stock_id, price, source_type, source_label, price_status, observed_at)
           VALUES (?, ?, ?, 'provider', ?, ?, ?)`,
          [
            userId,
            item.stock.id,
            new Decimal(item.quote.price).toFixed(6),
            item.quote.providerLabel.slice(0, 120),
            item.priceStatus,
            toMysqlDateTime(new Date(item.quote.observedAt)),
          ],
        );
        await connection.execute(
          `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, after_state)
           VALUES (?, NULL, 'stock_price', ?, 'provider_price_synced', ?)`,
          [
            userId,
            `${item.stock.id}:${item.quote.observedAt}`,
            JSON.stringify({
              ticker: item.stock.ticker,
              price: item.quote.price,
              observedAt: item.quote.observedAt,
              priceStatus: item.priceStatus,
              provider: item.quote.providerLabel,
            }),
          ],
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  const finishedAt = new Date();
  return {
    dryRun,
    startedAt,
    finishedAt: finishedAt.toISOString(),
    staleAfterDays,
    updated: rows.filter((row) => row.status === "updated").length,
    skipped: rows.filter((row) => row.status === "skipped").length,
    failed: rows.filter((row) => row.status === "failed").length,
    rows,
  };
}
