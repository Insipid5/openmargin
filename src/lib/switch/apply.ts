import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { adCampaignSpend, cogsLedger, importBatches, manualAdSpend, settings, variants, type ManualChannel } from "@/db/schema";
import { chunk } from "@/db/upsert";
import { storeCampaignDays } from "@/lib/ads-ingest/campaign-spend";
import { ratesFor } from "@/lib/fx-daily";
import type { FetchLike } from "@/lib/http";
import { convertRow, DailyRates, MissingRateError } from "@/lib/metrics/fx-daily";
import { expensesLedger } from "./expense-sink";
import { applyMapping, readFile, type CogsRecord, type ExpenseRecord, type MapOptions, type Mapping, type Rejected, type SpendRecord } from "./mapping";
import { presetById, type TargetId } from "./presets";

export const MAX_IMPORT_BYTES = 2_000_000;
export const MAX_IMPORT_ROWS = 20_000;

export interface ImportInput {
  text: string;
  target: TargetId;
  presetId: string | null;
  mapping: Mapping;
  options: MapOptions;
  fileName?: string | null;
}

export interface ImportResult {
  target: TargetId;
  /** Records the file holds after duplicates and merges. */
  records: number;
  added: number;
  changed: number;
  unchanged: number;
  /** Rows not imported, with the reason (bad values, unknown SKUs, Meta rows). */
  skipped: Rejected[];
  duplicates: number;
  merged: number;
  warnings: string[];
  /** Set when this exact file was imported the same way before (and not undone). */
  importedBefore: string | null;
  /** The batch written (commit only). */
  batchId: number | null;
  /** Up to 10 records as they will be stored, for the preview. */
  sample: Record<string, unknown>[];
}

/**
 * Where imported expenses go: the cost rules' expenses ledger (`expense-sink.ts`). Without a sink
 * the Import page can check an expenses file (dry run) but not write it; tests swap it out.
 */
export interface ExpenseSink {
  /** Current entries matching these records, keyed like `expenseKey`. */
  existing(db: Db, storeId: number, records: ExpenseRecord[]): Promise<Map<string, ExpenseRecord>>;
  write(db: Db, storeId: number, records: ExpenseRecord[]): Promise<unknown[]>;
  restore(db: Db, storeId: number, before: unknown[]): Promise<void>;
}

let expenseSink: ExpenseSink | null = expensesLedger;
/** Replaces where imported expenses are written (null: check only). */
export function registerExpenseSink(sink: ExpenseSink | null) {
  expenseSink = sink;
}
export const expensesWritable = () => expenseSink !== null;
export const expenseKey = (r: Pick<ExpenseRecord, "name" | "start" | "kind">) => `${r.name.trim().toLowerCase()}|${r.start}|${r.kind}`;

export class ImportError extends Error {
  override name = "ImportError";
}

export const fileHash = (input: ImportInput) =>
  createHash("sha256")
    .update(JSON.stringify([input.target, input.presetId, input.mapping, input.options]))
    .update("\u0000")
    .update(input.text)
    .digest("hex");

const r2 = (n: number) => Math.round(n * 100) / 100;
const withoutLine = (r: { line: number }): Record<string, unknown> => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "line"));
const same = (a: number | null | undefined, b: number | null | undefined) => Math.abs((a ?? 0) - (b ?? 0)) < 0.005 && (a === null) === (b === null);

type CogsBefore = { kind: "cogs"; variantId: string; effectiveFrom: string; unitCost: number | null; source: string | null };
type SpendBefore = {
  kind: "spend";
  date: string;
  channel: ManualChannel;
  manual: Record<string, unknown> | null;
  campaigns: Record<string, unknown>[];
};

/**
 * Checks (commit false) or imports (commit true) a mapped file into one store. Importing the same
 * file again changes nothing: every value is compared with what is stored first, and only new or
 * different values are written. Each import records what it replaced, for `undoLastImport`.
 */
export async function runImport(
  db: Db,
  storeId: number,
  input: ImportInput,
  opts: { commit: boolean; userId?: number | null; fetch?: FetchLike },
): Promise<ImportResult> {
  if (input.text.length > MAX_IMPORT_BYTES) throw new ImportError("The file is larger than 2 MB. Split it and import the parts.");
  const table = readFile(input.text);
  if (table.rows.length > MAX_IMPORT_ROWS) throw new ImportError(`At most ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows per import.`);
  const [s] = await db.select({ currency: settings.currency }).from(settings).where(eq(settings.id, storeId));
  const storeCurrency = s?.currency ?? "USD";
  // A platform's report file names its channel through the preset.
  const channel = input.options.channel ?? presetById(input.presetId)?.channel ?? null;
  const mapped = applyMapping(table, input.target, input.mapping, { ...input.options, channel, currency: input.options.currency || storeCurrency });
  const hash = fileHash(input);
  const [before] = await db
    .select({ at: importBatches.createdAt })
    .from(importBatches)
    .where(and(eq(importBatches.storeId, storeId), eq(importBatches.fileHash, hash), isNull(importBatches.undoneAt)))
    .orderBy(desc(importBatches.createdAt))
    .limit(1);
  const base = {
    target: input.target,
    records: mapped.records.length,
    duplicates: mapped.duplicates,
    merged: mapped.merged,
    warnings: mapped.warnings,
    importedBefore: before ? before.at.toISOString() : null,
  };

  if (input.target === "cogs") {
    const r = await planCogs(db, storeId, mapped.records as CogsRecord[]);
    const result = {
      ...base,
      added: r.added,
      changed: r.changed,
      unchanged: r.unchanged,
      skipped: [...mapped.rejected, ...r.skipped],
      batchId: null,
      sample: r.writes.slice(0, 10),
    };
    if (!opts.commit) return result;
    if (!r.writes.length) return { ...result, batchId: await recordBatch(db, storeId, input, hash, result, [], opts.userId) };
    return db.transaction(async (tx) => {
      for (const part of chunk(r.writes, 500)) {
        await tx
          .insert(cogsLedger)
          .values(part.map((w) => ({ storeId, ...w, source: "csv" as const })))
          .onConflictDoUpdate({
            target: [cogsLedger.storeId, cogsLedger.variantId, cogsLedger.effectiveFrom],
            set: { unitCost: sql`excluded.unit_cost`, source: "csv" },
          });
      }
      return { ...result, batchId: await recordBatch(tx as unknown as Db, storeId, input, hash, result, r.before, opts.userId) };
    });
  }

  if (input.target === "ad_spend") {
    const r = await planSpend(db, storeId, mapped.records as SpendRecord[], storeCurrency, opts.fetch);
    const result = {
      ...base,
      added: r.added,
      changed: r.changed,
      unchanged: r.unchanged,
      skipped: mapped.rejected,
      batchId: null,
      sample: (mapped.records as SpendRecord[]).slice(0, 10).map(withoutLine),
    };
    if (!opts.commit) return result;
    // Unchanged days are not written again, so a repeated import leaves every row as it was.
    const groups = r.groups.filter((g) => g.status !== "unchanged");
    const byChannel = new Map<string, SpendGroup[]>();
    for (const g of groups.filter((x) => x.campaigns)) byChannel.set(`${g.channel}|${g.currency}`, [...(byChannel.get(`${g.channel}|${g.currency}`) ?? []), g]);
    for (const gs of byChannel.values()) {
      const g = gs[0]!;
      await storeCampaignDays(
        db,
        storeId,
        { channel: g.channel, source: "file", currency: g.currency, rows: gs.flatMap((x) => x.rows), note: "Imported report" },
        { fetch: opts.fetch },
      );
    }
    const totals = groups.filter((x) => !x.campaigns).map((g) => g.total!);
    for (const part of chunk(totals, 500)) {
      if (!part.length) continue;
      await db
        .insert(manualAdSpend)
        .values(part.map((t) => ({ ...t, storeId, note: "Imported", updatedAt: new Date() })))
        .onConflictDoUpdate({
          target: [manualAdSpend.storeId, manualAdSpend.date, manualAdSpend.channel],
          set: {
            spend: sql`excluded.spend`,
            conversions: sql`excluded.conversions`,
            conversionValue: sql`excluded.conversion_value`,
            note: sql`excluded.note`,
            currency: sql`excluded.currency`,
            originalSpend: sql`excluded.original_spend`,
            originalValue: sql`excluded.original_value`,
            fxRate: sql`excluded.fx_rate`,
            fxDate: sql`excluded.fx_date`,
            fxSource: sql`excluded.fx_source`,
            updatedAt: new Date(),
          },
        });
      // A day that had campaigns before and is now a plain total: its old campaigns go.
      for (const t of part)
        await db
          .delete(adCampaignSpend)
          .where(and(eq(adCampaignSpend.storeId, storeId), eq(adCampaignSpend.date, t.date), eq(adCampaignSpend.channel, t.channel)));
    }
    const touched = new Set(groups.map((g) => `${g.date}|${g.channel}`));
    return {
      ...result,
      batchId: await recordBatch(
        db,
        storeId,
        input,
        hash,
        result,
        r.before.filter((b) => touched.has(`${b.date}|${b.channel}`)),
        opts.userId,
      ),
    };
  }

  // Expenses
  // Two lines for the same expense (name, start, kind): the later line wins, like a re-import would.
  const byKey = new Map<string, ExpenseRecord>();
  for (const rec of mapped.records as ExpenseRecord[]) {
    byKey.delete(expenseKey(rec));
    byKey.set(expenseKey(rec), rec);
  }
  const records = [...byKey.values()];
  base.merged += mapped.records.length - records.length;
  base.records = records.length;
  const existing = expenseSink ? await expenseSink.existing(db, storeId, records) : new Map<string, ExpenseRecord>();
  let added = 0,
    changed = 0,
    unchanged = 0;
  const writes: ExpenseRecord[] = [];
  for (const rec of records) {
    const cur = existing.get(expenseKey(rec));
    if (!cur) added++;
    // The ledger has no category column, so a category alone never counts as a change.
    else if (same(cur.amount, rec.amount) && cur.end === rec.end && cur.recurrence === rec.recurrence) {
      unchanged++;
      continue;
    } else changed++;
    writes.push(rec);
  }
  const warnings = expenseSink
    ? base.warnings
    : [...base.warnings, "Expenses can be checked here, but importing them needs the expenses ledger of the cost rules, which this version does not have yet."];
  const result = { ...base, warnings, added, changed, unchanged, skipped: mapped.rejected, batchId: null, sample: records.slice(0, 10).map(withoutLine) };
  if (!opts.commit) return result;
  if (!expenseSink)
    throw new ImportError("Importing expenses needs the expenses ledger (cost rules). Check the file now and import it once that is installed.");
  const sink = expenseSink;
  return db.transaction(async (tx) => {
    const prior = writes.length ? await sink.write(tx as unknown as Db, storeId, writes) : [];
    return { ...result, batchId: await recordBatch(tx as unknown as Db, storeId, input, hash, result, prior, opts.userId) };
  });
}

async function recordBatch(
  db: Db,
  storeId: number,
  input: ImportInput,
  hash: string,
  r: Pick<ImportResult, "added" | "changed" | "unchanged" | "skipped">,
  before: unknown[],
  userId?: number | null,
) {
  const [row] = await db
    .insert(importBatches)
    .values({
      storeId,
      target: input.target,
      preset: input.presetId,
      fileName: input.fileName?.slice(0, 200) ?? null,
      fileHash: hash,
      added: r.added,
      changed: r.changed,
      unchanged: r.unchanged,
      skipped: r.skipped.length,
      undo: { before },
      createdBy: userId ?? null,
    })
    .returning({ id: importBatches.id });
  return row!.id;
}

async function planCogs(db: Db, storeId: number, records: CogsRecord[]) {
  const ids = [...new Set(records.map((r) => r.variantId).filter((v): v is string => Boolean(v)))];
  const skus = [...new Set(records.map((r) => r.sku).filter((v): v is string => Boolean(v)))];
  const known: { id: string; sku: string | null }[] = [];
  for (const part of chunk(ids.length ? ids : [""], 1000))
    known.push(
      ...(await db
        .select({ id: variants.id, sku: variants.sku })
        .from(variants)
        .where(and(eq(variants.storeId, storeId), inArray(variants.id, part)))),
    );
  for (const part of chunk(skus.length ? skus : [""], 1000))
    known.push(
      ...(await db
        .select({ id: variants.id, sku: variants.sku })
        .from(variants)
        .where(and(eq(variants.storeId, storeId), inArray(variants.sku, part)))),
    );
  const byId = new Set(known.map((k) => k.id));
  const bySku = new Map<string, Set<string>>();
  for (const k of known) if (k.sku) bySku.set(k.sku, (bySku.get(k.sku) ?? new Set()).add(k.id));

  const skipped: Rejected[] = [];
  const wanted = new Map<string, { variantId: string; effectiveFrom: string; unitCost: number }>();
  for (const r of records) {
    const targets = r.variantId && byId.has(r.variantId) ? [r.variantId] : r.sku ? [...(bySku.get(r.sku) ?? [])] : [];
    if (!targets.length) {
      skipped.push({
        line: r.line,
        reason: r.variantId ? `Variant ${r.variantId}${r.sku ? ` / SKU ${r.sku}` : ""} is not in this store.` : `SKU ${r.sku} is not in this store.`,
      });
      continue;
    }
    for (const variantId of targets) wanted.set(`${variantId}|${r.effectiveFrom}`, { variantId, effectiveFrom: r.effectiveFrom, unitCost: r.unitCost });
  }
  const existing = new Map<string, { unitCost: number; source: string }>();
  const variantIds = [...new Set([...wanted.values()].map((w) => w.variantId))];
  for (const part of chunk(variantIds, 1000)) {
    if (!part.length) continue;
    const rows = await db
      .select()
      .from(cogsLedger)
      .where(and(eq(cogsLedger.storeId, storeId), inArray(cogsLedger.variantId, part)));
    for (const e of rows) existing.set(`${e.variantId}|${e.effectiveFrom}`, { unitCost: e.unitCost, source: e.source });
  }
  let added = 0,
    changed = 0,
    unchanged = 0;
  const writes: { variantId: string; effectiveFrom: string; unitCost: number }[] = [];
  const before: CogsBefore[] = [];
  for (const [k, w] of wanted) {
    const cur = existing.get(k);
    if (cur && same(cur.unitCost, w.unitCost)) {
      unchanged++;
      continue;
    }
    if (cur) changed++;
    else added++;
    writes.push(w);
    before.push({ kind: "cogs", variantId: w.variantId, effectiveFrom: w.effectiveFrom, unitCost: cur?.unitCost ?? null, source: cur?.source ?? null });
  }
  return { added, changed, unchanged, skipped, writes, before };
}

interface SpendGroup {
  date: string;
  channel: ManualChannel;
  currency: string;
  campaigns: boolean;
  rows: {
    date: string;
    campaignId: string;
    campaignName: string;
    spend: number;
    impressions: number;
    clicks: number;
    conversions: number;
    conversionValue: number;
  }[];
  total?: {
    date: string;
    channel: ManualChannel;
    spend: number;
    conversions: number;
    conversionValue: number;
    currency: string | null;
    originalSpend: number | null;
    originalValue: number | null;
    fxRate: number | null;
    fxDate: string | null;
    fxSource: string | null;
  };
  status?: "added" | "changed" | "unchanged";
}

async function planSpend(db: Db, storeId: number, records: SpendRecord[], storeCurrency: string, fetch?: FetchLike) {
  const groups = new Map<string, SpendGroup>();
  for (const r of records) {
    const currency = r.currency ?? storeCurrency;
    const key = `${r.date}|${r.channel}`;
    const g = groups.get(key) ?? { date: r.date, channel: r.channel, currency, campaigns: false, rows: [] };
    if (g.currency !== currency)
      throw new ImportError(`${r.date} has ${r.channel} rows in two currencies (${g.currency} and ${currency}). Import them separately.`);
    if (r.campaignId !== null) g.campaigns = true;
    g.rows.push({
      date: r.date,
      campaignId: r.campaignId ?? `${r.channel}:total`,
      campaignName: r.campaignName ?? "(no campaign)",
      spend: r.spend,
      impressions: r.impressions,
      clicks: r.clicks,
      conversions: r.conversions,
      conversionValue: r.conversionValue,
    });
    groups.set(key, g);
  }
  const list = [...groups.values()];
  const currencies = [...new Set(list.map((g) => g.currency).filter((c) => c !== storeCurrency))];
  const fx = new Map<string, Awaited<ReturnType<typeof ratesFor>>>();
  for (const c of currencies) fx.set(c, await ratesFor(db, c, storeCurrency, fetch));
  for (const g of list) {
    const sum = g.rows.reduce(
      (t, r) => ({ spend: r2(t.spend + r.spend), conversions: r2(t.conversions + r.conversions), value: r2(t.value + r.conversionValue) }),
      { spend: 0, conversions: 0, value: 0 },
    );
    const rates = fx.get(g.currency);
    try {
      const c = convertRow(
        { date: g.date, spend: sum.spend, conversionValue: sum.value },
        { amount: "spend", value: "conversionValue" },
        g.currency,
        storeCurrency,
        rates?.rates ?? new DailyRates([]),
        rates?.typed,
      );
      g.total = {
        date: g.date,
        channel: g.channel,
        spend: c.spend,
        conversions: sum.conversions,
        conversionValue: c.conversionValue,
        currency: c.currency,
        originalSpend: c.originalSpend,
        originalValue: c.originalValue,
        fxRate: c.fxRate,
        fxDate: c.fxDate,
        fxSource: c.fxSource,
      };
    } catch (err) {
      if (err instanceof MissingRateError) throw new ImportError(err.message);
      throw err;
    }
  }

  // What is stored for these days now.
  const before: SpendBefore[] = [];
  const keys = list.map((g) => ({ date: g.date, channel: g.channel }));
  const manualRows: (typeof manualAdSpend.$inferSelect)[] = [];
  const campaignRows: (typeof adCampaignSpend.$inferSelect)[] = [];
  for (const part of chunk(keys, 300)) {
    const cond = or(...part.map((k) => and(eq(manualAdSpend.date, k.date), eq(manualAdSpend.channel, k.channel))));
    manualRows.push(
      ...(await db
        .select()
        .from(manualAdSpend)
        .where(and(eq(manualAdSpend.storeId, storeId), cond))),
    );
    const ccond = or(...part.map((k) => and(eq(adCampaignSpend.date, k.date), eq(adCampaignSpend.channel, k.channel))));
    campaignRows.push(
      ...(await db
        .select()
        .from(adCampaignSpend)
        .where(and(eq(adCampaignSpend.storeId, storeId), ccond))),
    );
  }
  let added = 0,
    changed = 0,
    unchanged = 0;
  for (const g of list) {
    const m = manualRows.find((x) => x.date === g.date && x.channel === g.channel) ?? null;
    const cs = campaignRows.filter((x) => x.date === g.date && x.channel === g.channel);
    before.push({ kind: "spend", date: g.date, channel: g.channel, manual: m ? { ...m } : null, campaigns: cs.map((c) => ({ ...c })) });
    if (!m) {
      added++;
      g.status = "added";
      continue;
    }
    const t = g.total!;
    const sameTotal = same(m.spend, t.spend) && same(m.conversions ?? 0, t.conversions) && same(m.conversionValue ?? 0, t.conversionValue);
    const sameCampaigns = g.campaigns
      ? cs.length === g.rows.length &&
        g.rows.every((r) =>
          cs.some(
            (c) => c.campaignId === r.campaignId && same(c.originalSpend ?? c.spend, r.spend) && c.clicks === r.clicks && same(c.conversions, r.conversions),
          ),
        )
      : cs.length === 0;
    if (sameTotal && sameCampaigns) {
      unchanged++;
      g.status = "unchanged";
    } else {
      changed++;
      g.status = "changed";
    }
  }
  return { added, changed, unchanged, groups: list, before };
}

/** Puts back exactly what the store's latest import replaced, and marks it undone. Only the latest can be undone. */
export async function undoLastImport(db: Db, storeId: number): Promise<{ batchId: number; target: string } | null> {
  const [batch] = await db
    .select()
    .from(importBatches)
    .where(and(eq(importBatches.storeId, storeId), isNull(importBatches.undoneAt)))
    .orderBy(desc(importBatches.createdAt), desc(importBatches.id))
    .limit(1);
  if (!batch) return null;
  const before = batch.undo.before as (CogsBefore | SpendBefore)[];
  await db.transaction(async (tx) => {
    if (batch.target === "expenses") {
      if (!expenseSink) throw new ImportError("The expenses ledger is not installed.");
      await expenseSink.restore(tx as unknown as Db, storeId, before);
    }
    for (const b of before) {
      if (b.kind === "cogs") {
        if (b.unitCost === null) {
          await tx
            .delete(cogsLedger)
            .where(and(eq(cogsLedger.storeId, storeId), eq(cogsLedger.variantId, b.variantId), eq(cogsLedger.effectiveFrom, b.effectiveFrom)));
        } else {
          await tx
            .update(cogsLedger)
            .set({ unitCost: b.unitCost, source: (b.source ?? "csv") as "csv" })
            .where(and(eq(cogsLedger.storeId, storeId), eq(cogsLedger.variantId, b.variantId), eq(cogsLedger.effectiveFrom, b.effectiveFrom)));
        }
      } else if (b.kind === "spend") {
        await tx.delete(manualAdSpend).where(and(eq(manualAdSpend.storeId, storeId), eq(manualAdSpend.date, b.date), eq(manualAdSpend.channel, b.channel)));
        await tx
          .delete(adCampaignSpend)
          .where(and(eq(adCampaignSpend.storeId, storeId), eq(adCampaignSpend.date, b.date), eq(adCampaignSpend.channel, b.channel)));
        if (b.manual) await tx.insert(manualAdSpend).values(revive(b.manual) as typeof manualAdSpend.$inferInsert);
        if (b.campaigns.length) await tx.insert(adCampaignSpend).values(b.campaigns.map((c) => revive(c) as typeof adCampaignSpend.$inferInsert));
      }
    }
    await tx.update(importBatches).set({ undoneAt: new Date() }).where(eq(importBatches.id, batch.id));
  });
  return { batchId: batch.id, target: batch.target };
}

/** Timestamps come back from JSON as strings. */
function revive(row: Record<string, unknown>) {
  const out: Record<string, unknown> = { ...row };
  for (const k of ["updatedAt", "createdAt"]) if (typeof out[k] === "string") out[k] = new Date(out[k] as string);
  return out;
}

/** The latest imports of a store, newest first. */
export async function listImports(db: Db, storeId: number, limit = 10) {
  return db
    .select({
      id: importBatches.id,
      target: importBatches.target,
      preset: importBatches.preset,
      fileName: importBatches.fileName,
      added: importBatches.added,
      changed: importBatches.changed,
      unchanged: importBatches.unchanged,
      skipped: importBatches.skipped,
      createdAt: importBatches.createdAt,
      undoneAt: importBatches.undoneAt,
    })
    .from(importBatches)
    .where(eq(importBatches.storeId, storeId))
    .orderBy(desc(importBatches.createdAt), desc(importBatches.id))
    .limit(limit);
}
