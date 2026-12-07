import Decimal from "decimal.js";

export const YAHOO_PROVIDER_LABEL = "Yahoo Finance chart API";
const YAHOO_CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart/";

export type MarketDataErrorCode =
  | "invalid_ticker"
  | "symbol_not_found"
  | "invalid_response"
  | "http_error"
  | "rate_limited"
  | "timeout"
  | "network_error";

export class MarketDataError extends Error {
  readonly code: MarketDataErrorCode;
  readonly status: number | null;

  constructor(code: MarketDataErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "MarketDataError";
    this.code = code;
    this.status = status;
  }
}

export type YahooQuote = {
  ticker: string;
  symbol: string;
  price: string;
  currency: string | null;
  exchange: string | null;
  observedAt: string;
  previousClose: string | null;
  providerLabel: string;
};

type FetchQuoteOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizePrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    throw new MarketDataError("invalid_response", "Harga dari penyedia data tidak valid.");
  }
  return new Decimal(value).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);
}

export function toYahooSymbol(ticker: string): string {
  const normalized = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.-]{1,12}$/.test(normalized)) {
    throw new MarketDataError("invalid_ticker", "Kode saham tidak valid.");
  }
  return normalized.endsWith(".JK") ? normalized : `${normalized}.JK`;
}

/**
 * Parse the Yahoo Finance chart response without trusting the HTTP status alone.
 * Chart responses can be HTTP 200 while carrying an `error` object.
 */
export function parseYahooChart(payload: unknown, ticker: string): YahooQuote {
  const root = record(payload);
  const chart = record(root?.chart);
  if (!chart) {
    throw new MarketDataError("invalid_response", "Respons penyedia data tidak dikenali.");
  }

  const providerError = record(chart.error);
  if (providerError) {
    const code = typeof providerError.code === "string" ? providerError.code : "";
    if (/not found|delisted|no data/i.test(`${code} ${String(providerError.description ?? "")}`)) {
      throw new MarketDataError("symbol_not_found", `${ticker} tidak tersedia di penyedia data.`);
    }
    throw new MarketDataError("invalid_response", `Penyedia data menolak permintaan: ${code || "tidak diketahui"}.`);
  }

  const result = Array.isArray(chart.result) ? record(chart.result[0]) : null;
  const meta = record(result?.meta);
  if (!result || !meta) {
    throw new MarketDataError("symbol_not_found", `${ticker} tidak tersedia di penyedia data.`);
  }

  const indicators = record(result.indicators);
  const quoteSeries = Array.isArray(indicators?.quote) ? record(indicators.quote[0]) : null;
  const closes = Array.isArray(quoteSeries?.close) ? quoteSeries.close : [];
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];

  let lastClose: number | null = null;
  let lastTimestamp: number | null = null;
  for (let index = closes.length - 1; index >= 0; index -= 1) {
    const close = finiteNumber(closes[index]);
    if (close !== null && close > 0) {
      lastClose = close;
      lastTimestamp = finiteNumber(timestamps[index]);
      break;
    }
  }

  const marketPrice = finiteNumber(meta.regularMarketPrice);
  const marketTime = finiteNumber(meta.regularMarketTime);
  const price = marketPrice !== null && marketPrice > 0 ? marketPrice : lastClose;
  const observedAtSeconds = marketTime !== null && marketTime > 0 ? marketTime : lastTimestamp;

  if (price === null || observedAtSeconds === null) {
    throw new MarketDataError("invalid_response", `Harga ${ticker} tidak memuat angka yang dapat dipakai.`);
  }

  const observedAt = new Date(observedAtSeconds * 1000);
  if (!Number.isFinite(observedAt.getTime()) || observedAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
    throw new MarketDataError("invalid_response", `Waktu harga ${ticker} tidak valid.`);
  }

  const previousClose = finiteNumber(meta.chartPreviousClose) ?? finiteNumber(meta.previousClose);
  return {
    ticker: ticker.trim().toUpperCase(),
    symbol: typeof meta.symbol === "string" && meta.symbol ? meta.symbol : toYahooSymbol(ticker),
    price: normalizePrice(price),
    currency: typeof meta.currency === "string" && meta.currency ? meta.currency : null,
    exchange: typeof meta.exchangeName === "string" && meta.exchangeName ? meta.exchangeName : null,
    observedAt: observedAt.toISOString(),
    previousClose: previousClose !== null && previousClose > 0 ? normalizePrice(previousClose) : null,
    providerLabel: YAHOO_PROVIDER_LABEL,
  };
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchWithTimeout(fetchImpl: typeof fetch, url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        Accept: "application/json",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchYahooQuote(ticker: string, options: FetchQuoteOptions = {}): Promise<YahooQuote> {
  const symbol = toYahooSymbol(ticker);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const attempts = Math.max(1, (options.retries ?? 2) + 1);
  const url = `${YAHOO_CHART_BASE}${encodeURIComponent(symbol)}?range=5d&interval=1d`;

  let lastError: MarketDataError | null = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetchWithTimeout(fetchImpl, url, timeoutMs);
    } catch (error) {
      const isAbort = error instanceof Error && error.name === "AbortError";
      lastError = new MarketDataError(
        isAbort ? "timeout" : "network_error",
        isAbort ? `Penyedia data tidak merespons dalam ${timeoutMs} ms.` : "Tidak dapat menghubungi penyedia data.",
      );
      if (attempt < attempts) {
        await sleep(400 * attempt);
        continue;
      }
      throw lastError;
    }

    if (response.status === 404 || response.status === 422) {
      throw new MarketDataError("symbol_not_found", `${ticker} tidak tersedia di penyedia data.`, response.status);
    }

    if (!response.ok) {
      const code: MarketDataErrorCode = response.status === 429 ? "rate_limited" : "http_error";
      lastError = new MarketDataError(code, `Penyedia data mengembalikan HTTP ${response.status}.`, response.status);
      if ((response.status === 429 || response.status >= 500) && attempt < attempts) {
        await sleep(500 * attempt);
        continue;
      }
      throw lastError;
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new MarketDataError("invalid_response", "Respons penyedia data bukan JSON yang valid.", response.status);
    }
    return parseYahooChart(payload, ticker);
  }

  throw lastError ?? new MarketDataError("network_error", "Penyedia data tidak dapat dihubungi.");
}
