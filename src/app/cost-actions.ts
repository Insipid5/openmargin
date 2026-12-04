"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { connections, costRules, expenses, orderCostOverrides } from "@/db/schema";
import { requireAdmin, requireViewer } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { upsertRateRules, upsertShippingOverrides } from "@/lib/cost-imports";
import { readExpenseForm, readRuleForm } from "@/lib/cost-rule-form";
import { previewRule, resolveOrderRefs, type RulePreview } from "@/lib/cost-rules-data";
import { parseCsv } from "@/lib/csv";
import { readRateRecords, readShippingCostRecords, SHOPIFY_PAYMENTS_RATES, toCents } from "@/lib/metrics/cost-rules";
import { currentStoreId } from "@/lib/stores";
import { runSync } from "@/lib/sync";
import type { ActionState } from "./actions";

const MAX_CSV_BYTES = 2_000_000;
const MAX_ROWS = 20_000;

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");
const skipped = (errors: string[]) => (errors.length ? ` ${errors.length} line${errors.length === 1 ? "" : "s"} skipped: ${errors.slice(0, 3).join(" ")}` : "");

async function csvText(form: FormData): Promise<string> {
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_CSV_BYTES) throw new Error("The file is larger than 2 MB. Split it and import the parts.");
    return file.text();
  }
  const text = String(form.get("csv") ?? "");
  if (!text.trim()) throw new Error("Choose a CSV file or paste CSV text.");
  if (text.length > MAX_CSV_BYTES) throw new Error("The text is larger than 2 MB.");
  return text;
}

const ruleId = z.preprocess((v) => (v === "" || v === null || v === undefined ? null : v), z.coerce.number().int().positive().nullable());

/** Adds a cost rule, or replaces the rule `id`. Every report uses it from the next page view. */
export async function saveCostRuleAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const fields = Object.fromEntries(form);
    const id = ruleId.parse(fields.id);
    const draft = readRuleForm(fields);
    const storeId = await currentStoreId();
    const db = await getDb();
    if (id) {
      const [row] = await db
        .update(costRules)
        .set({ ...draft, updatedAt: new Date() })
        .where(and(eq(costRules.storeId, storeId), eq(costRules.id, id)))
        .returning({ id: costRules.id });
      if (!row) throw new Error("That rule no longer exists.");
    } else {
      await db.insert(costRules).values({ ...draft, storeId });
    }
    await audit("cost_rule.saved", { storeId, detail: `${draft.kind}: ${draft.name}` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Saved "${draft.name}". Every report now uses it.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteCostRuleAction(id: number): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    const [row] = await db.delete(costRules).where(and(eq(costRules.storeId, storeId), eq(costRules.id, z.number().int().parse(id)))).returning({ name: costRules.name });
    await audit("cost_rule.deleted", { storeId, detail: row?.name ?? String(id) });
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export type PreviewState = ActionState & { preview?: RulePreview };

/** "Test this rule": what it would change on the last 30 days, before saving. Read-only, also for analysts and the demo. */
export async function previewCostRuleAction(_: PreviewState, form: FormData): Promise<PreviewState> {
  try {
    await requireViewer();
    const fields = Object.fromEntries(form);
    const draft = readRuleForm(fields);
    const preview = await previewRule(draft, ruleId.parse(fields.id));
    return { ok: true, preview };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/**
 * Shipping rate table CSV. Idempotent: every row has a key (name, countries, methods, weight band,
 * effective date); importing a row again updates that rule's amounts and never adds a second rule.
 */
export async function importRatesCsvAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const records = parseCsv(await csvText(form));
    if (records.length > MAX_ROWS) throw new Error(`At most ${MAX_ROWS} rows per import.`);
    const { rows, errors } = readRateRecords(records);
    if (!rows.length) return { error: `No rates imported.${skipped(errors)}` };
    const storeId = await currentStoreId();
    const db = await getDb();
    await upsertRateRules(db, storeId, rows);
    await audit("cost_rule.imported", { storeId, detail: `${rows.length} shipping rates` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Imported ${rows.length} shipping rate${rows.length === 1 ? "" : "s"}. Rows already imported were updated, not added again.${skipped(errors)}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/**
 * Carrier cost per order (3PL or label invoice). One row per order, so importing the same file twice
 * replaces the amounts with the same amounts: totals never double.
 */
export async function importShippingCostsAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const records = parseCsv(await csvText(form));
    if (records.length > MAX_ROWS) throw new Error(`At most ${MAX_ROWS} rows per import.`);
    const { rows, errors } = readShippingCostRecords(records);
    if (!rows.length) return { error: `No shipping costs imported.${skipped(errors)}` };
    const storeId = await currentStoreId();
    const db = await getDb();
    const found = await resolveOrderRefs(rows.map((r) => r.order));
    const values = new Map<string, number>();
    const unknown: string[] = [];
    for (const r of rows) {
      const id = found.get(r.order);
      if (id) values.set(id, r.amount);
      else unknown.push(r.order);
    }
    await upsertShippingOverrides(db, storeId, values);
    await audit("shipping_costs.imported", { storeId, detail: `${values.size} orders` });
    revalidatePath("/", "layout");
    const miss = unknown.length ? ` ${unknown.length} order${unknown.length === 1 ? "" : "s"} not found (e.g. ${unknown.slice(0, 3).join(", ")}).` : "";
    return { ok: true, message: `Set the shipping cost of ${values.size} order${values.size === 1 ? "" : "s"}. Importing the file again replaces these amounts; it never adds to them.${miss}${skipped(errors)}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Removes every imported per-order shipping cost: the rules decide again. */
export async function clearShippingCostsAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.delete(orderCostOverrides).where(eq(orderCostOverrides.storeId, storeId));
    await audit("shipping_costs.cleared", { storeId });
    revalidatePath("/", "layout");
    return { ok: true, message: "Imported shipping costs removed. The rules decide again." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Adds a Shopify Payments fee rule from the published rates for a country and plan. */
export async function addShopifyPaymentsRuleAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const country = String(form.get("country") ?? "");
    const plan = String(form.get("plan") ?? "") as "Basic" | "Grow" | "Advanced";
    const preset = SHOPIFY_PAYMENTS_RATES.find((p) => p.country === country);
    const rate = preset?.plans[plan];
    if (!preset || !rate) throw new Error("Pick a country and a plan.");
    const storeId = await currentStoreId();
    const db = await getDb();
    const name = `Shopify Payments (${plan}, ${country})`;
    await db.insert(costRules).values({
      storeId,
      kind: "gateway",
      name,
      priority: 100,
      gateways: ["shopify_payments"],
      percent: rate.percent,
      fixedCents: toCents(rate.fixed),
    });
    await audit("cost_rule.saved", { storeId, detail: `gateway: ${name}` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Added "${name}": ${rate.percent}% + ${rate.fixed.toFixed(2)} ${preset.currency} on Shopify Payments orders.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function saveExpenseAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const fields = Object.fromEntries(form);
    const id = ruleId.parse(fields.id);
    const e = readExpenseForm(fields);
    const storeId = await currentStoreId();
    const db = await getDb();
    if (id) {
      const [row] = await db.update(expenses).set(e).where(and(eq(expenses.storeId, storeId), eq(expenses.id, id))).returning({ id: expenses.id });
      if (!row) throw new Error("That expense no longer exists.");
    } else {
      await db.insert(expenses).values({ ...e, storeId });
    }
    await audit("expense.saved", { storeId, detail: e.name });
    revalidatePath("/", "layout");
    return { ok: true, message: `Saved "${e.name}".` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteExpenseAction(id: number): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    const [row] = await db.delete(expenses).where(and(eq(expenses.storeId, storeId), eq(expenses.id, z.number().int().parse(id)))).returning({ name: expenses.name });
    await audit("expense.deleted", { storeId, detail: row?.name ?? String(id) });
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/**
 * Backfill: orders synced before cost rules have no weight, country or channel. This starts the
 * Shopify sync over from the beginning (365 days), which updates every order in place; nothing is
 * added twice. Costs themselves are never stored: every report works them out from the rules.
 */
export async function rereadOrderDetailsAction(): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    const [conn] = await db
      .update(connections)
      .set({ cursor: null })
      .where(and(eq(connections.storeId, storeId), eq(connections.provider, "shopify")))
      .returning({ account: connections.account });
    if (!conn) throw new Error("Connect Shopify first.");
    await audit("sync.reread_orders", { storeId });
    runSync(db, storeId, "manual").catch((err) => console.error("[sync] re-read failed:", err));
    return { ok: true, message: "Re-reading every order from Shopify. Weights, countries and channels fill in as the sync log moves on." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
