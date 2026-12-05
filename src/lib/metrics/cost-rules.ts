import { eachDay } from "./dates";
import type { AdChannel, CostSettings, DayKey, OrderFact } from "./types";

/*
 * Cost rules: the costs a store is actually charged, per order, with the rule that produced each one.
 *
 * Kinds (one cost line each per order):
 *   shipping    carrier cost: fixed + per kg + per item, matched on country, weight band and
 *               shipping method or carrier name
 *   packaging   per order (box, filler, label)
 *   pick        per item (3PL pick fee)
 *   gateway     payment fee: % of the order total (incl. tax and shipping) + fixed, matched on gateway
 *   channel     sales-channel commission: % of the order's net revenue (ex tax) + fixed, matched on channel
 *
 * Precedence, the same for every kind and fully deterministic:
 *   1. a per-order shipping cost imported from CSV (shipping only) wins over every rule
 *   2. among the rules in effect on the order day whose conditions all match:
 *        lowest priority number → more conditions set (more specific) → later effective-from → lowest id
 *   3. no rule matched: the simple settings (shipping rate per method, fulfilment per order,
 *      fee per gateway, default fee) exactly as before cost rules existed
 * When rules of a kind exist on that day but none matched, the order is flagged ("unmatched") so it
 * shows on Data health instead of silently costing zero.
 *
 * Money is worked out in integer cents: percent × base is rounded half away from zero once per line.
 */

export const RULE_KINDS = ["shipping", "packaging", "pick", "gateway", "channel"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

export interface CostRule {
  id: number;
  kind: RuleKind;
  /** Shown on receipts, e.g. "DHL zone 2". */
  name: string;
  /** Lower wins. Default 100. */
  priority: number;
  /** First and last day (inclusive) the rule applies; null = open. */
  effectiveFrom: DayKey | null;
  effectiveTo: DayKey | null;
  /** ISO 3166-1 alpha-2 ship-to countries (upper case). Empty: any country. */
  countries: string[];
  /** Shipping method titles or carrier names; case-insensitive "contains". Empty: any. */
  methods: string[];
  /** Sales channel names (e.g. "Online Store", "TikTok"); case-insensitive "contains". Empty: any. */
  channels: string[];
  /** Payment gateway handles (e.g. "shopify_payments", "paypal"); case-insensitive exact. Empty: any. */
  gateways: string[];
  /** Weight band in grams: min inclusive, max exclusive. Null: open. An order without a weight only matches rules without a band. */
  minGrams: number | null;
  maxGrams: number | null;
  /** Amounts. Cents are integers in the store currency. */
  fixedCents: number;
  perKgCents: number;
  perItemCents: number;
  /** Percent, e.g. 2.9 for 2.9 %. */
  percent: number;
}

export type CostLineKey = "shipping:carrier" | "shipping:packaging" | "shipping:pick" | "fees:gateway" | "fees:channel";

export interface CostLine {
  key: CostLineKey;
  kind: RuleKind;
  label: string;
  /** Cost in currency units (positive). Rule lines are whole cents. */
  amount: number;
  /** The rule that produced it, if any. */
  ruleId: number | null;
  /** override: per-order CSV; rule; settings: the simple settings; charged: shipping the customer paid; none: nothing applies. */
  source: "override" | "rule" | "settings" | "charged" | "none" | "shopify";
  /** One line for the receipt: "DHL zone 2, DE, 2.40 kg → 7.40 (rule #3)". */
  detail: string;
}

export interface OrderCosts {
  lines: CostLine[];
  /** Carrier + packaging + pick, currency units. */
  shipping: number;
  /** Payment gateway fee. */
  gatewayFee: number;
  /** Sales-channel commission. */
  channelFee: number;
  /** Kinds where rules existed on the order day but none matched. */
  unmatched: RuleKind[];
}

/** The order fields the rules look at. */
export type RuleOrder = Pick<OrderFact, "day" | "gateway" | "shippingMethod" | "shippingCharged" | "totalPrice" | "units"> &
  Partial<Pick<OrderFact, "grossSales" | "discounts" | "taxes" | "taxesIncluded" | "weightGrams" | "country" | "channel" | "carrier" | "shippingOverride" | "actualPaymentFee">>;

export const toCents = (amount: number) => Math.round((amount + Math.sign(amount) * Number.EPSILON) * 100);
export const fromCents = (cents: number) => cents / 100;
/** percent × cents, rounded half away from zero, as integer cents. */
export const pctOfCents = (cents: number, percent: number) => {
  const raw = (cents * percent) / 100;
  return Math.sign(raw) * Math.round(Math.abs(raw) + 1e-9);
};
const f2 = (cents: number) => (cents / 100).toFixed(2);

const has = (list: readonly string[]) => list.length > 0;
const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();

/** Number of conditions a rule sets; more is more specific. */
export function specificity(r: CostRule): number {
  return (
    Number(has(r.countries)) +
    Number(has(r.methods)) +
    Number(has(r.channels)) +
    Number(has(r.gateways)) +
    Number(r.minGrams !== null || r.maxGrams !== null)
  );
}

export function inEffect(r: Pick<CostRule, "effectiveFrom" | "effectiveTo">, day: DayKey): boolean {
  return (r.effectiveFrom === null || r.effectiveFrom <= day) && (r.effectiveTo === null || day <= r.effectiveTo);
}

/** Whether every condition of `r` holds for the order. */
export function ruleMatches(r: CostRule, o: RuleOrder): boolean {
  if (!inEffect(r, o.day)) return false;
  if (has(r.countries) && !(o.country && r.countries.includes(o.country.toUpperCase()))) return false;
  if (has(r.methods)) {
    const texts = [lc(o.shippingMethod), lc(o.carrier)].filter(Boolean);
    if (!r.methods.some((m) => texts.some((t) => t.includes(lc(m))))) return false;
  }
  if (has(r.channels) && !r.channels.some((c) => lc(o.channel).includes(lc(c)) && lc(o.channel) !== "")) return false;
  if (has(r.gateways) && !r.gateways.some((g) => lc(g) === lc(o.gateway))) return false;
  if (r.minGrams !== null || r.maxGrams !== null) {
    const w = o.weightGrams;
    if (w === null || w === undefined) return false;
    if (r.minGrams !== null && w < r.minGrams) return false;
    if (r.maxGrams !== null && w >= r.maxGrams) return false;
  }
  return true;
}

/** Deterministic order: priority ↑, specificity ↓, effective-from ↓ (open first-ever last), id ↑. */
export function compareRules(a: CostRule, b: CostRule): number {
  return (
    a.priority - b.priority ||
    specificity(b) - specificity(a) ||
    (b.effectiveFrom ?? "").localeCompare(a.effectiveFrom ?? "") ||
    a.id - b.id
  );
}

/** The rule of `kind` that applies to the order, or null. */
export function pickRule(rules: readonly CostRule[], kind: RuleKind, o: RuleOrder): CostRule | null {
  let best: CostRule | null = null;
  for (const r of rules) if (r.kind === kind && ruleMatches(r, o) && (!best || compareRules(r, best) < 0)) best = r;
  return best;
}

const KIND_LABEL: Record<RuleKind, string> = {
  shipping: "Shipping",
  packaging: "Packaging",
  pick: "Pick fee",
  gateway: "Payment fee",
  channel: "Channel fee",
};

/** Net revenue of an order ex tax (before refunds): the base of a channel commission. */
export function orderNetCents(o: RuleOrder): number {
  return toCents((o.grossSales ?? 0) - (o.discounts ?? 0) + o.shippingCharged - (o.taxesIncluded ? (o.taxes ?? 0) : 0));
}

const kgText = (grams: number) => `${(grams / 1000).toFixed(2)} kg`;

/** Cost of one rule for one order, in cents, and how it was worked out. */
export function ruleCost(r: CostRule, o: RuleOrder): { cents: number; how: string } {
  const parts: string[] = [];
  let cents = 0;
  switch (r.kind) {
    case "shipping": {
      cents += r.fixedCents;
      if (r.fixedCents) parts.push(f2(r.fixedCents));
      if (r.perKgCents) {
        const grams = o.weightGrams ?? 0;
        const c = Math.round((r.perKgCents * grams) / 1000);
        cents += c;
        parts.push(`${f2(r.perKgCents)}/kg × ${kgText(grams)}`);
      }
      if (r.perItemCents) {
        cents += r.perItemCents * o.units;
        parts.push(`${o.units} × ${f2(r.perItemCents)}`);
      }
      break;
    }
    case "packaging":
      cents = r.fixedCents + r.perItemCents * o.units;
      parts.push(r.perItemCents ? `${f2(r.fixedCents)} + ${o.units} × ${f2(r.perItemCents)}` : `${f2(r.fixedCents)} per order`);
      break;
    case "pick":
      cents = r.perItemCents * o.units + r.fixedCents;
      parts.push(`${o.units} item${o.units === 1 ? "" : "s"} × ${f2(r.perItemCents)}${r.fixedCents ? ` + ${f2(r.fixedCents)}` : ""}`);
      break;
    case "gateway": {
      const total = toCents(o.totalPrice);
      if (total <= 0) return { cents: 0, how: "nothing charged" };
      cents = pctOfCents(total, r.percent) + r.fixedCents;
      parts.push(`${r.percent}% × ${f2(total)}${r.fixedCents ? ` + ${f2(r.fixedCents)}` : ""}`);
      break;
    }
    case "channel": {
      const base = orderNetCents(o);
      cents = pctOfCents(base, r.percent) + r.fixedCents;
      parts.push(`${r.percent}% × ${f2(base)} net${r.fixedCents ? ` + ${f2(r.fixedCents)}` : ""}`);
      break;
    }
  }
  return { cents, how: parts.join(" + ") || "0.00" };
}

/** What the order looked like to the rule, for the receipt: "DE, 2.40 kg, DHL Express". */
function context(kind: RuleKind, o: RuleOrder): string {
  const bits: string[] = [];
  if (kind === "shipping") {
    if (o.country) bits.push(o.country);
    if (o.weightGrams !== null && o.weightGrams !== undefined) bits.push(kgText(o.weightGrams));
    if (o.carrier || o.shippingMethod) bits.push((o.carrier || o.shippingMethod)!);
  }
  if (kind === "gateway" && o.gateway) bits.push(o.gateway);
  if (kind === "channel" && o.channel) bits.push(o.channel);
  return bits.join(", ");
}

function ruleLine(key: CostLineKey, r: CostRule, o: RuleOrder): CostLine {
  const { cents, how } = ruleCost(r, o);
  const ctx = context(r.kind, o);
  return {
    key,
    kind: r.kind,
    label: KIND_LABEL[r.kind],
    amount: fromCents(cents),
    ruleId: r.id,
    source: "rule",
    detail: `${r.name}${ctx ? `, ${ctx}` : ""}: ${how} → ${f2(cents)} (rule #${r.id})`,
  };
}

/**
 * Every rule-based cost of one order, with the rule behind each. Without rules this gives exactly the
 * numbers of the simple settings (and the same floats as before cost rules existed).
 */
export function orderCosts(o: RuleOrder, s: CostSettings): OrderCosts {
  const rules = (s.rules ?? []).filter((r) => inEffect(r, o.day));
  const any = (kind: RuleKind) => rules.some((r) => r.kind === kind);
  const lines: CostLine[] = [];
  const unmatched: RuleKind[] = [];

  // Carrier cost.
  const shipRule = pickRule(rules, "shipping", o);
  if (o.shippingOverride !== null && o.shippingOverride !== undefined) {
    lines.push({
      key: "shipping:carrier",
      kind: "shipping",
      label: "Shipping",
      amount: o.shippingOverride,
      ruleId: null,
      source: "override",
      detail: `From your shipping cost import: ${o.shippingOverride.toFixed(2)} (overrides rules)`,
    });
  } else if (shipRule) {
    lines.push(ruleLine("shipping:carrier", shipRule, o));
  } else {
    if (any("shipping")) unmatched.push("shipping");
    const rate = o.shippingMethod && Object.hasOwn(s.shippingRates, o.shippingMethod) ? s.shippingRates[o.shippingMethod] : undefined;
    const charged = rate === undefined && s.shippingCostFromCharged;
    const amount = rate ?? (charged ? o.shippingCharged : 0);
    lines.push({
      key: "shipping:carrier",
      kind: "shipping",
      label: "Shipping",
      amount,
      ruleId: null,
      source: rate !== undefined ? "settings" : charged ? "charged" : "none",
      detail:
        (rate !== undefined ? `${o.shippingMethod} rate ${rate.toFixed(2)} (settings)` : charged ? `shipping charged ${o.shippingCharged.toFixed(2)} (settings)` : "no carrier cost") +
        (any("shipping") ? "; no shipping rule matched" : ""),
    });
  }

  // Packaging and pick fee; without either rule, the simple fulfilment cost per order.
  const packRule = pickRule(rules, "packaging", o);
  const pickFeeRule = pickRule(rules, "pick", o);
  if (packRule) lines.push(ruleLine("shipping:packaging", packRule, o));
  if (pickFeeRule) lines.push(ruleLine("shipping:pick", pickFeeRule, o));
  if (!packRule && !pickFeeRule) {
    if (any("packaging")) unmatched.push("packaging");
    if (any("pick")) unmatched.push("pick");
    if (s.fulfilmentCostPerOrder || !(any("packaging") || any("pick"))) {
      lines.push({
        key: "shipping:packaging",
        kind: "packaging",
        label: "Fulfilment",
        amount: s.fulfilmentCostPerOrder,
        ruleId: null,
        source: "settings",
        detail: `fulfilment per order ${s.fulfilmentCostPerOrder.toFixed(2)} (settings)`,
      });
    }
  }

  // Payment fee: what Shopify Payments actually charged, else the matching rule, else settings.
  const gwRule = pickRule(rules, "gateway", o);
  if (o.actualPaymentFee !== undefined && o.actualPaymentFee !== null) {
    lines.push({
      key: "fees:gateway",
      kind: "gateway",
      label: "Payment fee",
      amount: o.actualPaymentFee,
      ruleId: null,
      source: "shopify",
      detail: `${o.gateway ?? "Shopify Payments"}: ${o.actualPaymentFee.toFixed(2)} charged (from Shopify)`,
    });
  } else if (gwRule) {
    lines.push(ruleLine("fees:gateway", gwRule, o));
  } else {
    if (any("gateway") && o.totalPrice > 0) unmatched.push("gateway");
    const override = o.gateway && Object.hasOwn(s.gatewayFees, o.gateway) ? s.gatewayFees[o.gateway] : undefined;
    const fee = override ?? { percent: s.paymentFeePercent, fixed: s.paymentFeeFixed };
    const amount = o.totalPrice <= 0 ? 0 : (o.totalPrice * fee.percent) / 100 + fee.fixed;
    lines.push({
      key: "fees:gateway",
      kind: "gateway",
      label: "Payment fee",
      amount,
      ruleId: null,
      source: "settings",
      detail: `${o.gateway ?? "default"}: ${fee.percent}% × ${o.totalPrice.toFixed(2)} + ${fee.fixed.toFixed(2)}${override ? " (settings)" : " (default rule)"}`,
    });
  }

  // Channel commission: only when a rule matches.
  const chRule = pickRule(rules, "channel", o);
  if (chRule) lines.push(ruleLine("fees:channel", chRule, o));

  let shipping = 0,
    gatewayFee = 0,
    channelFee = 0;
  for (const l of lines) {
    if (l.key.startsWith("shipping:")) shipping += l.amount;
    else if (l.key === "fees:gateway") gatewayFee += l.amount;
    else channelFee += l.amount;
  }
  return { lines, shipping, gatewayFee, channelFee, unmatched };
}

/* ------------------------------------------------------------------ expenses */

export const EXPENSE_KINDS = ["fixed", "ad_spend_pct", "revenue_pct"] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];
export const RECURRENCES = ["once", "weekly", "monthly", "yearly"] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export interface Expense {
  id: number;
  name: string;
  /** fixed: an amount; ad_spend_pct: % of the day's ad spend (agency fee); revenue_pct: % of the day's net revenue. */
  kind: ExpenseKind;
  /** Currency units, for fixed expenses. */
  amount: number;
  /** For percentage expenses. */
  percent: number;
  /** For fixed expenses: once on the start day, or spread evenly over each week, month or year. */
  recurrence: Recurrence;
  startDate: DayKey;
  /** Last day (inclusive); null: open. */
  endDate: DayKey | null;
  /** For ad_spend_pct: only this channel's spend; null: every channel. */
  channel: AdChannel | null;
}

export interface DayBase {
  /** Ad spend per channel that day. */
  adSpend: Partial<Record<AdChannel, number>>;
  netRevenue: number;
}

function daysInMonth(day: DayKey): number {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
function daysInYear(day: DayKey): number {
  const y = Number(day.slice(0, 4));
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365;
}

/** One expense's cost on one day (currency units). Monthly and yearly amounts are spread over the real days of that month or year. */
export function expenseOnDay(e: Expense, day: DayKey, base: DayBase | undefined): number {
  if (day < e.startDate || (e.endDate !== null && day > e.endDate)) return 0;
  switch (e.kind) {
    case "ad_spend_pct": {
      const spend = base
        ? e.channel
          ? (base.adSpend[e.channel] ?? 0)
          : Object.values(base.adSpend).reduce((n, v) => n + (v ?? 0), 0)
        : 0;
      return (spend * e.percent) / 100;
    }
    case "revenue_pct":
      return ((base?.netRevenue ?? 0) * e.percent) / 100;
    case "fixed":
      switch (e.recurrence) {
        case "once":
          return day === e.startDate ? e.amount : 0;
        case "weekly":
          return e.amount / 7;
        case "monthly":
          return e.amount / daysInMonth(day);
        case "yearly":
          return e.amount / daysInYear(day);
      }
  }
  return 0;
}

export interface ExpenseTotal {
  id: number;
  name: string;
  kind: ExpenseKind;
  amount: number;
}

/** Every expense over [from, to], per expense, given each day's ad spend and net revenue. */
export function expensesForRange(expenses: readonly Expense[], from: DayKey, to: DayKey, bases: ReadonlyMap<DayKey, DayBase>): { total: number; items: ExpenseTotal[] } {
  const items: ExpenseTotal[] = [];
  let total = 0;
  if (!expenses.length || from > to) return { total, items };
  const days = eachDay(from, to);
  for (const e of expenses) {
    let amount = 0;
    // Skip quickly when the expense does not touch the range.
    if (e.startDate > to || (e.endDate !== null && e.endDate < from)) continue;
    for (const d of days) amount += expenseOnDay(e, d, bases.get(d));
    if (amount !== 0) {
      items.push({ id: e.id, name: e.name, kind: e.kind, amount });
      total += amount;
    }
  }
  return { total, items };
}


/* ------------------------------------------------------------------ presets */

/**
 * Shopify Payments online rates for standard domestic cards, from shopify.com/{us,uk,ca,au}/pricing,
 * checked 4 Dec 2026. Premium, international and in-person cards cost more: the exact rates of a store
 * are in Shopify admin › Settings › Payments › Shopify Payments › Manage › View payment rates.
 */
export const SHOPIFY_PAYMENTS_RATES: { country: string; currency: string; plans: Record<"Basic" | "Grow" | "Advanced", { percent: number; fixed: number }> }[] = [
  { country: "US", currency: "USD", plans: { Basic: { percent: 2.9, fixed: 0.3 }, Grow: { percent: 2.7, fixed: 0.3 }, Advanced: { percent: 2.5, fixed: 0.3 } } },
  { country: "GB", currency: "GBP", plans: { Basic: { percent: 2, fixed: 0.25 }, Grow: { percent: 1.7, fixed: 0.25 }, Advanced: { percent: 1.5, fixed: 0.25 } } },
  { country: "CA", currency: "CAD", plans: { Basic: { percent: 2.8, fixed: 0.3 }, Grow: { percent: 2.6, fixed: 0.3 }, Advanced: { percent: 2.4, fixed: 0.3 } } },
  { country: "AU", currency: "AUD", plans: { Basic: { percent: 1.7, fixed: 0.3 }, Grow: { percent: 1.55, fixed: 0.3 }, Advanced: { percent: 1.35, fixed: 0.3 } } },
];

/** Country groups offered when typing a rule's countries. */
export const COUNTRY_GROUPS: Record<string, string[]> = {
  EU: ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"],
  DACH: ["DE", "AT", "CH"],
  NORDICS: ["DK", "FI", "IS", "NO", "SE"],
  "North America": ["US", "CA"],
};

/** "DE, AT ch" or "EU, CH" → ["AT", …, "CH"]: upper case, groups expanded, duplicates and junk dropped. */
export function parseCountries(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/[\s,;|/]+/)) {
    const t = raw.trim();
    if (!t) continue;
    const group = Object.keys(COUNTRY_GROUPS).find((g) => g.toLowerCase() === t.toLowerCase());
    if (group) for (const c of COUNTRY_GROUPS[group]!) out.add(c);
    else if (/^[a-z]{2}$/i.test(t)) out.add(t.toUpperCase());
    else throw new Error(`"${t}" is not a two-letter country code or a group (${Object.keys(COUNTRY_GROUPS).join(", ")}).`);
  }
  return [...out].sort();
}

/** Comma or pipe separated names, trimmed, empty ones dropped. */
export function parseList(text: string): string[] {
  return [...new Set(text.split(/[,|]/).map((s) => s.trim()).filter(Boolean))];
}

/* ------------------------------------------------------------------ CSV import */

/**
 * The key that makes a rate-table import idempotent: importing the same row again updates the same
 * rule instead of adding a second one (the Triple Whale bug: a re-uploaded shipping CSV doubled costs).
 */
export function rateImportKey(r: Pick<CostRule, "kind" | "name" | "countries" | "methods" | "channels" | "gateways" | "minGrams" | "maxGrams" | "effectiveFrom">): string {
  return [
    r.kind,
    r.name.trim().toLowerCase(),
    [...r.countries].sort().join("+"),
    [...r.methods].map((m) => m.toLowerCase()).sort().join("+"),
    [...r.channels].map((m) => m.toLowerCase()).sort().join("+"),
    [...r.gateways].map((m) => m.toLowerCase()).sort().join("+"),
    r.minGrams ?? "",
    r.maxGrams ?? "",
    r.effectiveFrom ?? "",
  ].join("|");
}

export type RuleDraft = Omit<CostRule, "id">;

const num = (v: string | undefined, what: string, line: number): number => {
  const t = (v ?? "").trim().replace(/\s/g, "");
  if (t === "") return 0;
  // Decimal comma ("7,40") as well as point.
  const n = Number(/^\d+,\d{1,3}$/.test(t) ? t.replace(",", ".") : t.replace(/[^\d.-]/g, ""));
  if (!Number.isFinite(n) || n < 0) throw new Error(`Line ${line}: ${what} "${v}" is not a number.`);
  return n;
};
const optNum = (v: string | undefined, what: string, line: number): number | null => ((v ?? "").trim() === "" ? null : num(v, what, line));
const dayOrNull = (v: string | undefined, line: number): DayKey | null => {
  const t = (v ?? "").trim();
  if (!t) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new Error(`Line ${line}: date "${t}" must be YYYY-MM-DD.`);
  return t;
};

/** Columns of the shipping rate table CSV (also its export). */
export const RATE_CSV_HEADER = ["name", "countries", "methods", "min_kg", "max_kg", "fixed", "per_kg", "per_item", "priority", "effective_from", "effective_to"] as const;

/**
 * Rows of a shipping rate table: name, countries, methods (carrier or shipping method names),
 * min_kg, max_kg, fixed, per_kg, per_item, priority, effective_from, effective_to. Duplicate rows
 * inside one file collapse to the last one (same key), so a file can never add the same rate twice.
 */
export function readRateRecords(records: readonly Record<string, string>[]): { rows: (RuleDraft & { importKey: string })[]; errors: string[] } {
  const byKey = new Map<string, RuleDraft & { importKey: string }>();
  const errors: string[] = [];
  records.forEach((rec, i) => {
    const line = i + 2;
    try {
      const name = (rec.name ?? rec.carrier ?? rec.zone ?? "").trim();
      if (!name) throw new Error(`Line ${line}: name is empty.`);
      const minKg = optNum(rec.min_kg, "min_kg", line);
      const maxKg = optNum(rec.max_kg, "max_kg", line);
      if (minKg !== null && maxKg !== null && maxKg <= minKg) throw new Error(`Line ${line}: max_kg must be above min_kg.`);
      const draft: RuleDraft = {
        kind: "shipping",
        name: name.slice(0, 120),
        priority: rec.priority?.trim() ? Math.round(num(rec.priority, "priority", line)) : 100,
        effectiveFrom: dayOrNull(rec.effective_from, line),
        effectiveTo: dayOrNull(rec.effective_to, line),
        countries: parseCountries(rec.countries ?? rec.country ?? ""),
        methods: parseList(rec.methods ?? rec.method ?? rec.carrier_names ?? ""),
        channels: [],
        gateways: [],
        minGrams: minKg === null ? null : Math.round(minKg * 1000),
        maxGrams: maxKg === null ? null : Math.round(maxKg * 1000),
        fixedCents: toCents(num(rec.fixed ?? rec.base, "fixed", line)),
        perKgCents: toCents(num(rec.per_kg, "per_kg", line)),
        perItemCents: toCents(num(rec.per_item, "per_item", line)),
        percent: 0,
      };
      if (draft.effectiveFrom && draft.effectiveTo && draft.effectiveTo < draft.effectiveFrom) throw new Error(`Line ${line}: effective_to is before effective_from.`);
      const importKey = rateImportKey(draft);
      byKey.set(importKey, { ...draft, importKey });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  });
  return { rows: [...byKey.values()], errors };
}

export function rateCsvRow(r: CostRule): (string | number)[] {
  return [
    r.name,
    r.countries.join(" "),
    r.methods.join("|"),
    r.minGrams === null ? "" : r.minGrams / 1000,
    r.maxGrams === null ? "" : r.maxGrams / 1000,
    (r.fixedCents / 100).toFixed(2),
    (r.perKgCents / 100).toFixed(2),
    (r.perItemCents / 100).toFixed(2),
    r.priority,
    r.effectiveFrom ?? "",
    r.effectiveTo ?? "",
  ];
}

/**
 * Per-order shipping costs (e.g. a 3PL or label invoice): order (name like #1001 or the Shopify id)
 * and shipping_cost. Later rows for the same order win, so a file cannot count an order twice;
 * importing replaces, never adds.
 */
export function readShippingCostRecords(records: readonly Record<string, string>[]): { rows: { order: string; amount: number }[]; errors: string[] } {
  const byOrder = new Map<string, number>();
  const errors: string[] = [];
  records.forEach((rec, i) => {
    const line = i + 2;
    try {
      const order = (rec.order ?? rec.order_id ?? rec.order_name ?? rec.order_number ?? rec.name ?? "").trim();
      if (!order) throw new Error(`Line ${line}: order is empty.`);
      const raw = rec.shipping_cost ?? rec.cost ?? rec.amount ?? "";
      if (!raw.trim()) throw new Error(`Line ${line}: shipping_cost is empty.`);
      byOrder.set(normaliseOrderRef(order), num(raw.replace(/^[^\d-]+/, ""), "shipping_cost", line));
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  });
  return { rows: [...byOrder].map(([order, amount]) => ({ order, amount: Math.round(amount * 100) / 100 })), errors };
}

/** "#1001", "1001" and "gid://shopify/Order/6101001" as one canonical reference. */
export function normaliseOrderRef(ref: string): string {
  const t = ref.trim();
  if (t.startsWith("gid://")) return t;
  if (/^#/.test(t)) return t;
  return /^\d{1,9}$/.test(t) ? `#${t}` : t;
}

/** Sums order costs over a set of orders, as a check in tests and the preview. */
export function totalOrderCosts(orders: readonly RuleOrder[], s: CostSettings) {
  let shipping = 0,
    fees = 0,
    unmatched = 0;
  for (const o of orders) {
    const c = orderCosts(o, s);
    shipping += c.shipping;
    fees += c.gatewayFee + c.channelFee;
    if (c.unmatched.length) unmatched++;
  }
  return { shipping, fees, unmatched };
}
