import Decimal from "decimal.js";

Decimal.set({ precision: 50, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -50, toExpPos: 50 });

export type RightsEventType = "received" | "purchased" | "sold" | "exercised" | "expired";
export interface RightsLedgerEvent {
  id: string;
  occurredAt: string;
  eventType: RightsEventType;
  rightQuantity: string;
  cashDelta: string;
  basisDelta?: string;
  basisCostUsed?: string;
}
export interface RightsLedgerResult {
  events: Array<RightsLedgerEvent & { basisDelta: string; basisCostUsed: string; realizedPl: string; closingQuantity: string; closingBasis: string }>;
  quantity: string;
  costBasis: string;
  averageCost: string;
}

const fixed = (value: Decimal) => value.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toFixed(6);

export function replayRightsLedger(events: RightsLedgerEvent[]): RightsLedgerResult {
  const ordered = [...events].sort((a, b) => {
    const date = a.occurredAt.localeCompare(b.occurredAt);
    if (date) return date;
    return BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0;
  });
  let quantity = new Decimal(0);
  let basis = new Decimal(0);
  const output: RightsLedgerResult["events"] = [];
  for (const event of ordered) {
    const qty = new Decimal(event.rightQuantity);
    const cash = new Decimal(event.cashDelta);
    let used = new Decimal(0);
    let basisDelta = new Decimal(event.basisDelta ?? "0");
    let realized = new Decimal(0);
    if (event.eventType === "received") {
      quantity = quantity.plus(qty);
      basis = basis.plus(basisDelta);
    } else if (event.eventType === "purchased") {
      basisDelta = basisDelta.isZero() ? cash.abs() : basisDelta;
      quantity = quantity.plus(qty);
      basis = basis.plus(basisDelta);
    } else {
      if (qty.isNegative()) {
        const outgoing = qty.abs();
        if (outgoing.greaterThan(quantity)) throw new Error("Jumlah hak keluar melebihi saldo HMETD.");
        used = event.basisCostUsed && !new Decimal(event.basisCostUsed).isZero()
          ? new Decimal(event.basisCostUsed)
          : quantity.isZero() ? new Decimal(0) : basis.div(quantity).mul(outgoing).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
        if (used.greaterThan(basis)) used = basis;
        quantity = quantity.minus(outgoing);
        basis = basis.minus(used);
        basisDelta = used.negated();
        if (event.eventType === "sold") realized = cash.minus(used);
        if (event.eventType === "expired") realized = used.negated();
      } else {
        quantity = quantity.plus(qty);
        basis = basis.plus(basisDelta);
      }
    }
    output.push({ ...event, basisDelta: fixed(basisDelta), basisCostUsed: fixed(used), realizedPl: fixed(realized), closingQuantity: quantity.toFixed(8), closingBasis: fixed(basis) });
  }
  return { events: output, quantity: quantity.toFixed(8), costBasis: fixed(basis), averageCost: quantity.isZero() ? "0.000000" : fixed(basis.div(quantity)) };
}
