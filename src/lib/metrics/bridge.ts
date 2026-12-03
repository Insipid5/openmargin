import type { Summary } from "./types";

export type BridgeKey = "volume" | "aov" | "refunds" | "cogs" | "shipping" | "fees" | "ads" | "fixed";

export interface BridgeStep {
  key: BridgeKey;
  label: string;
  /** Effect on net profit, in currency units (positive = profit went up because of this). */
  value: number;
  /** The same effect in integer cents; the steps' cents always add up to `change.cents` exactly. */
  cents: number;
  /** The underlying figure in each period (orders, revenue per order, or the cost itself). */
  previous: number;
  current: number;
}

export interface ProfitBridge {
  previous: { netProfit: number; cents: number };
  current: { netProfit: number; cents: number };
  change: { value: number; cents: number };
  steps: BridgeStep[];
}

type BridgeInput = Pick<Summary, "orders" | "netRevenue" | "refunds" | "cogs" | "shippingCost" | "paymentFees" | "adSpend" | "fixedCosts">;

const cents = (x: number) => Math.round(x * 100);

/** Net profit in cents, rebuilt from its parts so the bridge can add up exactly. */
function profitCents(s: BridgeInput) {
  const sales = cents(s.netRevenue + s.refunds);
  return sales - cents(s.refunds) - cents(s.cogs) - cents(s.shippingCost) - cents(s.paymentFees) - cents(s.adSpend) - cents(s.fixedCosts);
}

/**
 * Splits the change in net profit between two periods into what caused it.
 *
 *   sales before refunds = orders × revenue per order
 *   volume  = (orders now − orders before) × revenue per order before
 *   AOV     = change in sales before refunds − volume       (orders now × change in revenue per order)
 *   refunds, COGS, shipping, fees, ad spend, fixed costs = −(now − before)
 *
 * Everything is computed in integer cents, so the steps add up to the change in net profit exactly.
 */
export function profitBridge(previous: BridgeInput, current: BridgeInput): ProfitBridge {
  const salesA = cents(previous.netRevenue + previous.refunds);
  const salesB = cents(current.netRevenue + current.refunds);
  const perOrderA = previous.orders > 0 ? salesA / previous.orders : 0;
  const perOrderB = current.orders > 0 ? salesB / current.orders : 0;
  const volume = Math.round((current.orders - previous.orders) * perOrderA);
  const aov = salesB - salesA - volume;

  const cost = (key: BridgeKey, label: string, field: keyof BridgeInput): BridgeStep => {
    const c = -(cents(current[field]) - cents(previous[field]));
    return { key, label, value: c / 100, cents: c, previous: cents(previous[field]) / 100, current: cents(current[field]) / 100 };
  };

  const steps: BridgeStep[] = [
    { key: "volume", label: "Orders (volume)", value: volume / 100, cents: volume, previous: previous.orders, current: current.orders },
    { key: "aov", label: "Revenue per order", value: aov / 100, cents: aov, previous: Math.round(perOrderA) / 100, current: Math.round(perOrderB) / 100 },
    cost("refunds", "Refunds", "refunds"),
    cost("cogs", "Cost of goods", "cogs"),
    cost("shipping", "Shipping & fulfilment", "shippingCost"),
    cost("fees", "Payment fees", "paymentFees"),
    cost("ads", "Ad spend", "adSpend"),
    cost("fixed", "Fixed costs", "fixedCosts"),
  ];
  const a = profitCents(previous);
  const b = profitCents(current);
  return {
    previous: { netProfit: a / 100, cents: a },
    current: { netProfit: b / 100, cents: b },
    change: { value: (b - a) / 100, cents: b - a },
    steps,
  };
}

/** The steps that moved profit most, largest effect first. */
export function topDrivers(bridge: ProfitBridge, n = 3): BridgeStep[] {
  return [...bridge.steps].filter((s) => s.cents !== 0).sort((x, y) => Math.abs(y.cents) - Math.abs(x.cents)).slice(0, n);
}

/** A short, deterministic explanation built only from the bridge numbers. */
export function explainBridge(bridge: ProfitBridge, fmt: (n: number) => string): string {
  const dir = bridge.change.cents > 0 ? "rose" : bridge.change.cents < 0 ? "fell" : "did not change";
  const head =
    bridge.change.cents === 0
      ? `Net profit did not change (${fmt(bridge.current.netProfit)}).`
      : `Net profit ${dir} by ${fmt(Math.abs(bridge.change.value))}, from ${fmt(bridge.previous.netProfit)} to ${fmt(bridge.current.netProfit)}.`;
  const drivers = topDrivers(bridge).map((s) => `${s.label} ${s.cents > 0 ? "added" : "took away"} ${fmt(Math.abs(s.value))}`);
  return drivers.length ? `${head} ${drivers.join("; ")}.` : head;
}
