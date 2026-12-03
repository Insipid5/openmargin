"use server";

import { and, eq, inArray, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { cogsLedger, MANUAL_CHANNELS, manualAdSpend, settings, variants } from "@/db/schema";
import { ratesFor } from "@/lib/fx-daily";
import { convertRow, DailyRates } from "@/lib/metrics/fx-daily";
import { chunk } from "@/db/upsert";
import { readSpendRecords } from "@/lib/ad-spend";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { currentStoreId } from "@/lib/stores";
import { parseCsv } from "@/lib/csv";
import { readCogsRecords } from "@/lib/metrics/cogs";
import type { ActionState } from "./actions";

const MAX_CSV_BYTES = 2_000_000;
const MAX_ROWS = 20_000;

const errorMessage = (err: unknown) => (err instanceof z.ZodError ? (err.issues[0]?.message ?? "Invalid input") : err instanceof Error ? err.message : "Something went wrong.");

/** CSV text from an uploaded file or a pasted textarea. */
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

const summarizeErrors = (errors: string[]) => (errors.length ? ` ${errors.length} line${errors.length === 1 ? "" : "s"} skipped: ${errors.slice(0, 3).join(" ")}` : "");

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optionalNumber = z.preprocess((v) => (v === "" || v === null ? null : v), z.coerce.number().min(0).nullable());

const currencyField = z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().toUpperCase() : undefined), z.string().regex(/^[A-Z]{3}$/, "Currency is a three-letter code such as EUR").optional());

/**
 * Spend typed in another currency than the store's is converted per day at the ECB rate (or a
 * typed-in rate); the original amounts, the rate and its date are kept on the row.
 */
async function convertSpendRows<T extends { date: string; spend: number; conversionValue: number | null }>(storeId: number, rows: T[], currency: string | undefined) {
  const db = await getDb();
  const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
  const to = s?.currency ?? currency ?? "USD";
  const from = currency ?? to;
  const fx = from !== to ? await ratesFor(db, from, to) : null;
  return rows.map((r) => convertRow(r, { amount: "spend", value: "conversionValue" }, from, to, fx?.rates ?? new DailyRates([]), fx?.typed));
}

const spendSchema = z.object({
  date: day,
  channel: z.enum(MANUAL_CHANNELS, { message: "Pick a channel" }),
  spend: z.coerce.number().min(0, "Spend must be 0 or more").max(1e9),
  conversions: optionalNumber,
  conversionValue: optionalNumber,
  currency: currencyField,
});

/** One day of spend for one channel; saving the same day and channel again replaces it. */
export async function saveManualSpendAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const { currency, ...input } = spendSchema.parse(Object.fromEntries(form));
    const storeId = await currentStoreId();
    const db = await getDb();
    const [converted] = await convertSpendRows(storeId, [input], currency);
    const row = { ...converted!, storeId, updatedAt: new Date() };
    await db.insert(manualAdSpend).values(row).onConflictDoUpdate({ target: [manualAdSpend.storeId, manualAdSpend.date, manualAdSpend.channel], set: row });
    await audit("spend.saved", { storeId, detail: `${input.channel} ${input.date}: ${input.spend}` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Saved ${input.channel} spend for ${input.date}.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function importSpendCsvAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const fallback = MANUAL_CHANNELS.find((c) => c === form.get("channel")) ?? undefined;
    const records = parseCsv(await csvText(form));
    if (records.length > MAX_ROWS) throw new Error(`At most ${MAX_ROWS} rows per import.`);
    const { rows, errors } = readSpendRecords(records, fallback);
    if (!rows.length) return { error: `No rows imported.${summarizeErrors(errors)}` };
    const storeId = await currentStoreId();
    const db = await getDb();
    const now = new Date();
    const currency = currencyField.parse(form.get("currency"));
    const convertedRows = await convertSpendRows(storeId, rows, currency);
    for (const part of chunk(convertedRows, 500)) {
      await db
        .insert(manualAdSpend)
        .values(part.map((r) => ({ ...r, storeId, updatedAt: now })))
        .onConflictDoUpdate({
          target: [manualAdSpend.storeId, manualAdSpend.date, manualAdSpend.channel],
          set: {
            spend: sql`excluded.spend`,
            conversions: sql`excluded.conversions`,
            conversionValue: sql`excluded.conversion_value`,
            currency: sql`excluded.currency`,
            originalSpend: sql`excluded.original_spend`,
            originalValue: sql`excluded.original_value`,
            fxRate: sql`excluded.fx_rate`,
            fxDate: sql`excluded.fx_date`,
            fxSource: sql`excluded.fx_source`,
            updatedAt: now,
          },
        });
    }
    await audit("spend.imported", { storeId, detail: `${rows.length} rows` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Imported ${rows.length} day${rows.length === 1 ? "" : "s"} of spend.${summarizeErrors(errors)}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteManualSpendAction(date: string, channel: string): Promise<ActionState> {
  try {
    await requireAdmin();
    const input = z.object({ date: day, channel: z.enum(MANUAL_CHANNELS) }).parse({ date, channel });
    const storeId = await currentStoreId();
    const db = await getDb();
    await db.delete(manualAdSpend).where(and(eq(manualAdSpend.storeId, storeId), eq(manualAdSpend.date, input.date), eq(manualAdSpend.channel, input.channel)));
    await audit("spend.deleted", { storeId, detail: `${input.channel} ${input.date}` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

const costSchema = z.object({
  variantId: z.string().min(1, "Pick a variant"),
  effectiveFrom: day,
  unitCost: z.coerce.number().min(0, "Unit cost must be 0 or more").max(1e9),
});

/** Adds (or replaces) the unit cost of one variant from a date on. */
export async function addCostEntryAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const input = costSchema.parse(Object.fromEntries(form));
    const storeId = await currentStoreId();
    const db = await getDb();
    const [variant] = await db.select({ id: variants.id }).from(variants).where(and(eq(variants.storeId, storeId), eq(variants.id, input.variantId)));
    if (!variant) throw new Error("That variant is not in the catalogue.");
    const row = { ...input, storeId, unitCost: Math.round(input.unitCost * 100) / 100, source: "manual" as const };
    await db
      .insert(cogsLedger)
      .values(row)
      .onConflictDoUpdate({ target: [cogsLedger.storeId, cogsLedger.variantId, cogsLedger.effectiveFrom], set: { unitCost: row.unitCost, source: "manual" } });
    await audit("cogs.saved", { storeId, detail: `${input.variantId} from ${input.effectiveFrom}: ${row.unitCost}` });
    revalidatePath("/", "layout");
    return { ok: true, message: `Saved. Orders from ${input.effectiveFrom} use the new cost.` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

/** Imports variant_id or sku, effective_from, unit_cost rows (the export's format). */
export async function importCogsCsvAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    await requireAdmin();
    const records = parseCsv(await csvText(form));
    if (records.length > MAX_ROWS) throw new Error(`At most ${MAX_ROWS} rows per import.`);
    const { rows, errors } = readCogsRecords(records);
    if (!rows.length) return { error: `No costs imported.${summarizeErrors(errors)}` };
    const storeId = await currentStoreId();
    const db = await getDb();
    const ids = [...new Set(rows.map((r) => r.variantId).filter((v): v is string => Boolean(v)))];
    const skus = [...new Set(rows.map((r) => r.sku).filter((v): v is string => Boolean(v)))];
    const known = await db
      .select({ id: variants.id, sku: variants.sku })
      .from(variants)
      .where(and(eq(variants.storeId, storeId), or(ids.length ? inArray(variants.id, ids) : sql`false`, skus.length ? inArray(variants.sku, skus) : sql`false`)));
    const byId = new Set(known.map((k) => k.id));
    const bySku = new Map<string, string[]>();
    for (const k of known) if (k.sku) bySku.set(k.sku, [...(bySku.get(k.sku) ?? []), k.id]);
    const entries = new Map<string, { storeId: number; variantId: string; effectiveFrom: string; unitCost: number; source: "csv" }>();
    let unmatched = 0;
    for (const r of rows) {
      const targets = r.variantId && byId.has(r.variantId) ? [r.variantId] : r.sku ? (bySku.get(r.sku) ?? []) : [];
      if (!targets.length) unmatched++;
      for (const variantId of targets) entries.set(`${variantId}|${r.effectiveFrom}`, { storeId, variantId, effectiveFrom: r.effectiveFrom, unitCost: r.unitCost, source: "csv" });
    }
    for (const part of chunk([...entries.values()], 500)) {
      await db
        .insert(cogsLedger)
        .values(part)
        .onConflictDoUpdate({ target: [cogsLedger.storeId, cogsLedger.variantId, cogsLedger.effectiveFrom], set: { unitCost: sql`excluded.unit_cost`, source: "csv" } });
    }
    await audit("cogs.imported", { storeId, detail: `${entries.size} entries` });
    revalidatePath("/", "layout");
    const miss = unmatched ? ` ${unmatched} row${unmatched === 1 ? "" : "s"} matched no variant (check variant_id or sku).` : "";
    return { ok: true, message: `Imported ${entries.size} cost entr${entries.size === 1 ? "y" : "ies"}.${miss}${summarizeErrors(errors)}` };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function deleteCostEntryAction(variantId: string, effectiveFrom: string): Promise<ActionState> {
  try {
    await requireAdmin();
    const storeId = await currentStoreId();
    const db = await getDb();
    await db
      .delete(cogsLedger)
      .where(and(eq(cogsLedger.storeId, storeId), eq(cogsLedger.variantId, variantId), eq(cogsLedger.effectiveFrom, day.parse(effectiveFrom))));
    await audit("cogs.deleted", { storeId, detail: `${variantId} from ${effectiveFrom}` });
    revalidatePath("/", "layout");
    return { ok: true, message: "Deleted." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
