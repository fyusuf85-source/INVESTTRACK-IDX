import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateTrade,
  calculateUnrealizedPl,
  InsufficientPositionError,
  replayTrades,
  type FeeRates,
  type TradeEvent,
} from "./trades";

const noFees: FeeRates = { brokerRate: "0", taxRate: "0", otherRate: "0", roundingMode: "half_up" };

function event(id: string, side: "buy" | "sell", quantityShares: string, unitPrice: string, occurredAt: string, rates = noFees): TradeEvent {
  return { id, side, quantityShares, unitPrice, occurredAt, rates, status: "posted" };
}

test("weighted average cost includes all buy-side fees", () => {
  const trades = [
    event("1", "buy", "100", "10", "2026-01-01T09:00:00.000Z", { ...noFees, brokerRate: "0.01" }),
    event("2", "buy", "100", "20", "2026-01-02T09:00:00.000Z", { ...noFees, brokerRate: "0.01" }),
  ];
  const result = replayTrades(trades);
  assert.equal(result.position.quantityShares, "200");
  assert.equal(result.position.totalCostBasis, "3030.000000000000000000");
  assert.equal(result.position.averageCostPerShare, "15.150000000000000000");
});

test("partial sale allocates average cost and computes realized P/L from net proceeds", () => {
  const result = replayTrades([
    event("1", "buy", "100", "10", "2026-01-01T09:00:00.000Z"),
    event("2", "buy", "100", "20", "2026-01-02T09:00:00.000Z"),
    event("3", "sell", "100", "20", "2026-01-03T09:00:00.000Z", { ...noFees, brokerRate: "0.01", taxRate: "0.01" }),
  ]);
  assert.equal(result.trades[2].costBasisSold, "1500.000000000000000000");
  assert.equal(result.trades[2].cashDelta, "1960.000000");
  assert.equal(result.trades[2].realizedPl, "460.000000000000000000");
  assert.equal(result.position.quantityShares, "100");
  assert.equal(result.position.totalCostBasis, "1500.000000000000000000");
});

test("fee rounding is configurable per account snapshot", () => {
  const input = { side: "buy" as const, quantityShares: "10", unitPrice: "100", rates: { ...noFees, brokerRate: "0.0015" } };
  assert.equal(calculateTrade(input).brokerFeeAmount, "2.000000");
  assert.equal(calculateTrade({ ...input, rates: { ...input.rates, roundingMode: "down" } }).brokerFeeAmount, "1.000000");
  assert.equal(calculateTrade({ ...input, rates: { ...input.rates, roundingMode: "up" } }).brokerFeeAmount, "2.000000");
});

test("actual fee amounts override rate estimates and are included in sale proceeds", () => {
  const result = calculateTrade({
    side: "sell", quantityShares: "10", unitPrice: "100", rates: { ...noFees, brokerRate: "0.5", taxRate: "0.5" },
    actualFees: { broker: "2", tax: "1", other: "0" },
  });
  assert.equal(result.totalFeeAmount, "3.000000");
  assert.equal(result.cashDelta, "997.000000");
});

test("selling more than the account position is rejected", () => {
  assert.throws(
    () => replayTrades([
      event("1", "buy", "99", "100", "2026-01-01T09:00:00.000Z"),
      event("2", "sell", "100", "110", "2026-01-02T09:00:00.000Z"),
    ]),
    InsufficientPositionError,
  );
});

test("chronological replay rejects a sale that precedes the purchase", () => {
  assert.throws(
    () => replayTrades([
      event("2", "buy", "100", "100", "2026-01-02T09:00:00.000Z"),
      event("1", "sell", "1", "110", "2026-01-01T09:00:00.000Z"),
    ]),
    InsufficientPositionError,
  );
});

test("fully closing a position leaves no residual cost basis", () => {
  const result = replayTrades([
    event("1", "buy", "3", "10", "2026-01-01T09:00:00.000Z"),
    event("2", "sell", "3", "11", "2026-01-02T09:00:00.000Z"),
  ]);
  assert.equal(result.position.quantityShares, "0");
  assert.equal(result.position.totalCostBasis, "0.000000000000000000");
});

test("position replay can be isolated per security account", () => {
  const accountOne = replayTrades([event("1", "buy", "100", "100", "2026-01-01T09:00:00.000Z")]);
  const accountTwo = replayTrades([event("1", "buy", "100", "200", "2026-01-01T09:00:00.000Z")]);
  assert.equal(accountOne.position.averageCostPerShare, "100.000000000000000000");
  assert.equal(accountTwo.position.averageCostPerShare, "200.000000000000000000");
});

test("voided historical events are skipped and later sales are recalculated", () => {
  const result = replayTrades([
    event("1", "buy", "100", "10", "2026-01-01T09:00:00.000Z"),
    { ...event("2", "buy", "100", "20", "2026-01-02T09:00:00.000Z"), status: "voided" },
    event("3", "sell", "100", "15", "2026-01-03T09:00:00.000Z"),
  ]);
  assert.equal(result.trades[2].costBasisSold, "1000.000000000000000000");
  assert.equal(result.trades[2].realizedPl, "500.000000000000000000");
  assert.equal(result.position.quantityShares, "0");
});

test("event id provides deterministic order when timestamps match", () => {
  const result = replayTrades([
    event("2", "sell", "1", "110", "2026-01-01T09:00:00.000Z"),
    event("1", "buy", "1", "100", "2026-01-01T09:00:00.000Z"),
  ]);
  assert.equal(result.trades[1].realizedPl, "10.000000000000000000");
});

test("unrealized P/L is market value less remaining cost basis", () => {
  assert.equal(calculateUnrealizedPl({
    quantityShares: "120",
    totalCostBasis: "1800.000000000000000000",
    averageCostPerShare: "15.000000000000000000",
  }, "20"), "600.000000000000000000");
});
