/**
 * Side-by-side check: OpenMargin's daily numbers next to the daily numbers of the tool you use
 * today (Triple Whale, Lifetimely, TrueProfit, BeProfit, Shopify's own sales report or your own
 * spreadsheet), day by day and line by line, with the likely reason for every difference.
 *
 * Pure and client-safe: the page reads the file in the browser to show the column matching, the
 * server runs the same code against the store's numbers.
 */
import { detectDateOrder, normHeader, parseAmount, parseDay, readTable, type DateOrder, type Table } from "@/lib/switch/parse";

export const METRICS = [
  { id: "orders", label: "Orders", money: false },
  { id: "grossSales", label: "Gross sales", money: true },
  { id: "discounts", label: "Discounts", money: true },
  { id: "refunds", label: "Refunds / returns", money: true },
  { id: "netSales", label: "Net sales (before shipping)", money: true },
  { id: "shippingRevenue", label: "Shipping charged", money: true },
  { id: "taxes", label: "Taxes", money: true },
  { id: "netRevenue", label: "Net revenue", money: true },
  { id: "totalSales", label: "Total sales (with tax)", money: true },
  { id: "cogs", label: "Cost of goods", money: true },
  { id: "shippingCost", label: "Shipping & fulfilment cost", money: true },
  { id: "paymentFees", label: "Payment fees", money: true },
  { id: "adSpend", label: "Ad spend", money: true },
  { id: "netProfit", label: "Net profit", money: true },
] as const;

export type MetricId = (typeof METRICS)[number]["id"];
export type OurDay = { date: string } & Record<MetricId, number>;
export type ColumnMap = Partial<Record<MetricId | "date", string>>;

/** Header names (normalised) that mean each line, from the exports and reports these tools document. */
const ALIASES: Record<MetricId | "date", string[]> = {
  date: ["date", "day", "event date", "order date", "period", "time period", "by day", "dates", "report date"],
  orders: ["orders", "order count", "total orders", "number of orders", "orders count", "num orders"],
  grossSales: ["gross sales", "gross revenue", "gross sales amount"],
  discounts: ["discounts", "discount", "total discounts", "discount amount"],
  refunds: ["refunds", "returns", "refunded", "refund amount", "total refunds", "refunds amount"],
  netSales: ["net sales"],
  shippingRevenue: ["shipping charges", "shipping charged", "shipping revenue", "shipping income", "shipping collected"],
  taxes: ["taxes", "tax", "tax collected", "total tax", "sales tax", "vat"],
  netRevenue: ["net revenue", "revenue", "order revenue", "total revenue", "net revenue after refunds"],
  totalSales: ["total sales", "total sales amount"],
  cogs: ["cogs", "cost of goods", "cost of goods sold", "product costs", "product cost", "costs of goods", "total cogs"],
  shippingCost: ["shipping costs", "shipping cost", "fulfillment costs", "fulfilment costs", "fulfillment cost", "shipping and fulfillment", "shipping fulfilment", "handling fees", "handling costs"],
  paymentFees: ["payment fees", "transaction fees", "payment gateway costs", "payment gateway fees", "processing fees", "gateway fees", "payment processing", "payment processing fees"],
  adSpend: ["ad spend", "ads spend", "blended ad spend", "total ad spend", "marketing spend", "marketing", "advertising", "advertising spend", "ad costs", "spend", "amount spent"],
  netProfit: ["net profit", "profit", "net profit loss", "net income", "profit loss"],
};

export interface Source {
  id: string;
  label: string;
  /** How to get the file out of that tool. */
  howTo: string;
}

/** Where people come from; the columns are matched by name, so any daily CSV works. */
export const SOURCES: Source[] = [
  { id: "shopify", label: "Shopify sales report", howTo: "Shopify admin › Analytics › Reports › Total sales over time (or Sales over time), group by day, Export as CSV." },
  { id: "triplewhale", label: "Triple Whale", howTo: "Any table with one row per day, exported as CSV or sent to Google Sheets and downloaded as CSV." },
  { id: "lifetimely", label: "Lifetimely", howTo: "The profit and loss report in a daily view, exported as CSV." },
  { id: "trueprofit", label: "TrueProfit", howTo: "The P&L report or dashboard by day, exported as CSV." },
  { id: "beprofit", label: "BeProfit", howTo: "The P&L report by day, exported as CSV." },
  { id: "spreadsheet", label: "Your own spreadsheet", howTo: "One row per day: a date column and any of revenue, COGS, shipping, fees, ad spend, net profit. Save as CSV." },
];

export interface ParsedFile {
  table: Table;
  map: ColumnMap;
  dateOrder: DateOrder;
  /** Their numbers per day, only the lines that were matched. */
  days: Map<string, Partial<Record<MetricId, number>>>;
  skipped: { line: number; reason: string }[];
}

const KNOWN = new Set(Object.values(ALIASES).flat());

/** Which column holds which line, by header name. A plain "Shipping" is shipping charged in Shopify's report, a cost elsewhere. */
export function autoMapColumns(headers: readonly string[]): ColumnMap {
  const norm = headers.map(normHeader);
  const shopifyReport = norm.includes("total sales") || norm.includes("net sales");
  const map: ColumnMap = {};
  const taken = new Set<string>();
  const order = ["date", ...METRICS.map((m) => m.id)] as (MetricId | "date")[];
  for (const key of order) {
    for (const alias of ALIASES[key]) {
      const i = norm.indexOf(alias);
      if (i >= 0 && !taken.has(headers[i]!)) {
        map[key] = headers[i]!;
        taken.add(headers[i]!);
        break;
      }
    }
  }
  const plainShipping = norm.indexOf("shipping");
  if (plainShipping >= 0 && !taken.has(headers[plainShipping]!)) {
    const key: MetricId = shopifyReport ? "shippingRevenue" : "shippingCost";
    if (!map[key]) map[key] = headers[plainShipping]!;
  }
  return map;
}

/** Discounts and refunds are compared as positive amounts: Shopify exports them as negatives. */
const ABSOLUTE = new Set<MetricId>(["discounts", "refunds"]);

export function parseTheirFile(text: string, mapOverride?: ColumnMap, dateOrderOverride?: DateOrder): ParsedFile {
  const table = readTable(text, KNOWN);
  const map = { ...autoMapColumns(table.headers), ...(mapOverride ?? {}) };
  for (const k of Object.keys(map) as (keyof ColumnMap)[]) if (!map[k]) delete map[k];
  const col = (name: string | undefined) => (name ? table.headers.indexOf(name) : -1);
  const dateCol = col(map.date);
  const detected = detectDateOrder(table.rows.map((r) => r.cells[dateCol] ?? ""));
  const dateOrder: DateOrder = dateOrderOverride ?? (detected === "ambiguous" ? "mdy" : detected);
  const days = new Map<string, Partial<Record<MetricId, number>>>();
  const skipped: ParsedFile["skipped"] = [];
  if (dateCol < 0) return { table, map, dateOrder, days, skipped };
  const metricCols = METRICS.map((m) => [m.id, col(map[m.id])] as const).filter(([, i]) => i >= 0);
  for (const row of table.rows) {
    const rawDay = row.cells[dateCol] ?? "";
    // Totals rows at the bottom of an export ("Total", "Summary") are not days.
    if (/^(total|totals|summary|sum|grand total)$/i.test(rawDay.trim())) continue;
    const day = parseDay(rawDay, dateOrder);
    if (!day) {
      skipped.push({ line: row.line, reason: `"${rawDay.slice(0, 40)}" is not a date` });
      continue;
    }
    const into = days.get(day) ?? days.set(day, {}).get(day)!;
    for (const [id, i] of metricCols) {
      const v = parseAmount(row.cells[i]);
      if (v === null) continue;
      if (Number.isNaN(v)) {
        skipped.push({ line: row.line, reason: `${map[id]}: "${String(row.cells[i]).slice(0, 30)}" is not a number` });
        continue;
      }
      // Several rows for one day (split by channel or store) are added up.
      into[id] = (into[id] ?? 0) + (ABSOLUTE.has(id) ? Math.abs(v) : v);
    }
  }
  return { table, map, dateOrder, days, skipped };
}

export interface Tolerance {
  /** Differences up to this share of their figure count as a match (0.01 = 1%). */
  pct: number;
  /** Differences up to this amount always count as a match (rounding, a few cents of fees). */
  abs: number;
}

export const DEFAULT_TOLERANCE: Tolerance = { pct: 0.01, abs: 1 };

export interface Cell {
  ours: number;
  theirs: number;
  diff: number;
  ok: boolean;
}

export interface MetricSummary {
  id: MetricId;
  label: string;
  days: number;
  matched: number;
  ours: number;
  theirs: number;
  diff: number;
  /** Within tolerance over the whole period, even if single days are not. */
  totalOk: boolean;
  hints: string[];
}

export interface Comparison {
  from: string;
  to: string;
  metrics: MetricSummary[];
  rows: { date: string; cells: Partial<Record<MetricId, Cell>> }[];
  /** Days in their file that are outside what OpenMargin has synced. */
  daysOutside: number;
  /** Share of compared day-lines that match, 0..1. */
  score: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function within(ours: number, theirs: number, t: Tolerance, exact: boolean): boolean {
  const d = Math.abs(theirs - ours);
  if (exact) return d < 0.5;
  return d <= Math.max(t.abs, Math.abs(theirs) * t.pct);
}

export interface Context {
  timezone: string;
  /** Variants sold in the period without a cost (they use the default COGS %). */
  variantsWithoutCost?: number;
  /** Orders no shipping rule matched. */
  unmatchedShippingOrders?: number;
  /** Channels with spend in OpenMargin. */
  channels?: string[];
}

/**
 * Compares their days with ours. Only days in both are compared; only lines their file has.
 */
export function compareDays(ours: readonly OurDay[], theirs: ParsedFile["days"], ctx: Context, t: Tolerance = DEFAULT_TOLERANCE): Comparison {
  const byDay = new Map(ours.map((d) => [d.date, d]));
  const dates = [...theirs.keys()].filter((d) => byDay.has(d)).sort();
  const daysOutside = [...theirs.keys()].filter((d) => !byDay.has(d)).length;
  const present = METRICS.filter((m) => dates.some((d) => theirs.get(d)![m.id] !== undefined));
  const rows = dates.map((date) => {
    const o = byDay.get(date)!;
    const th = theirs.get(date)!;
    const cells: Partial<Record<MetricId, Cell>> = {};
    for (const m of present) {
      const v = th[m.id];
      if (v === undefined) continue;
      cells[m.id] = { ours: r2(o[m.id]), theirs: r2(v), diff: r2(v - o[m.id]), ok: within(o[m.id], v, t, m.id === "orders") };
    }
    return { date, cells };
  });

  const metrics: MetricSummary[] = present.map((m) => {
    const cells = rows.map((r) => r.cells[m.id]).filter((c): c is Cell => !!c);
    const ourTotal = cells.reduce((s, c) => s + c.ours, 0);
    const theirTotal = cells.reduce((s, c) => s + c.theirs, 0);
    const matched = cells.filter((c) => c.ok).length;
    const summary: MetricSummary = {
      id: m.id,
      label: m.label,
      days: cells.length,
      matched,
      ours: r2(ourTotal),
      theirs: r2(theirTotal),
      diff: r2(theirTotal - ourTotal),
      totalOk: within(ourTotal, theirTotal, t, false),
      hints: [],
    };
    if (matched < cells.length) summary.hints = explain(m.id, rows, byDay, theirs, ctx, t, summary);
    return summary;
  });

  const all = metrics.reduce((s, m) => s + m.days, 0);
  const ok = metrics.reduce((s, m) => s + m.matched, 0);
  return { from: dates[0] ?? "", to: dates[dates.length - 1] ?? "", metrics, rows, daysOutside, score: all ? ok / all : 0 };
}

const shift = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Share of days where `theirs − ours` is close to `part` (a line OpenMargin has that they may add or leave out). */
function explainedBy(id: MetricId, rows: Comparison["rows"], byDay: Map<string, OurDay>, part: MetricId, sign: 1 | -1, t: Tolerance): number {
  const bad = rows.filter((r) => r.cells[id] && !r.cells[id]!.ok);
  if (!bad.length) return 0;
  const hits = bad.filter((r) => {
    const p = byDay.get(r.date)![part];
    return Math.abs(p) > 0.005 && within(sign * p, r.cells[id]!.diff, t, false);
  }).length;
  return hits / bad.length;
}

function explain(
  id: MetricId,
  rows: Comparison["rows"],
  byDay: Map<string, OurDay>,
  theirs: ParsedFile["days"],
  ctx: Context,
  t: Tolerance,
  s: MetricSummary,
): string[] {
  const hints: string[] = [];
  const exact = id === "orders";

  // A day boundary in another time zone moves orders, refunds and spend to the next or previous day.
  const matchAt = (n: number) =>
    rows.filter((r) => {
      const th = theirs.get(r.date)?.[id];
      const o = byDay.get(shift(r.date, n));
      return th !== undefined && o !== undefined && within(o[id], th, t, exact);
    }).length;
  const same = s.matched;
  const best = Math.max(matchAt(1), matchAt(-1));
  if (best >= Math.max(3, same + Math.ceil(s.days * 0.25))) {
    hints.push(`Their days look shifted by one against ours. Check that both tools use the same time zone: OpenMargin uses the store's (${ctx.timezone}).`);
  }
  if (s.totalOk && s.matched < s.days) {
    hints.push(
      id === "refunds" || id === "netRevenue" || id === "netSales" || id === "netProfit"
        ? "The totals for the whole period agree; only the day differs. Usually a refund counted on the order's date in one tool and on the day it was issued in the other (OpenMargin uses the day it was issued, like Shopify's reports)."
        : "The totals for the whole period agree; only the day differs (an order, refund or spend counted on a neighbouring day).",
    );
  }

  const revenueLike = id === "netRevenue" || id === "netSales" || id === "grossSales" || id === "totalSales";
  if (revenueLike) {
    if (explainedBy(id, rows, byDay, "taxes", 1, t) >= 0.6) hints.push("Their figure includes tax and OpenMargin's does not. Compare with Total sales, or turn tax off in their report.");
    if (explainedBy(id, rows, byDay, "taxes", -1, t) >= 0.6) hints.push("OpenMargin's figure includes tax here and theirs does not. Check that prices-include-tax is set the same way in Costs & settings.");
    if (explainedBy(id, rows, byDay, "shippingRevenue", 1, t) >= 0.6) hints.push("Their figure includes the shipping customers paid; OpenMargin's net sales do not. Compare with Net revenue instead.");
    if (explainedBy(id, rows, byDay, "shippingRevenue", -1, t) >= 0.6) hints.push("OpenMargin's figure includes the shipping customers paid; theirs does not. Compare their number with Net sales.");
    if (explainedBy(id, rows, byDay, "refunds", 1, t) >= 0.6) hints.push("Their figure does not subtract refunds (or subtracts them on another day). OpenMargin subtracts each refund on the day it is issued.");
    if (explainedBy(id, rows, byDay, "discounts", 1, t) >= 0.6) hints.push("Their figure is before discounts; OpenMargin's is after.");
  }

  if (id === "adSpend") {
    const pairs = rows.map((r) => r.cells.adSpend).filter((c): c is Cell => !!c && c.ours > 1 && c.theirs > 1);
    if (pairs.length >= 3) {
      const ratios = pairs.map((c) => c.theirs / c.ours);
      const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length;
      const sd = Math.sqrt(ratios.reduce((a, b) => a + (b - mean) ** 2, 0) / ratios.length);
      if (Math.abs(mean - 2) < 0.05 && sd < 0.05) hints.push("Their spend is about twice OpenMargin's every day: one of the two counts the same ad account twice.");
      else if (Math.abs(mean - 1) > 0.03 && sd / mean < 0.03)
        hints.push(`Their spend is a steady ${mean.toFixed(3)}× OpenMargin's: a currency difference. OpenMargin converts ad spend at each day's ECB rate; check which currency their report is in.`);
    }
    const extra = rows.filter((r) => r.cells.adSpend && r.cells.adSpend.diff > t.abs).length;
    if (extra >= Math.ceil(s.days * 0.6) && s.diff > 0)
      hints.push(
        `They have more spend on most days. A channel OpenMargin does not have yet? OpenMargin has ${ctx.channels?.length ? ctx.channels.join(", ") : "no ad spend"}; add Google by script and others by report file under Other ad spend.`,
      );
  }

  if (id === "cogs") {
    if (ctx.variantsWithoutCost) hints.push(`${ctx.variantsWithoutCost} variant${ctx.variantsWithoutCost === 1 ? "" : "s"} sold in this period have no cost in OpenMargin and use the default COGS %. Add them in the COGS ledger or import your cost file.`);
    hints.push("Each order uses the cost valid on its order day in the COGS ledger; a tool that applies today's cost to old orders gives different history.");
  }
  if (id === "shippingCost") {
    if (ctx.unmatchedShippingOrders) hints.push(`${ctx.unmatchedShippingOrders} order${ctx.unmatchedShippingOrders === 1 ? "" : "s"} matched no shipping rule (listed on Data health).`);
    hints.push("OpenMargin works shipping out from your cost rules (country, weight, carrier). If their figure comes from carrier invoices, import the per-order shipping file under Cost rules to use the billed amounts.");
  }
  if (id === "paymentFees") hints.push("Payment fees come from your rate per gateway in Cost rules. Compare one day with your Shopify Payments payout to set the exact rate.");
  if (id === "netProfit") hints.push("Net profit follows from the lines above: fix the first line that differs and this one usually follows. Fixed costs are spread over the days in OpenMargin; tools that book them on one day differ day by day but not in total.");
  if (id === "orders") hints.push("OpenMargin leaves out cancelled and test orders. A tool that counts them, or counts draft or POS orders differently, has a different count.");
  return hints;
}
