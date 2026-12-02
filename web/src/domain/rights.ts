import Decimal from "decimal.js";

export type RightsScenarioInput = {
  oldShares: string;
  oldCostBasis: string;
  entitlementShares: string;
  rightCostBasis: string;
  subscriptionPrice: string;
  cumPrice: string;
  rightMarketPrice: string;
  exSharePrice: string;
  sellFeeRate: string;
  sellFeeFixed: string;
  exerciseFraction: string;
  sellFraction: string;
  oldSharesToSell: string;
};

export type RightsScenario = {
  name: string;
  rightsSold: string;
  rightsExercised: string;
  rightsExpired: string;
  sharesSold: string;
  newShares: string;
  finalShares: string;
  additionalCash: string;
  saleProceedsNet: string;
  rightsSaleCostBasis: string;
  rightsRealizedPL: string;
  netAdditionalFunding: string;
  finalCostBasis: string;
  averageCost: string;
  estimatedMarketValue: string;
  estimatedUnrealizedPL: string;
  expiredRightCost: string;
};

const D = (v: string) => new Decimal(v);
const out = (v: Decimal) => v.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);

export function calculateRightsScenarios(input: RightsScenarioInput): RightsScenario[] {
  const oldShares = D(input.oldShares);
  const oldCost = D(input.oldCostBasis);
  const rights = D(input.entitlementShares);
  const rightCost = D(input.rightCostBasis);
  const strike = D(input.subscriptionPrice);
  const rightPrice = D(input.rightMarketPrice);
  const stockPrice = D(input.exSharePrice);
  const feeRate = D(input.sellFeeRate);
  const fixedFee = D(input.sellFeeFixed);
  const exerciseFraction = D(input.exerciseFraction);
  const sellFraction = D(input.sellFraction);
  const sharesToSell = D(input.oldSharesToSell);
  if ([oldShares, oldCost, rights, rightCost, strike, rightPrice, stockPrice, feeRate, fixedFee, exerciseFraction, sellFraction, sharesToSell].some(x => !x.isFinite() || x.isNegative()) || exerciseFraction.plus(sellFraction).greaterThan(1) || feeRate.greaterThan(1) || sharesToSell.greaterThan(oldShares)) {
    throw new Error("Input strategi HMETD tidak valid.");
  }
  const terp = input.cumPrice ? D(input.cumPrice).mul(oldShares).plus(strike.mul(rights)).div(oldShares.plus(rights)) : stockPrice;
  if (terp.isNegative()) throw new Error("Harga cum tidak valid.");

  const build = (name: string, exercise: Decimal, sell: Decimal, oldSell: Decimal): RightsScenario => {
    const exercised = rights.mul(exercise);
    const sold = rights.mul(sell);
    const expired = rights.minus(exercised).minus(sold);
    const newShares = exercised;
    const grossSale = sold.mul(rightPrice);
    const saleNet = Decimal.max(0, grossSale.minus(grossSale.mul(feeRate)).minus(fixedFee));
    const subscriptionCost = exercised.mul(strike);
    const oldAvg = oldShares.isZero() ? new Decimal(0) : oldCost.div(oldShares);
    const remainingOldBasis = oldCost.minus(oldAvg.mul(oldSell));
    const exercisedRightBasis = rightCost.mul(exercise);
    const soldRightBasis = rightCost.mul(sell);
    const finalBasis = remainingOldBasis.plus(subscriptionCost).plus(exercisedRightBasis);
    const finalShares = oldShares.minus(oldSell).plus(newShares);
    const marketValue = finalShares.mul(stockPrice);
    const expiredCost = rightCost.mul(expired);
    const saleCashNet = oldSell.mul(stockPrice).minus(oldSell.mul(stockPrice).mul(feeRate)).minus(oldSell.isZero() ? 0 : fixedFee);
    const proceeds = saleNet.plus(oldSell.isZero() ? 0 : saleCashNet);
    const newCost = finalBasis;
    return {
      name, rightsSold: out(sold), rightsExercised: out(exercised), rightsExpired: out(expired), sharesSold: out(oldSell),
      newShares: out(newShares), finalShares: out(finalShares), additionalCash: out(subscriptionCost), saleProceedsNet: out(proceeds),
      rightsSaleCostBasis: out(soldRightBasis), rightsRealizedPL: out(saleNet.minus(soldRightBasis)),
      netAdditionalFunding: out(subscriptionCost.minus(saleNet)), finalCostBasis: out(newCost),
      averageCost: out(finalShares.isZero() ? new Decimal(0) : newCost.div(finalShares)), estimatedMarketValue: out(marketValue),
      estimatedUnrealizedPL: out(marketValue.minus(newCost)), expiredRightCost: out(expiredCost),
    };
  };
  return [
    build("Tebus seluruh hak", new Decimal(1), new Decimal(0), new Decimal(0)),
    build("Jual seluruh HMETD", new Decimal(0), new Decimal(1), new Decimal(0)),
    build("Tebus sebagian dan jual sebagian", exerciseFraction, sellFraction, new Decimal(0)),
    build("Self-funded", new Decimal(0.5), new Decimal(0.5), new Decimal(0)),
    build("Biarkan hak hangus", new Decimal(0), new Decimal(0), new Decimal(0)),
    build("Jual saham lama", new Decimal(0), new Decimal(0), sharesToSell),
  ];
}

export function calculateTerp(input: { oldShares: string; oldPrice: string; newShares: string; subscriptionPrice: string }) {
  const oldShares = D(input.oldShares), oldPrice = D(input.oldPrice), newShares = D(input.newShares), subscriptionPrice = D(input.subscriptionPrice);
  if ([oldShares, oldPrice, newShares, subscriptionPrice].some(x => !x.isFinite() || x.isNegative()) || oldShares.plus(newShares).isZero()) throw new Error("Input TERP tidak valid.");
  const terp = oldShares.mul(oldPrice).plus(newShares.mul(subscriptionPrice)).div(oldShares.plus(newShares));
  return { terp: out(terp), theoreticalRightValue: out(oldPrice.minus(terp)) };
}
