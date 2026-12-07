import assert from "node:assert/strict";
import test from "node:test";
import { MarketDataError, parseYahooChart, toYahooSymbol } from "./yahoo";
import { determinePriceStatus } from "./sync";

const marketTime = Date.UTC(2026, 11, 1, 4, 0, 0) / 1000;

function payload(meta: Record<string, unknown> = {}, closeSeries: Array<number | null> = [2500, 2580]) {
  return {
    chart: {
      result: [
        {
          meta: {
            symbol: "ADRO.JK",
            currency: "IDR",
            exchangeName: "Jakarta",
            regularMarketPrice: 2580,
            regularMarketTime: marketTime,
            chartPreviousClose: 2600,
            ...meta,
          },
          timestamp: [marketTime - 86400, marketTime],
          indicators: { quote: [{ close: closeSeries }] },
        },
      ],
      error: null,
    },
  };
}

test("ticker is normalized to the Jakarta exchange suffix", () => {
  assert.equal(toYahooSymbol("adro"), "ADRO.JK");
  assert.equal(toYahooSymbol(" MEDC.JK "), "MEDC.JK");
  assert.throws(() => toYahooSymbol("ADRO;DROP"), (error: unknown) => error instanceof MarketDataError && error.code === "invalid_ticker");
});

test("chart response is normalized into a decimal price and UTC observation time", () => {
  const quote = parseYahooChart(payload(), "ADRO");
  assert.equal(quote.ticker, "ADRO");
  assert.equal(quote.symbol, "ADRO.JK");
  assert.equal(quote.price, "2580.000000");
  assert.equal(quote.previousClose, "2600.000000");
  assert.equal(quote.currency, "IDR");
  assert.equal(quote.observedAt, "2026-12-01T04:00:00.000Z");
  assert.equal(quote.providerLabel, "Yahoo Finance chart API");
});

test("last valid close is used when the live price is missing", () => {
  const quote = parseYahooChart(
    payload({ regularMarketPrice: null, regularMarketTime: null }, [null, 2490]),
    "ADRO",
  );
  assert.equal(quote.price, "2490.000000");
  assert.equal(quote.observedAt, "2026-12-01T04:00:00.000Z");
});

test("delisted or unknown symbols become a symbol_not_found error", () => {
  const delisted = { chart: { result: null, error: { code: "Not Found", description: "No data found, symbol may be delisted" } } };
  assert.throws(
    () => parseYahooChart(delisted, "XXXX"),
    (error: unknown) => error instanceof MarketDataError && error.code === "symbol_not_found",
  );
  assert.throws(
    () => parseYahooChart({ chart: { result: [] } }, "XXXX"),
    (error: unknown) => error instanceof MarketDataError && error.code === "symbol_not_found",
  );
});

test("zero or absent prices are rejected instead of being written as market data", () => {
  assert.throws(
    () => parseYahooChart(payload({ regularMarketPrice: 0 }, [null, null]), "ADRO"),
    (error: unknown) => error instanceof MarketDataError && error.code === "invalid_response",
  );
});

test("freshness boundary uses more than seven days as stale", () => {
  const now = new Date("2026-12-08T00:00:00.000Z");
  assert.equal(determinePriceStatus(new Date("2026-12-01T00:00:00.000Z"), now), "fresh");
  assert.equal(determinePriceStatus(new Date("2026-11-30T23:59:59.000Z"), now), "stale");
  assert.equal(determinePriceStatus(new Date("2026-11-20T00:00:00.000Z"), now, 30), "fresh");
});
