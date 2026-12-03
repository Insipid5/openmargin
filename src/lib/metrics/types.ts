/** Day key in the store's timezone, `YYYY-MM-DD`. */
export type DayKey = string;

export interface OrderFact {
  id: string;
  day: DayKey;
  customerId: string | null;
  /** True when this is the customer's first ever order. */
  isNewCustomer: boolean;
  grossSales: number;
  discounts: number;
  shippingCharged: number;
  taxes: number;
  /** Line prices include tax (VAT stores): gross sales, discounts and shipping contain `taxes`. Optional for old data. */
  taxesIncluded?: boolean;
  /** Payment gateway handle, e.g. "shopify_payments", "paypal". */
  gateway: string | null;
  /** Title of the first Shopify shipping line, e.g. "Standard". */
  shippingMethod: string | null;
  /** Amount charged to the customer incl. tax and shipping; payment fees are a % of this. */
  totalPrice: number;
  cogs: number;
  units: number;
}

export interface RefundFact {
  day: DayKey;
  orderId: string;
  /** Money returned excluding tax. */
  amount: number;
  /** Tax returned with the refund (for the Shopify "Total sales" reconciliation). */
  tax?: number;
  /** The refunded order was the customer's first order (for new-customer revenue). */
  isNewCustomerOrder?: boolean;
  /** COGS of refunded units; added back when items are assumed restocked. */
  cogsReversed: number;
}

/** Where ad spend comes from: "meta" is synced, the rest are typed in or imported from CSV. */
export type AdChannel = "meta" | "google" | "tiktok" | "bing" | "pinterest" | "other";

export interface AdFact {
  day: DayKey;
  /** Defaults to "meta" when absent. */
  channel?: AdChannel;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  adId: string;
  adName: string;
  spend: number;
  impressions: number;
  clicks: number;
  purchases: number;
  purchaseValue: number;
}

export interface GatewayFee {
  /** e.g. 2.9 for 2.9 % */
  percent: number;
  fixed: number;
}

export interface CostSettings {
  /** Default fee for gateways without an override (Shopify Payments: 2.9 % + 0.30). */
  paymentFeePercent: number;
  paymentFeeFixed: number;
  /** Fee overrides keyed by gateway handle. */
  gatewayFees: Record<string, GatewayFee>;
  /** Pick, pack and packaging cost added to every order. */
  fulfilmentCostPerOrder: number;
  /** Carrier cost per order keyed by shipping method title. */
  shippingRates: Record<string, number>;
  /** For methods without a rate, treat the shipping the customer paid as the carrier cost. */
  shippingCostFromCharged: boolean;
  monthlyFixedCosts: number;
}

export interface Summary {
  orders: number;
  units: number;
  grossSales: number;
  discounts: number;
  refunds: number;
  shippingRevenue: number;
  taxes: number;
  /** Tax contained in the prices of tax-inclusive orders; subtracted from net revenue. */
  includedTax: number;
  /** Tax returned with refunds. */
  refundedTax: number;
  /** Our net revenue excluding taxes. */
  netRevenue: number;
  /** Shopify's "Total sales" definition: net revenue + taxes − refunded tax. For reconciliation. */
  shopifyTotalSales: number;
  cogs: number;
  grossProfit: number;
  /** Carrier cost + fulfilment cost. */
  shippingCost: number;
  paymentFees: number;
  adSpend: number;
  contributionMargin: number;
  fixedCosts: number;
  netProfit: number;
  /** Net profit / net revenue, as a fraction (0.12 = 12 %). */
  margin: number | null;
  contributionMarginRate: number | null;
  /** Net revenue / total ad spend. */
  blendedRoas: number | null;
  /** Marketing efficiency ratio: net revenue / total ad spend (same number as blended ROAS). */
  mer: number | null;
  /** Ad spend / net revenue, as a fraction (0.31 = 31 %). */
  adSpendShare: number | null;
  /** (Net revenue − COGS − shipping − fees) / net revenue: what is left of each sale to pay for ads. */
  contributionRateBeforeAds: number | null;
  breakEvenRoas: number | null;
  aov: number | null;
  newCustomers: number;
  returningOrders: number;
  newCustomerRevenue: number;
  cac: number | null;
  ncRoas: number | null;
  /** Spend and purchase value from Meta only (the rest of ad spend is from manual channels). */
  metaSpend: number;
  metaPurchaseValue: number;
  /** Meta purchase value ÷ Meta spend, as Ads Manager shows it. */
  metaRoas: number | null;
  /** Conversion value every ad platform claims, Meta plus manual channels. */
  platformPurchaseValue: number;
}

export interface DayPoint {
  day: DayKey;
  netRevenue: number;
  adSpend: number;
  netProfit: number;
  contributionMargin: number;
  orders: number;
}
