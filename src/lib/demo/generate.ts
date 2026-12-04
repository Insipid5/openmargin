/**
 * Deterministic demo data for a believable direct-to-consumer coffee gear store:
 * 8 products, ~180 days of orders with weekly seasonality, growth and a
 * Black Friday / Cyber Monday spike, returning customers, refunds and six Meta
 * campaigns with plausible ROAS. Same seed + same end day ⇒ identical data.
 */
import { addDays, eachDay } from "@/lib/metrics/dates";
import { COUNTRY_GROUPS, type CostRule, type Expense } from "@/lib/metrics/cost-rules";
import type { DayKey } from "@/lib/metrics/types";

export const DEMO_TIMEZONE = "America/New_York";
export const DEMO_CURRENCY = "USD";
export const DEMO_DAYS = 180;

/** Mulberry32: tiny, fast, deterministic PRNG. */
export function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + next() * (max - min),
    int: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    chance: (p: number) => next() < p,
    pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!,
    weighted: <T,>(items: readonly (readonly [T, number])[]) => {
      const total = items.reduce((s, [, w]) => s + w, 0);
      let r = next() * total;
      for (const [item, w] of items) if ((r -= w) <= 0) return item;
      return items[items.length - 1]![0];
    },
    /** Approximately normal noise around 1 with the given spread. */
    noise: (spread: number) => 1 + (next() + next() + next() - 1.5) * spread,
  };
}

export interface DemoVariant {
  title: string;
  sku: string;
  price: number;
  unitCost: number | null;
}

export interface DemoProduct {
  key: string;
  title: string;
  /** Relative popularity. */
  weight: number;
  /** Chance a unit gets refunded. */
  refundRate: number;
  variants: DemoVariant[];
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    key: "cold-brew",
    title: "Cold Brew Kit",
    weight: 22,
    refundRate: 0.03,
    variants: [
      { title: "Matte Black", sku: "CBK-BLK", price: 48, unitCost: 13.8 },
      { title: "Glacier White", sku: "CBK-WHT", price: 48, unitCost: 13.8 },
    ],
  },
  {
    key: "pour-over",
    title: "Pour-Over Starter Set",
    weight: 16,
    refundRate: 0.04,
    variants: [{ title: "Default Title", sku: "POS-01", price: 64, unitCost: 21.5 }],
  },
  {
    key: "grinder",
    title: "Conical Burr Grinder",
    weight: 9,
    refundRate: 0.07,
    variants: [
      { title: "Steel", sku: "GRD-STL", price: 129, unitCost: 52 },
      { title: "Walnut", sku: "GRD-WAL", price: 149, unitCost: 58 },
    ],
  },
  {
    key: "kettle",
    title: "Gooseneck Kettle",
    weight: 11,
    refundRate: 0.05,
    variants: [
      { title: "Stovetop", sku: "KET-STV", price: 59, unitCost: 19 },
      { title: "Electric", sku: "KET-ELC", price: 89, unitCost: 34 },
    ],
  },
  {
    key: "beans",
    title: "Single-Origin Sampler",
    weight: 18,
    refundRate: 0.01,
    variants: [
      { title: "3 × 250 g", sku: "SMP-3", price: 36, unitCost: 12.6 },
      { title: "6 × 250 g", sku: "SMP-6", price: 66, unitCost: 24 },
    ],
  },
  {
    key: "filters",
    title: "Paper Filters (100)",
    weight: 14,
    refundRate: 0.005,
    // No unit cost in Shopify: exercises the default COGS % fallback.
    variants: [{ title: "Default Title", sku: "FLT-100", price: 9, unitCost: null }],
  },
  {
    key: "tumbler",
    title: "Insulated Travel Tumbler",
    weight: 8,
    refundRate: 0.06,
    variants: [
      { title: "Sage", sku: "TMB-SGE", price: 32, unitCost: 15.5 },
      { title: "Charcoal", sku: "TMB-CHR", price: 32, unitCost: 15.5 },
    ],
  },
  {
    key: "scale",
    title: "Brew Scale with Timer",
    weight: 6,
    refundRate: 0.09,
    variants: [{ title: "Default Title", sku: "SCL-01", price: 45, unitCost: 23 }],
  },
];

export interface DemoCampaign {
  id: string;
  name: string;
  /** Share of daily budget while active. */
  share: number;
  /** Meta-reported ROAS (Meta over-attributes, so these sum above blended). */
  roas: number;
  cpm: number;
  ctr: number;
  active: (dayIndex: number, isPromo: boolean) => boolean;
  adsets: { name: string; ads: string[] }[];
}

const DEMO_CAMPAIGNS: DemoCampaign[] = [
  {
    id: "120210000000001",
    name: "Prospecting | Advantage+ Shopping",
    share: 0.38,
    roas: 3.1,
    cpm: 14,
    ctr: 0.013,
    active: () => true,
    adsets: [{ name: "Advantage+ audience", ads: ["UGC: morning routine", "Founder story 30s", "Static: cold brew in 3 steps"] }],
  },
  {
    id: "120210000000002",
    name: "Prospecting | Broad | Creators",
    share: 0.22,
    roas: 2.2,
    cpm: 12,
    ctr: 0.011,
    active: () => true,
    adsets: [
      { name: "Broad US 25–54", ads: ["Creator: Maya unboxing", "Creator: pour-over ASMR"] },
      { name: "Broad US 18–34", ads: ["Creator: dorm cold brew", "Meme carousel"] },
    ],
  },
  {
    id: "120210000000003",
    name: "Retargeting | Viewed 30d",
    share: 0.11,
    roas: 6.4,
    cpm: 22,
    ctr: 0.021,
    active: () => true,
    adsets: [{ name: "Viewed product, no purchase", ads: ["Carousel: bestsellers", "Reviews montage"] }],
  },
  {
    id: "120210000000004",
    name: "Creative testing | Hooks",
    share: 0.1,
    roas: 1.4,
    cpm: 11,
    ctr: 0.009,
    active: () => true,
    adsets: [
      { name: "Hook test A", ads: ["Hook: 'stop buying cold brew'", "Hook: '$2 coffee'"] },
      { name: "Hook test B", ads: ["Hook: barista reacts", "Hook: grinder sound on"] },
    ],
  },
  {
    id: "120210000000005",
    name: "Interests | Coffee enthusiasts",
    share: 0.19,
    roas: 1.15,
    cpm: 16,
    ctr: 0.008,
    // Switched off after it kept losing money.
    active: (i) => i < 120,
    adsets: [{ name: "Interest: specialty coffee", ads: ["Static: grinder close-up", "Video: latte art"] }],
  },
  {
    id: "120210000000006",
    name: "BFCM | 25% off sitewide",
    share: 0.45,
    roas: 4.2,
    cpm: 26,
    ctr: 0.017,
    active: (_i, promo) => promo,
    adsets: [
      { name: "Past purchasers", ads: ["Email-style static: 25% off"] },
      { name: "Lookalike 1% purchasers", ads: ["Countdown video", "Gift guide carousel"] },
    ],
  },
];

/**
 * The second demo store: a small European tea shop that sells in EUR with VAT
 * inside its prices, so the combined "All stores" view has a second currency to convert.
 */
export const TEA_PRODUCTS: DemoProduct[] = [
  {
    key: "sencha",
    title: "Kyoto Sencha 100 g",
    weight: 20,
    refundRate: 0.01,
    variants: [{ title: "Default Title", sku: "TEA-SEN", price: 16, unitCost: 4.6 }],
  },
  {
    key: "matcha",
    title: "Ceremonial Matcha Set",
    weight: 9,
    refundRate: 0.05,
    variants: [
      { title: "Bamboo whisk", sku: "MAT-SET", price: 58, unitCost: 21 },
      { title: "Refill tin 30 g", sku: "MAT-REF", price: 24, unitCost: 8.5 },
    ],
  },
  {
    key: "teapot",
    title: "Cast Iron Teapot",
    weight: 6,
    refundRate: 0.06,
    variants: [{ title: "0.8 l", sku: "POT-08", price: 72, unitCost: 29 }],
  },
  {
    key: "beans",
    title: "Earl Grey Loose Leaf 250 g",
    weight: 15,
    refundRate: 0.01,
    variants: [{ title: "Default Title", sku: "TEA-EGR", price: 19, unitCost: 5.9 }],
  },
  {
    key: "filters",
    title: "Tea Filter Bags (100)",
    weight: 10,
    refundRate: 0.005,
    variants: [{ title: "Default Title", sku: "TFB-100", price: 6, unitCost: null }],
  },
];

const TEA_CAMPAIGNS: DemoCampaign[] = [
  {
    id: "120220000000001",
    name: "Prospecting | Advantage+ | DACH",
    share: 0.55,
    roas: 2.8,
    cpm: 9,
    ctr: 0.012,
    active: () => true,
    adsets: [{ name: "Advantage+ audience DE/AT/CH", ads: ["Video: matcha ritual", "Static: tea of the month"] }],
  },
  {
    id: "120220000000002",
    name: "Retargeting | Cart 14d",
    share: 0.2,
    roas: 5.6,
    cpm: 15,
    ctr: 0.019,
    active: () => true,
    adsets: [{ name: "Added to cart, no purchase", ads: ["Carousel: bestsellers"] }],
  },
  {
    id: "120220000000003",
    name: "Interests | Tea lovers",
    share: 0.25,
    roas: 1.2,
    cpm: 12,
    ctr: 0.008,
    active: () => true,
    adsets: [{ name: "Interest: tea", ads: ["Static: teapot close-up"] }],
  },
];

/** Shipping weight per SKU in grams (product plus its own packaging), for the demo's weight-based rates. */
export const DEMO_GRAMS: Record<string, number> = {
  "CBK-BLK": 1400,
  "CBK-WHT": 1400,
  "POS-01": 900,
  "GRD-STL": 2600,
  "GRD-WAL": 2700,
  "KET-STV": 1100,
  "KET-ELC": 1500,
  "SMP-3": 800,
  "SMP-6": 1550,
  "FLT-100": 150,
  "TMB-SGE": 450,
  "TMB-CHR": 450,
  "SCL-01": 600,
  "TEA-SEN": 140,
  "MAT-SET": 650,
  "MAT-REF": 90,
  "POT-08": 1800,
  "TEA-EGR": 300,
  "TFB-100": 60,
};

/** A cost rule of a demo store, dated in days after the demo's first day (null: open). */
export type DemoRule = Omit<CostRule, "id" | "effectiveFrom" | "effectiveTo"> & { from?: number; to?: number };
export type DemoExpense = Omit<Expense, "id" | "startDate" | "endDate"> & { from: number; to?: number };

export interface DemoProfile {
  name: string;
  currency: string;
  timezone: string;
  /** Orders on an average day at the start. */
  baseOrders: number;
  products: DemoProduct[];
  campaigns: DemoCampaign[];
  /** VAT or sales tax rate; with `taxesIncluded` it is inside the prices. */
  taxRate: number;
  taxesIncluded: boolean;
  shipping: { standard: number; express: number; freeFrom: number };
  /** Manual spend channels (Google, TikTok) as in the coffee store. */
  manualChannels: boolean;
  costChanges: { sku: string; day: number; unitCost: number; source: "manual" | "csv" }[];
  idBase: number;
  firstOrderNumber: number;
  /** Ad budget relative to the coffee store's blended ROAS target (1 = same). */
  adScale: number;
  settings: DemoData["settings"];
  /** Ship-to countries with weights; the first is home. */
  countries: readonly (readonly [string, number])[];
  /** Carrier per shipping method at home, and abroad. */
  carriers: { home: Record<string, string>; abroad: string };
  /** Share of orders from a marketplace channel (name) beside the online store. */
  marketplace: { channel: string; share: number } | null;
  costRules: DemoRule[];
  expenses: DemoExpense[];
}

/**
 * Supplier price changes, as a merchant would record them in the COGS ledger:
 * the cost applies to orders from `day` (days after the demo's first day).
 */
export const DEMO_COST_CHANGES: { sku: string; day: number; unitCost: number; source: "manual" | "csv" }[] = [
  { sku: "GRD-STL", day: 110, unitCost: 47.5, source: "manual" },
  { sku: "TMB-SGE", day: 150, unitCost: 17.9, source: "csv" },
  { sku: "TMB-CHR", day: 150, unitCost: 17.9, source: "csv" },
];

/** Every 97th order carries a tip: Shopify counts it in the order total, revenue does not. Shows up in the reconcile view. */
export const DEMO_TIP_EVERY = 97;
export const DEMO_TIP = 3;

export interface DemoData {
  settings: {
    currency: string;
    timezone: string;
    paymentFeePercent: number;
    paymentFeeFixed: number;
    gatewayFees: Record<string, { percent: number; fixed: number }>;
    fulfilmentCostPerOrder: number;
    shippingRates: Record<string, number>;
    shippingCostFromCharged: boolean;
    monthlyFixedCosts: number;
    defaultCogsPercent: number;
  };
  products: { id: string; title: string }[];
  variants: { id: string; productId: string; title: string; sku: string; price: number; unitCost: number | null }[];
  customers: { id: string; firstOrderAt: Date }[];
  orders: {
    id: string;
    name: string;
    createdAt: Date;
    updatedAt: Date;
    cancelledAt: null;
    currency: string;
    customerId: string;
    financialStatus: string;
    gateway: string;
    shippingMethod: string;
    weightGrams: number;
    shipCountry: string;
    salesChannel: string;
    shippingCarrier: string;
    grossSales: number;
    discounts: number;
    shippingCharged: number;
    taxes: number;
    taxesIncluded: boolean;
    totalPrice: number;
    test: boolean;
  }[];
  orderLines: {
    id: string;
    orderId: string;
    productId: string;
    variantId: string;
    title: string;
    variantTitle: string;
    sku: string;
    quantity: number;
    unitPrice: number;
    discount: number;
    /** Unit cost at the time of the order (null: default COGS %). */
    unitCost: number | null;
  }[];
  refunds: { id: string; orderId: string; createdAt: Date; amount: number; tax: number; lines: { lineId: string; quantity: number }[] }[];
  cogsLedger: { variantId: string; effectiveFrom: string; unitCost: number; source: "shopify" | "manual" | "csv" }[];
  /** Cost rules and expenses, dated within the demo. */
  costRules: Omit<CostRule, "id">[];
  expenses: Omit<Expense, "id">[];
  manualAdSpend: { date: string; channel: "google" | "tiktok"; spend: number; conversions: number; conversionValue: number }[];
  adInsights: {
    date: string;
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
  }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Black Friday (day after the 4th Thursday of November) for a year. */
export function blackFriday(year: number): DayKey {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstThursday = 1 + ((4 - nov1 + 7) % 7);
  return `${year}-11-${String(firstThursday + 22).padStart(2, "0")}`;
}

/** UTC instant for a local wall-clock hour on `day` in Berlin (CET/CEST approximated by month). */
function berlinInstant(day: DayKey, hour: number): Date {
  const month = Number(day.slice(5, 7));
  const offset = month >= 4 && month <= 10 ? -2 : -1;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 0, 0, 0) + (hour + offset) * 3_600_000);
}

/** UTC instant for a local wall-clock hour on `day` in New York (EST/EDT approximated by month). */
function nyInstant(day: DayKey, hour: number): Date {
  const month = Number(day.slice(5, 7));
  const offset = month >= 4 && month <= 10 ? 4 : 5;
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, 0, 0, 0) + (hour + offset) * 3_600_000);
}

/** The coffee store (store 1 of the demo). */
export const COFFEE_PROFILE: DemoProfile = {
  name: "Northbound Coffee Gear",
  currency: DEMO_CURRENCY,
  timezone: DEMO_TIMEZONE,
  baseOrders: 34,
  products: DEMO_PRODUCTS,
  campaigns: DEMO_CAMPAIGNS,
  taxRate: 0.0725,
  taxesIncluded: false,
  shipping: { standard: 6.95, express: 14.95, freeFrom: 75 },
  manualChannels: true,
  costChanges: DEMO_COST_CHANGES,
  idBase: 0,
  firstOrderNumber: 1001,
  adScale: 1,
  settings: {
    currency: DEMO_CURRENCY,
    timezone: DEMO_TIMEZONE,
    paymentFeePercent: 2.9,
    paymentFeeFixed: 0.3,
    gatewayFees: { paypal: { percent: 3.49, fixed: 0.49 }, klarna: { percent: 5.99, fixed: 0.3 } },
    fulfilmentCostPerOrder: 2.75,
    shippingRates: { Standard: 5.4, "Free shipping": 5.4, Express: 11.9 },
    shippingCostFromCharged: true,
    // Fixed costs live in the expenses ledger below.
    monthlyFixedCosts: 0,
    defaultCogsPercent: 30,
  },
  countries: [
    ["US", 88],
    ["CA", 7],
    ["GB", 3],
    ["AU", 2],
  ],
  carriers: { home: { Standard: "USPS", "Free shipping": "USPS", Express: "UPS" }, abroad: "DHL Express" },
  marketplace: { channel: "TikTok", share: 0.05 },
  costRules: [
    // US ground by weight band; the 0–1 kg rate went up on day 150 (a dated rule, older orders keep the old rate).
    { kind: "shipping", name: "USPS Ground 0–1 kg", priority: 100, countries: ["US"], methods: ["USPS"], channels: [], gateways: [], minGrams: 0, maxGrams: 1000, fixedCents: 510, perKgCents: 0, perItemCents: 0, percent: 0, to: 149 },
    { kind: "shipping", name: "USPS Ground 0–1 kg (2026 rates)", priority: 100, countries: ["US"], methods: ["USPS"], channels: [], gateways: [], minGrams: 0, maxGrams: 1000, fixedCents: 535, perKgCents: 0, perItemCents: 0, percent: 0, from: 150 },
    { kind: "shipping", name: "USPS Ground 1–2 kg", priority: 100, countries: ["US"], methods: ["USPS"], channels: [], gateways: [], minGrams: 1000, maxGrams: 2000, fixedCents: 640, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "USPS Ground 2–5 kg", priority: 100, countries: ["US"], methods: ["USPS"], channels: [], gateways: [], minGrams: 2000, maxGrams: 5000, fixedCents: 520, perKgCents: 110, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "USPS Ground 5–30 kg", priority: 100, countries: ["US"], methods: ["USPS"], channels: [], gateways: [], minGrams: 5000, maxGrams: 30000, fixedCents: 690, perKgCents: 120, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "UPS 2nd Day Air", priority: 100, countries: ["US"], methods: ["UPS"], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 1090, perKgCents: 140, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "DHL Express zone 1", priority: 100, countries: ["CA"], methods: ["DHL"], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 1450, perKgCents: 310, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "DHL Express zone 2", priority: 100, countries: ["GB", ...COUNTRY_GROUPS.EU!], methods: ["DHL"], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 1980, perKgCents: 440, perItemCents: 0, percent: 0 },
    // No rule for Australia: those orders fall back to the shipping rate in settings and show on Data health.
    { kind: "packaging", name: "Mailer box + filler", priority: 100, countries: [], methods: [], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 120, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "pick", name: "3PL pick fee", priority: 100, countries: [], methods: [], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 0, perKgCents: 0, perItemCents: 45, percent: 0 },
    { kind: "gateway", name: "Shopify Payments (Basic, US)", priority: 100, countries: [], methods: [], channels: [], gateways: ["shopify_payments"], minGrams: null, maxGrams: null, fixedCents: 30, perKgCents: 0, perItemCents: 0, percent: 2.9 },
    { kind: "gateway", name: "PayPal", priority: 100, countries: [], methods: [], channels: [], gateways: ["paypal"], minGrams: null, maxGrams: null, fixedCents: 49, perKgCents: 0, perItemCents: 0, percent: 3.49 },
    { kind: "gateway", name: "Klarna", priority: 100, countries: [], methods: [], channels: [], gateways: ["klarna"], minGrams: null, maxGrams: null, fixedCents: 30, perKgCents: 0, perItemCents: 0, percent: 5.99 },
    { kind: "channel", name: "TikTok Shop commission", priority: 100, countries: [], methods: [], channels: ["TikTok"], gateways: [], minGrams: null, maxGrams: null, fixedCents: 30, perKgCents: 0, perItemCents: 0, percent: 6 },
  ],
  expenses: [
    { name: "Salaries", kind: "fixed", amount: 8400, percent: 0, recurrence: "monthly", from: 0, channel: null },
    { name: "Warehouse rent", kind: "fixed", amount: 2100, percent: 0, recurrence: "monthly", from: 0, channel: null },
    { name: "Shopify plan and apps", kind: "fixed", amount: 380, percent: 0, recurrence: "monthly", from: 0, channel: null },
    { name: "Business insurance", kind: "fixed", amount: 960, percent: 0, recurrence: "yearly", from: 0, channel: null },
    { name: "Product photo shoot", kind: "fixed", amount: 1200, percent: 0, recurrence: "once", from: 120, channel: null },
    { name: "Meta ads agency (5% of Meta spend)", kind: "ad_spend_pct", amount: 0, percent: 5, recurrence: "monthly", from: 90, channel: "meta" },
  ],
};

/** The tea store (store 2 of the demo): EUR, VAT included, about a sixth of the coffee store's orders. */
export const TEA_PROFILE: DemoProfile = {
  name: "Fjord & Leaf Tea",
  currency: "EUR",
  timezone: "Europe/Berlin",
  baseOrders: 6,
  products: TEA_PRODUCTS,
  campaigns: TEA_CAMPAIGNS,
  taxRate: 0.19,
  taxesIncluded: true,
  shipping: { standard: 4.9, express: 9.9, freeFrom: 49 },
  manualChannels: false,
  costChanges: [{ sku: "MAT-SET", day: 120, unitCost: 23.5, source: "manual" }],
  idBase: 50_000_000,
  firstOrderNumber: 2001,
  adScale: 0.7,
  settings: {
    currency: "EUR",
    timezone: "Europe/Berlin",
    paymentFeePercent: 1.5,
    paymentFeeFixed: 0.25,
    gatewayFees: { paypal: { percent: 2.49, fixed: 0.35 }, klarna: { percent: 2.99, fixed: 0.35 } },
    fulfilmentCostPerOrder: 1.9,
    shippingRates: { Standard: 4.2, "Free shipping": 4.2, Express: 8.5 },
    shippingCostFromCharged: true,
    monthlyFixedCosts: 0,
    defaultCogsPercent: 30,
  },
  countries: [
    ["DE", 70],
    ["AT", 14],
    ["CH", 9],
    ["NL", 7],
  ],
  carriers: { home: { Standard: "DHL Paket", "Free shipping": "DHL Paket", Express: "DHL Express" }, abroad: "DHL Paket" },
  marketplace: null,
  costRules: [
    { kind: "shipping", name: "DHL Paket DE", priority: 100, countries: ["DE"], methods: ["DHL Paket"], channels: [], gateways: [], minGrams: null, maxGrams: 5000, fixedCents: 410, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "DHL Paket EU zone 1", priority: 100, countries: ["AT", "NL"], methods: ["DHL Paket"], channels: [], gateways: [], minGrams: null, maxGrams: 5000, fixedCents: 890, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "DHL Paket CH (customs)", priority: 100, countries: ["CH"], methods: ["DHL"], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 1590, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "shipping", name: "DHL Express DE", priority: 100, countries: ["DE"], methods: ["DHL Express"], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 790, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "packaging", name: "Tea tin mailer", priority: 100, countries: [], methods: [], channels: [], gateways: [], minGrams: null, maxGrams: null, fixedCents: 85, perKgCents: 0, perItemCents: 0, percent: 0 },
    { kind: "gateway", name: "Shopify Payments", priority: 100, countries: [], methods: [], channels: [], gateways: ["shopify_payments"], minGrams: null, maxGrams: null, fixedCents: 25, perKgCents: 0, perItemCents: 0, percent: 1.5 },
    { kind: "gateway", name: "PayPal", priority: 100, countries: [], methods: [], channels: [], gateways: ["paypal"], minGrams: null, maxGrams: null, fixedCents: 35, perKgCents: 0, perItemCents: 0, percent: 2.49 },
    { kind: "gateway", name: "Klarna", priority: 100, countries: [], methods: [], channels: [], gateways: ["klarna"], minGrams: null, maxGrams: null, fixedCents: 35, perKgCents: 0, perItemCents: 0, percent: 2.99 },
  ],
  expenses: [
    { name: "Studio rent", kind: "fixed", amount: 420, percent: 0, recurrence: "monthly", from: 0, channel: null },
    { name: "Shopify plan", kind: "fixed", amount: 36, percent: 0, recurrence: "monthly", from: 0, channel: null },
    { name: "Accountant", kind: "fixed", amount: 540, percent: 0, recurrence: "yearly", from: 0, channel: null },
  ],
};

export function generateDemoData(endDay: DayKey, seed = 20261127, profile: DemoProfile = COFFEE_PROFILE): DemoData {
  const rnd = prng(seed);
  const startDay = addDays(endDay, -(DEMO_DAYS - 1));
  const days = eachDay(startDay, endDay);
  const P = profile;
  const id = (n: number) => P.idBase + n;
  // Wall-clock hours in the store's timezone (New York, or Berlin for the tea store).
  const localInstant = P.timezone === DEMO_TIMEZONE ? nyInstant : berlinInstant;

  const products = P.products.map((p, i) => ({ id: `gid://shopify/Product/${id(8_100_000 + i)}`, title: p.title }));
  const variants: DemoData["variants"] = [];
  /** Unit cost of a SKU on demo day `i`, following the profile's cost changes. */
  const costOn = (sku: string, base: number | null, i: number) => {
    let cost = base;
    for (const c of P.costChanges) if (c.sku === sku && i >= c.day) cost = c.unitCost;
    return cost;
  };
  const catalog = P.products.map((p, i) => ({
    ...p,
    productId: products[i]!.id,
    variants: p.variants.map((v, j) => {
      const row = { id: `gid://shopify/ProductVariant/${id(46_000_000 + i * 10 + j)}`, productId: products[i]!.id, ...v };
      // Shopify shows today's cost; the ledger keeps the history.
      variants.push({ ...row, unitCost: costOn(v.sku, v.unitCost, DEMO_DAYS) });
      return row;
    }),
  }));
  const productWeights = catalog.map((p) => [p, p.weight] as const);

  const promoDays = new Set<DayKey>();
  for (const year of new Set(days.map((d) => Number(d.slice(0, 4))))) {
    const bf = blackFriday(year);
    for (let k = -3; k <= 4; k++) promoDays.add(addDays(bf, k)); // Mon before BF → Cyber Tuesday
  }
  const bfDays = new Set([...promoDays].filter((d) => days.includes(d)));

  const customers: DemoData["customers"] = [];
  const orders: DemoData["orders"] = [];
  const orderLines: DemoData["orderLines"] = [];
  const refunds: DemoData["refunds"] = [];
  const adInsights: DemoData["adInsights"] = [];
  const manualAdSpend: DemoData["manualAdSpend"] = [];
  const pastCustomers: string[] = [];

  let orderNumber = P.firstOrderNumber;
  let lineNumber = 1;
  let refundNumber = 1;

  days.forEach((day, i) => {
    const dayStart = orders.length;
    const date = new Date(`${day}T12:00:00Z`);
    const weekday = date.getUTCDay();
    const isPromo = bfDays.has(day);
    const isToday = day === endDay;
    const growth = 1 + (i / DEMO_DAYS) * 0.45;
    const weekly = [1.12, 1.08, 1.0, 0.97, 0.95, 0.9, 1.02][weekday]!;
    const promoLift = isPromo ? (day === blackFriday(Number(day.slice(0, 4))) ? 3.4 : 2.1) : 1;
    // A soft late-summer dip and an early-autumn recovery.
    const season = 1 - 0.1 * Math.exp(-(((i - 55) / 18) ** 2));
    const orderCount = Math.round(P.baseOrders * growth * weekly * promoLift * season * rnd.noise(0.18) * (isToday ? 0.58 : 1));

    let dayNet = 0;
    for (let n = 0; n < orderCount; n++) {
      // Returning customers become more common as the customer base grows.
      const returningShare = Math.min(0.34, 0.06 + pastCustomers.length / 9000) * (isPromo ? 1.35 : 1);
      let customerId: string;
      let isNew = false;
      let createdAt: Date;
      if (pastCustomers.length > 50 && rnd.chance(returningShare)) {
        // Bias towards recent buyers: refills and add-ons.
        const idx = Math.floor(pastCustomers.length * (1 - rnd.next() ** 2.2));
        customerId = pastCustomers[Math.min(idx, pastCustomers.length - 1)]!;
        createdAt = localInstant(day, rnd.between(6, 23.9));
      } else {
        isNew = true;
        customerId = `gid://shopify/Customer/${id(7_200_000 + customers.length)}`;
        createdAt = localInstant(day, rnd.between(6, 23.9));
        customers.push({ id: customerId, firstOrderAt: createdAt });
        pastCustomers.push(customerId);
      }

      const orderId = `gid://shopify/Order/${id(6_100_000 + orderNumber)}`;
      const lineCount = rnd.weighted([
        [1, 62],
        [2, 28],
        [3, 10],
      ] as const);
      const chosen = new Set<(typeof catalog)[number]>();
      while (chosen.size < lineCount) chosen.add(rnd.weighted(productWeights));
      // Repeat buyers skew to consumables.
      if (!isNew && rnd.chance(0.55)) chosen.add(rnd.pick(catalog.filter((p) => p.key === "beans" || p.key === "filters")));

      const discountRate = isPromo ? (rnd.chance(0.82) ? 0.25 : 0) : rnd.chance(0.24) ? rnd.pick([0.1, 0.1, 0.15, 0.2]) : 0;
      let gross = 0;
      let discountTotal = 0;
      const lines: DemoData["orderLines"] = [];
      for (const p of chosen) {
        const v = rnd.pick(p.variants);
        const qty = p.key === "filters" || p.key === "beans" ? rnd.weighted([[1, 70], [2, 22], [3, 8]] as const) : rnd.chance(0.06) ? 2 : 1;
        const lineGross = v.price * qty;
        const discount = r2(lineGross * discountRate);
        gross += lineGross;
        discountTotal += discount;
        lines.push({
          id: `gid://shopify/LineItem/${id(15_000_000 + lineNumber++)}`,
          orderId,
          productId: p.productId,
          variantId: v.id,
          title: p.title,
          variantTitle: v.title,
          sku: v.sku,
          quantity: qty,
          unitPrice: v.price,
          discount,
          unitCost: costOn(v.sku, v.unitCost, i),
        });
      }

      const subtotal = gross - discountTotal;
      const method = rnd.chance(0.1) ? "Express" : subtotal >= P.shipping.freeFrom ? "Free shipping" : "Standard";
      const shipping = method === "Express" ? P.shipping.express : method === "Standard" ? P.shipping.standard : 0;
      // VAT stores: tax is inside the prices (gross × rate ÷ (1 + rate)); US sales tax is added on top.
      const taxes = P.taxesIncluded ? r2(((subtotal + shipping) * P.taxRate) / (1 + P.taxRate)) : r2(subtotal * P.taxRate);
      const total = P.taxesIncluded ? r2(subtotal + shipping) : r2(subtotal + shipping + taxes);
      const gateway = rnd.weighted([
        ["shopify_payments", 78],
        ["paypal", 16],
        ["klarna", 6],
      ] as const);
      // Country, channel and weight come from a hash of the order number: no PRNG draws, so the rest of the demo is unchanged.
      const h = (k: number) => (((orderNumber * 2654435761 + k * 40503) >>> 0) % 10_000) / 10_000;
      const country = pickWeighted(P.countries, h(1));
      const abroad = country !== P.countries[0]![0];
      const carrier = abroad ? P.carriers.abroad : (P.carriers.home[method] ?? P.carriers.abroad);
      const salesChannel = P.marketplace && h(2) < P.marketplace.share ? P.marketplace.channel : "Online Store";
      const weightGrams = 150 + lines.reduce((n, l) => n + (DEMO_GRAMS[l.sku] ?? 500) * l.quantity, 0);

      // Refunds: some units come back 4–21 days later.
      let refundStatus = "PAID";
      const refundLines: { lineId: string; quantity: number }[] = [];
      let refundAmount = 0;
      const refundDay = addDays(day, rnd.int(4, 21));
      for (const l of lines) {
        const p = catalog.find((c) => c.productId === l.productId)!;
        if (refundDay <= endDay && rnd.chance(p.refundRate * (isPromo ? 1.4 : 1))) {
          refundLines.push({ lineId: l.id, quantity: l.quantity });
          refundAmount += l.unitPrice * l.quantity - l.discount;
        }
      }
      if (refundLines.length) {
        refundStatus = refundLines.length === lines.length ? "REFUNDED" : "PARTIALLY_REFUNDED";
        const refundAt = localInstant(refundDay, rnd.between(9, 18));
        const refundTax = P.taxesIncluded ? r2((refundAmount * P.taxRate) / (1 + P.taxRate)) : r2(refundAmount * P.taxRate);
        const refundNet = P.taxesIncluded ? refundAmount - refundTax : refundAmount;
        refunds.push({ id: `gid://shopify/Refund/${id(990_000 + refundNumber++)}`, orderId, createdAt: refundAt, amount: r2(refundNet), tax: refundTax, lines: refundLines });
      }

      orders.push({
        id: orderId,
        name: `#${orderNumber++}`,
        createdAt,
        updatedAt: createdAt,
        cancelledAt: null,
        currency: P.currency,
        customerId,
        financialStatus: refundStatus,
        gateway,
        shippingMethod: method,
        weightGrams,
        shipCountry: country,
        salesChannel,
        shippingCarrier: carrier,
        grossSales: r2(gross),
        discounts: r2(discountTotal),
        shippingCharged: shipping,
        taxes,
        taxesIncluded: P.taxesIncluded,
        totalPrice: orderNumber % DEMO_TIP_EVERY === 0 ? r2(total + DEMO_TIP) : total,
        test: false,
      });
      orderLines.push(...lines);
      dayNet += subtotal + shipping;
    }

    // Ad spend follows revenue at a target blended ROAS; promo days run hotter.
    const targetBlended = isPromo ? 3.6 : 3.05 + Math.sin(i / 11) * 0.25;
    const budget = ((dayNet / targetBlended) * rnd.noise(0.08)) * P.adScale;
    // Typed-in spend for channels without a connector: Google search for the last 75 days,
    // a TikTok test for the last 28 (it does not pay back). Deterministic wobble, no PRNG draws.
    const wobble = (k: number) => 1 + 0.15 * Math.sin(i * 1.7 + k);
    if (P.manualChannels && i >= DEMO_DAYS - 75) {
      const spend = r2(budget * 0.09 * wobble(1));
      const value = r2(spend * 3.3 * wobble(2));
      manualAdSpend.push({ date: day, channel: "google", spend, conversions: Math.round(value / 61), conversionValue: value });
    }
    if (P.manualChannels && i >= DEMO_DAYS - 28) {
      const spend = r2(95 * wobble(3));
      const value = r2(spend * 1.35 * wobble(4));
      manualAdSpend.push({ date: day, channel: "tiktok", spend, conversions: Math.round(value / 44), conversionValue: value });
    }
    if (isToday) seedLossOrder(orders.slice(dayStart), orderLines, P);
    const live = P.campaigns.filter((c) => c.active(i, isPromo));
    const shareSum = live.reduce((s, c) => s + c.share, 0);
    for (const c of live) {
      const campaignSpend = (budget * c.share) / shareSum;
      const ads = c.adsets.flatMap((a, ai) => a.ads.map((ad, di) => ({ adset: a, ai, ad, di })));
      const weights = ads.map((_, k) => 1 / (k + 1.4));
      const wSum = weights.reduce((s, w) => s + w, 0);
      ads.forEach(({ adset, ai, ad, di }, k) => {
        const spend = r2(((campaignSpend * weights[k]!) / wSum) * rnd.noise(0.2));
        const impressions = Math.round((spend / c.cpm) * 1000 * rnd.noise(0.1));
        const clicks = Math.round(impressions * c.ctr * rnd.noise(0.2));
        // Earlier ads in a set are the winners.
        const adRoas = c.roas * (1.25 - di * 0.18) * rnd.noise(0.35);
        const value = r2(Math.max(0, spend * adRoas));
        adInsights.push({
          date: day,
          campaignId: c.id,
          campaignName: c.name,
          adsetId: `${c.id}${String(ai + 1).padStart(2, "0")}`,
          adsetName: adset.name,
          adId: `${c.id}${String(ai + 1).padStart(2, "0")}${String(di + 1).padStart(2, "0")}`,
          adName: ad,
          spend,
          impressions,
          clicks,
          purchases: Math.round(value / 58),
          purchaseValue: value,
        });
      });
    }
  });

  const dated = (from: number | undefined) => (from === undefined ? null : addDays(startDay, from));
  return {
    settings: P.settings,
    costRules: P.costRules.map(({ from, to, ...r }) => ({ ...r, effectiveFrom: dated(from), effectiveTo: dated(to) })),
    expenses: P.expenses.map(({ from, to, ...e }) => ({ ...e, startDate: addDays(startDay, from), endDate: dated(to) })),
    products,
    variants,
    customers,
    orders,
    orderLines,
    refunds,
    adInsights,
    manualAdSpend,
    cogsLedger: catalog.flatMap((p) =>
      p.variants.flatMap((v) => [
        ...(v.unitCost === null ? [] : [{ variantId: v.id, effectiveFrom: startDay, unitCost: v.unitCost, source: "shopify" as const }]),
        ...P.costChanges.filter((c) => c.sku === v.sku).map((c) => ({ variantId: v.id, effectiveFrom: addDays(startDay, c.day), unitCost: c.unitCost, source: c.source })),
      ]),
    ),
  };
}

function pickWeighted<T>(items: readonly (readonly [T, number])[], u: number): T {
  const total = items.reduce((n, [, w]) => n + w, 0);
  let r = u * total;
  for (const [item, w] of items) if ((r -= w) < 0) return item;
  return items[items.length - 1]![0];
}

/** Discount of the demo's guaranteed loss order: below every product's cost share, so it loses money before ads. */
export const DEMO_LOSS_DISCOUNT = 0.75;

/**
 * The first order of the demo's last day is an influencer order at 75 % off, so the demo always has a
 * loss to show (README, GIF and screenshots open "the first order that lost money" on that day). Every
 * product costs more than 25 % of its price, so the order loses money before ads, whatever was bought.
 * Runs after the day's orders are drawn and draws no random numbers, so the rest of the demo is unchanged.
 */
function seedLossOrder(dayOrders: DemoData["orders"], orderLines: DemoData["orderLines"], P: DemoProfile) {
  const first = dayOrders.reduce<(typeof dayOrders)[number] | undefined>((a, b) => (!a || b.createdAt < a.createdAt ? b : a), undefined);
  if (!first) return;
  let discounts = 0;
  for (const l of orderLines) {
    if (l.orderId !== first.id) continue;
    l.discount = r2(l.unitPrice * l.quantity * DEMO_LOSS_DISCOUNT);
    discounts += l.discount;
  }
  const subtotal = first.grossSales - discounts;
  const taxes = P.taxesIncluded ? r2(((subtotal + first.shippingCharged) * P.taxRate) / (1 + P.taxRate)) : r2(subtotal * P.taxRate);
  first.discounts = r2(discounts);
  first.taxes = taxes;
  first.totalPrice = P.taxesIncluded ? r2(subtotal + first.shippingCharged) : r2(subtotal + first.shippingCharged + taxes);
}
