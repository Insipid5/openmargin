import type { Summary } from "@/lib/metrics/types";
import type { OverviewHeroProps } from "@/themes/slot-types";

/**
 * The Overview hero's numbers, built in one place for the store and the All stores view, so every
 * theme (Till, Halo, Meter) shows the metrics engine's figures and never works out its own.
 */
export const HERO_HINTS = {
  netRevenue: "Gross sales − discounts − refunds + shipping charged, without tax. Refunds count on the day they were issued. Cancelled and test orders are left out.",
  cogs: "Unit cost valid on the order day (COGS ledger, else the Shopify cost when the order was first synced) × units sold, minus refunded units. Products without a cost use your default COGS %.",
  shipping: "Carrier cost per shipping method (or shipping charged) plus your per-order fulfilment cost.",
  fees: "The % + fixed fee you set per gateway in Settings, on the amount charged. Not read from Shopify.",
  ads: "Meta ad spend plus spend entered for other channels, for these days.",
  fixed: "Monthly fixed costs spread evenly over the days in this range.",
} as const;

type HeroFacts = Pick<
  Summary,
  | "netProfit"
  | "netRevenue"
  | "orders"
  | "margin"
  | "cogs"
  | "shippingCost"
  | "paymentFees"
  | "adSpend"
  | "fixedCosts"
  | "mer"
  | "breakEvenRoas"
  | "metaRoas"
  | "cac"
  | "shopifyTotalSales"
  | "taxes"
  | "refundedTax"
>;

/** Revenue, then each cost as a negative value: they add up to net profit to the cent. */
export function heroLines(cur: HeroFacts, netRevenueHint: string = HERO_HINTS.netRevenue, withHints = true): OverviewHeroProps["lines"] {
  const h = (hint: string) => (withHints ? { hint } : {});
  return [
    { label: "Net revenue", value: cur.netRevenue, hint: netRevenueHint },
    { label: "Cost of goods", value: -cur.cogs, ...h(HERO_HINTS.cogs) },
    { label: "Shipping+fulfil", value: -cur.shippingCost, ...h(HERO_HINTS.shipping) },
    { label: "Payment fees", value: -cur.paymentFees, ...h(HERO_HINTS.fees) },
    { label: "Ad spend", value: -cur.adSpend, ...h(HERO_HINTS.ads) },
    { label: "Fixed costs", value: -cur.fixedCosts, ...h(HERO_HINTS.fixed) },
  ];
}

export function overviewHeroProps(input: {
  store: string;
  from: string;
  to: string;
  days: number;
  currency: string;
  cur: HeroFacts;
  delta: number | null;
  topProducts: OverviewHeroProps["topProducts"];
  losing: OverviewHeroProps["losing"];
  daily: OverviewHeroProps["daily"];
  lines?: OverviewHeroProps["lines"];
}): Omit<OverviewHeroProps, "chart"> {
  const { cur } = input;
  return {
    store: input.store,
    from: input.from,
    to: input.to,
    days: input.days,
    currency: input.currency,
    netProfit: cur.netProfit,
    netRevenue: cur.netRevenue,
    orders: cur.orders,
    margin: cur.margin,
    delta: input.delta,
    lines: input.lines ?? heroLines(cur),
    mer: cur.mer,
    breakEven: cur.breakEvenRoas,
    metaRoas: cur.metaRoas,
    cac: cur.cac,
    topProducts: input.topProducts,
    losing: input.losing,
    shopifyTotalSales: cur.shopifyTotalSales,
    taxes: cur.taxes,
    refundedTax: cur.refundedTax,
    daily: input.daily,
  };
}
