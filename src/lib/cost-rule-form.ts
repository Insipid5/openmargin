import { z } from "zod";
import { EXPENSE_KINDS, parseCountries, parseList, RECURRENCES, RULE_KINDS, toCents, type Expense, type RuleDraft } from "@/lib/metrics/cost-rules";

/*
 * Reads the cost rule and expense forms. Pure (no database), so the same parsing serves the
 * save action, the "test this rule" preview and the unit tests.
 */

const day = z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim() : null), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dates are YYYY-MM-DD").nullable());
const money = z.preprocess((v) => (v === "" || v === null || v === undefined ? 0 : String(v).trim().replace(",", ".")), z.coerce.number().min(0, "Amounts are 0 or more").max(1e7));
const optKg = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : String(v).trim().replace(",", ".")), z.coerce.number().min(0).max(100_000).nullable());
const text = (max: number) => z.preprocess((v) => (typeof v === "string" ? v : ""), z.string().max(max));

const ruleSchema = z
  .object({
    kind: z.enum(RULE_KINDS, { message: "Pick what the rule costs" }),
    name: z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().min(1, "Give the rule a name").max(120)),
    priority: z.preprocess((v) => (v === "" || v === undefined ? 100 : v), z.coerce.number().int().min(0).max(10_000)),
    effectiveFrom: day,
    effectiveTo: day,
    countries: text(2000),
    methods: text(1000),
    channels: text(1000),
    gateways: text(1000),
    minKg: optKg,
    maxKg: optKg,
    fixed: money,
    perKg: money,
    perItem: money,
    percent: z.preprocess((v) => (v === "" || v === undefined ? 0 : String(v).trim().replace(",", ".")), z.coerce.number().min(0).max(100, "A percentage is 0 to 100")),
  })
  .refine((r) => !(r.effectiveFrom && r.effectiveTo && r.effectiveTo < r.effectiveFrom), { message: "The last day is before the first day" })
  .refine((r) => !(r.minKg !== null && r.maxKg !== null && r.maxKg <= r.minKg), { message: "The weight band's upper limit must be above its lower limit" });

/** A rule from the form fields (kind, name, priority, effectiveFrom, effectiveTo, countries, methods, channels, gateways, minKg, maxKg, fixed, perKg, perItem, percent). */
export function readRuleForm(fields: Record<string, unknown>): RuleDraft {
  const r = ruleSchema.parse(fields);
  const draft: RuleDraft = {
    kind: r.kind,
    name: r.name,
    priority: r.priority,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo,
    countries: parseCountries(r.countries),
    methods: parseList(r.methods),
    channels: parseList(r.channels),
    gateways: parseList(r.gateways).map((g) => g.toLowerCase()),
    minGrams: r.minKg === null ? null : Math.round(r.minKg * 1000),
    maxGrams: r.maxKg === null ? null : Math.round(r.maxKg * 1000),
    fixedCents: toCents(r.fixed),
    perKgCents: toCents(r.perKg),
    perItemCents: toCents(r.perItem),
    percent: Math.round(r.percent * 10_000) / 10_000,
  };
  // Fields that mean nothing for a kind are cleared, so a rule never carries a hidden condition.
  if (draft.kind !== "shipping") {
    draft.perKgCents = 0;
    draft.minGrams = null;
    draft.maxGrams = null;
  }
  if (draft.kind !== "gateway" && draft.kind !== "channel") draft.percent = 0;
  if (draft.kind === "gateway" && draft.gateways.length === 0) throw new Error("A payment fee rule needs at least one gateway, e.g. shopify_payments.");
  if (draft.kind === "channel" && draft.channels.length === 0) throw new Error("A channel fee rule needs at least one sales channel, e.g. TikTok.");
  return draft;
}

const expenseSchema = z
  .object({
    name: z.preprocess((v) => (typeof v === "string" ? v.trim() : ""), z.string().min(1, "Give the expense a name").max(120)),
    kind: z.enum(EXPENSE_KINDS),
    amount: money,
    percent: z.preprocess((v) => (v === "" || v === undefined ? 0 : String(v).trim().replace(",", ".")), z.coerce.number().min(0).max(100, "A percentage is 0 to 100")),
    recurrence: z.enum(RECURRENCES).default("monthly"),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the first day"),
    endDate: day,
    channel: z.preprocess((v) => (v === "" || v === "all" || v === undefined ? null : v), z.enum(["meta", "google", "tiktok", "bing", "pinterest", "other"]).nullable()),
  })
  .refine((e) => !(e.endDate && e.endDate < e.startDate), { message: "The last day is before the first day" });

export function readExpenseForm(fields: Record<string, unknown>): Omit<Expense, "id"> {
  const e = expenseSchema.parse(fields);
  if (e.kind === "fixed" && e.amount <= 0) throw new Error("Enter the amount.");
  if (e.kind !== "fixed" && e.percent <= 0) throw new Error("Enter the percentage.");
  return {
    name: e.name,
    kind: e.kind,
    amount: e.kind === "fixed" ? Math.round(e.amount * 100) / 100 : 0,
    percent: e.kind === "fixed" ? 0 : e.percent,
    recurrence: e.kind === "fixed" ? e.recurrence : "monthly",
    startDate: e.startDate,
    endDate: e.endDate,
    channel: e.kind === "ad_spend_pct" ? e.channel : null,
  };
}
