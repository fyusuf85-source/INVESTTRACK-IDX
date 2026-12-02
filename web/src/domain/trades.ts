import Decimal from "decimal.js";

Decimal.set({ precision: 50, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -50, toExpPos: 50 });

export type TradeSide = "buy" | "sell";
export type FeeRoundingMode = "half_up" | "up" | "down";
export type FeeSource = "estimated" | "actual";

export interface FeeRates {
  brokerRate: string;
  taxRate: string;
  otherRate: string;
  roundingMode: FeeRoundingMode;
}

export interface FeeAmounts {
  broker: string;
  tax: string;
  other: string;
}

export interface TradeInput {
  side: TradeSide;
  quantityShares: string;
  unitPrice: string;
  rates: FeeRates;
  actualFees?: FeeAmounts;
}

export interface TradeEvent extends TradeInput {
  id: string;
  occurredAt: string;
  status: "posted" | "voided";
  entryKind?: "trade" | "opening_position" | "right_exercise" | "transfer_in" | "transfer_out" | "share_adjustment";
  nonCashBasisAdjustment?: string;
  cashDeltaOverride?: string | null;
}

export interface TradeCalculation {
  grossAmount: string;
  brokerFeeAmount: string;
  taxAmount: string;
  otherFeeAmount: string;
  totalFeeAmount: string;
  cashDelta: string;
}

export interface ReplayedTrade extends TradeEvent, TradeCalculation {
  costBasisSold: string;
  realizedPl: string;
  closingQuantityShares: string;
  closingCostBasis: string;
  closingAverageCost: string;
}

export interface PositionState {
  quantityShares: string;
  totalCostBasis: string;
  averageCostPerShare: string;
}

export class InsufficientPositionError extends Error {
  constructor(readonly requiredShares: string, readonly availableShares: string) {
    super(`Cannot sell ${requiredShares} shares; only ${availableShares} are held.`);
    this.name = "InsufficientPositionError";
  }
}

export class InvalidTradeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTradeError";
  }
}

function decimal(value: string, label: string): Decimal {
  try {
    if (!/^-?\d+(?:\.\d+)?$/.test(value)) throw new Error();
    return new Decimal(value);
  } catch {
    throw new InvalidTradeError(`${label} must be a valid decimal value.`);
  }
}

function roundingMode(mode: FeeRoundingMode): Decimal.Rounding {
  if (mode === "up") return Decimal.ROUND_UP;
  if (mode === "down") return Decimal.ROUND_DOWN;
  return Decimal.ROUND_HALF_UP;
}

function fixed(value: Decimal, places: number): string {
  return value.toDecimalPlaces(places, Decimal.ROUND_HALF_UP).toFixed(places);
}

function wholeRupiahFee(gross: Decimal, rate: string, mode: FeeRoundingMode, label: string): Decimal {
  const feeRate = decimal(rate, `${label} rate`);
  if (feeRate.lessThan(0) || feeRate.greaterThan(1)) throw new InvalidTradeError(`${label} rate must be between 0 and 1.`);
  return gross.times(feeRate).toDecimalPlaces(0, roundingMode(mode));
}

export function calculateTrade(input: TradeInput): TradeCalculation {
  const quantity = decimal(input.quantityShares, "Quantity");
  if (!quantity.isInteger() || !quantity.greaterThan(0)) throw new InvalidTradeError("Share quantity must be a positive whole number.");
  const price = decimal(input.unitPrice, "Unit price");
  if (!price.greaterThan(0)) throw new InvalidTradeError("Unit price must be greater than zero.");

  const gross = quantity.times(price).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
  let brokerFee: Decimal;
  let tax: Decimal;
  let otherFee: Decimal;

  if (input.actualFees) {
    brokerFee = decimal(input.actualFees.broker, "Actual broker fee");
    tax = decimal(input.actualFees.tax, "Actual tax");
    otherFee = decimal(input.actualFees.other, "Actual other fee");
    if ([brokerFee, tax, otherFee].some((fee) => fee.lessThan(0))) throw new InvalidTradeError("Fee amounts cannot be negative.");
  } else {
    brokerFee = wholeRupiahFee(gross, input.rates.brokerRate, input.rates.roundingMode, "Broker fee");
    tax = input.side === "sell" ? wholeRupiahFee(gross, input.rates.taxRate, input.rates.roundingMode, "Tax") : new Decimal(0);
    otherFee = wholeRupiahFee(gross, input.rates.otherRate, input.rates.roundingMode, "Other fee");
  }

  if (input.side === "buy" && tax.greaterThan(0)) throw new InvalidTradeError("Tax charges are only supported on sale transactions.");
  const totalFees = brokerFee.plus(tax).plus(otherFee);
  const cashDelta = input.side === "buy" ? gross.plus(totalFees).negated() : gross.minus(totalFees);
  return {
    grossAmount: fixed(gross, 6),
    brokerFeeAmount: fixed(brokerFee, 6),
    taxAmount: fixed(tax, 6),
    otherFeeAmount: fixed(otherFee, 6),
    totalFeeAmount: fixed(totalFees, 6),
    cashDelta: fixed(cashDelta, 6),
  };
}

export function replayTrades(events: TradeEvent[]): { trades: ReplayedTrade[]; position: PositionState } {
  const ordered = [...events].sort((left, right) => {
    const dateOrder = left.occurredAt.localeCompare(right.occurredAt);
    if (dateOrder !== 0) return dateOrder;
    const leftId = BigInt(left.id);
    const rightId = BigInt(right.id);
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
  });

  let quantity = 0n;
  let costBasis = new Decimal(0);
  const replayed: ReplayedTrade[] = [];

  for (const event of ordered) {
    const calculation = event.entryKind === "opening_position" || event.entryKind === "transfer_in" || event.entryKind === "transfer_out" || event.entryKind === "share_adjustment"
      ? { grossAmount: "0.000000", brokerFeeAmount: "0.000000", taxAmount: "0.000000", otherFeeAmount: "0.000000", totalFeeAmount: "0.000000", cashDelta: "0.000000" }
      : calculateTrade(event);
    if (event.cashDeltaOverride != null) calculation.cashDelta = fixed(decimal(event.cashDeltaOverride, "Cash delta override"), 6);
    const nonCashBasisAdjustment = decimal(event.nonCashBasisAdjustment ?? "0", "Non-cash basis adjustment");
    if (nonCashBasisAdjustment.isNegative()) throw new InvalidTradeError("Non-cash basis adjustment cannot be negative.");
    const tradeQuantity = BigInt(event.quantityShares);
    let costBasisSold = new Decimal(0);
    let realizedPl = new Decimal(0);

    if (event.status === "voided") {
      replayed.push({
        ...event,
        ...calculation,
        costBasisSold: fixed(costBasisSold, 18),
        realizedPl: fixed(realizedPl, 18),
        closingQuantityShares: quantity.toString(),
        closingCostBasis: fixed(costBasis, 18),
        closingAverageCost: quantity === 0n ? fixed(new Decimal(0), 18) : fixed(costBasis.div(quantity.toString()), 18),
      });
      continue;
    }

    if (event.side === "buy") {
      quantity += tradeQuantity;
      costBasis = costBasis.plus(calculation.grossAmount).plus(calculation.totalFeeAmount).plus(nonCashBasisAdjustment);
    } else {
      if (tradeQuantity > quantity) throw new InsufficientPositionError(event.quantityShares, quantity.toString());
      if (event.entryKind !== "share_adjustment") {
        costBasisSold = tradeQuantity === quantity
          ? costBasis
          : costBasis.div(quantity.toString()).times(tradeQuantity.toString()).toDecimalPlaces(18, Decimal.ROUND_HALF_UP);
      }
      const netProceeds = new Decimal(calculation.cashDelta);
      realizedPl = event.entryKind === "transfer_out" || event.entryKind === "share_adjustment"
        ? new Decimal(0)
        : netProceeds.minus(costBasisSold).toDecimalPlaces(18, Decimal.ROUND_HALF_UP);
      quantity -= tradeQuantity;
      if (event.entryKind !== "share_adjustment") costBasis = quantity === 0n ? new Decimal(0) : costBasis.minus(costBasisSold).toDecimalPlaces(18, Decimal.ROUND_HALF_UP);
    }

    replayed.push({
      ...event,
      ...calculation,
      costBasisSold: fixed(costBasisSold, 18),
      realizedPl: fixed(realizedPl, 18),
      closingQuantityShares: quantity.toString(),
      closingCostBasis: fixed(costBasis, 18),
      closingAverageCost: quantity === 0n ? fixed(new Decimal(0), 18) : fixed(costBasis.div(quantity.toString()), 18),
    });
  }

  return {
    trades: replayed,
    position: {
      quantityShares: quantity.toString(),
      totalCostBasis: fixed(costBasis, 18),
      averageCostPerShare: quantity === 0n ? fixed(new Decimal(0), 18) : fixed(costBasis.div(quantity.toString()), 18),
    },
  };
}

export function calculateUnrealizedPl(position: PositionState, marketPrice: string): string {
  const qty = decimal(position.quantityShares, "Position quantity");
  const basis = decimal(position.totalCostBasis, "Position cost basis");
  const price = decimal(marketPrice, "Market price");
  if (price.lessThanOrEqualTo(0)) throw new InvalidTradeError("Market price must be greater than zero.");
  return fixed(qty.times(price).minus(basis), 18);
}
