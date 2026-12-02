import assert from "node:assert/strict";
import test from "node:test";
import { calculateRightsScenarios, calculateTerp } from "./rights";

const base = {
  oldShares: "1000", oldCostBasis: "1000000", entitlementShares: "500", rightCostBasis: "0",
  subscriptionPrice: "800", cumPrice: "1200", rightMarketPrice: "300", exSharePrice: "1100",
  sellFeeRate: "0.0015", sellFeeFixed: "0", exerciseFraction: "0.4", sellFraction: "0.4", oldSharesToSell: "200",
};

test("TERP and theoretical rights value use weighted share prices", () => {
  assert.deepEqual(calculateTerp({ oldShares: "2", oldPrice: "100", newShares: "1", subscriptionPrice: "40" }), { terp: "80.000000", theoreticalRightValue: "20.000000" });
});

test("all six strategies preserve distinct exercise, sale, and lapse outcomes", () => {
  const results = calculateRightsScenarios(base);
  assert.equal(results.length, 6);
  assert.equal(results[0].newShares, "500.000000");
  assert.equal(results[1].rightsSold, "500.000000");
  assert.equal(results[2].newShares, "200.000000");
  assert.equal(results[2].rightsSold, "200.000000");
  assert.equal(results[4].rightsExpired, "500.000000");
  assert.equal(results[5].sharesSold, "200.000000");
});

test("subscription funding includes exercise price and discounts right-sale fees", () => {
  const [exercise, sell] = calculateRightsScenarios(base);
  assert.equal(exercise.additionalCash, "400000.000000");
  assert.equal(sell.saleProceedsNet, "149775.000000");
});

test("invalid strategy fractions and sale quantities are rejected", () => {
  assert.throws(() => calculateRightsScenarios({ ...base, exerciseFraction: "0.7", sellFraction: "0.4" }));
  assert.throws(() => calculateRightsScenarios({ ...base, oldSharesToSell: "1001" }));
});
