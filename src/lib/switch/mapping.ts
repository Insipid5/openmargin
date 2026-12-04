/**
 * Column mapping for the Import page: which preset a file looks like, which column feeds which
 * field, and the file read into clean records with every rejected row listed. Client-safe and pure.
 */
import type { ManualChannel } from "@/db/schema";
import { detectDateOrder, normHeader, parseAmount, parseDay, readTable, type DateOrder, type Table } from "./parse";
import { PRESETS, TARGETS, presetById, type Preset, type TargetId } from "./presets";

/** Ad channels the importer writes (Meta is synced). Same list as MANUAL_CHANNELS, kept here so the browser bundle needs no schema. */
export const SPEND_CHANNELS = ["google", "tiktok", "bing", "pinterest", "other"] as const satisfies readonly ManualChannel[];

const CHANNEL_ALIASES: Record<string, ManualChannel> = {
  google: "google",
  "google ads": "google",
  adwords: "google",
  youtube: "google",
  "google search": "google",
  "google shopping": "google",
  "performance max": "google",
  tiktok: "tiktok",
  "tiktok ads": "tiktok",
  "tik tok": "tiktok",
  bing: "bing",
  "bing ads": "bing",
  microsoft: "bing",
  "microsoft ads": "bing",
  "microsoft advertising": "bing",
  pinterest: "pinterest",
  "pinterest ads": "pinterest",
  other: "other",
};

/** A channel name as tools write it ("Google Ads", "google-ads", "TIKTOK", "Microsoft Advertising"). */
export function channelOf(raw: string): ManualChannel | null {
  const v = normHeader(raw);
  return CHANNEL_ALIASES[v] ?? CHANNEL_ALIASES[v.replace(/ ads$/, "")] ?? null;
}

/** Field key → column index in the file, or null for "not in this file". */
export type Mapping = Record<string, number | null>;

export interface MapOptions {
  /** Channel for rows without a channel column (ad spend). */
  channel?: ManualChannel | null;
  /** Currency of amounts without a currency column; default: the store's. */
  currency?: string | null;
  /** Day-first or month-first for slash dates like 03/04/2026; "auto" reads the column. */
  dateOrder?: DateOrder | "auto";
  /** COGS rows without a date: the day the cost applies from. Default 2000-01-01 (every past order). */
  effectiveFrom?: string | null;
}

/** Every header any target or preset knows, normalised: used to find the header row. */
export const KNOWN_HEADERS: ReadonlySet<string> = new Set([
  ...Object.values(TARGETS).flatMap((t) => t.fields.flatMap((f) => [f.key, ...f.aliases].map(normHeader))),
  ...PRESETS.flatMap((p) => [...p.signature, ...Object.values(p.columns).flat()].map(normHeader)),
]);

export function readFile(text: string): Table {
  return readTable(text, KNOWN_HEADERS);
}

/** The preset whose signature columns are all in the file; the one naming the most columns wins. */
export function detectPreset(headers: readonly string[], target?: TargetId): Preset | null {
  const have = new Set(headers.map(normHeader));
  let best: Preset | null = null;
  let bestScore = 0;
  for (const p of PRESETS) {
    if (target && p.target !== target) continue;
    if (!p.signature.every((h) => have.has(normHeader(h)))) continue;
    const score = p.signature.length * 100 + Object.values(p.columns).filter((names) => names.some((n) => have.has(normHeader(n)))).length;
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  return best;
}

/** The target a file most likely fills, from its headers (a preset first, else the most matching aliases). */
export function detectTarget(headers: readonly string[]): TargetId | null {
  const preset = detectPreset(headers);
  if (preset) return preset.target;
  const have = new Set(headers.map(normHeader));
  let best: TargetId | null = null;
  let bestScore = 0;
  for (const t of Object.values(TARGETS)) {
    const required = t.fields.filter((f) => f.required);
    const hit = (f: (typeof t.fields)[number]) => f.aliases.some((a) => have.has(normHeader(a)));
    if (!required.every(hit)) continue;
    const score = t.fields.filter(hit).length;
    if (score > bestScore) {
      best = t.id;
      bestScore = score;
    }
  }
  return best;
}

/** Column per field: the preset's names first, then the generic aliases. A column is used once. */
export function autoMap(headers: readonly string[], target: TargetId, preset?: Preset | null): Mapping {
  const norm = headers.map(normHeader);
  const used = new Set<number>();
  const mapping: Mapping = {};
  const find = (names: readonly string[]) => {
    for (const n of names) {
      const i = norm.findIndex((h, idx) => h === normHeader(n) && !used.has(idx));
      if (i >= 0) return i;
    }
    return null;
  };
  for (const f of TARGETS[target].fields) {
    const i = find(preset?.columns[f.key] ?? []) ?? (preset ? null : find([f.key, ...f.aliases]));
    mapping[f.key] = i;
    if (i !== null) used.add(i);
  }
  // A preset that names a field only by alias still fills it from the generic list.
  if (preset) {
    for (const f of TARGETS[target].fields) {
      if (mapping[f.key] !== null) continue;
      const i = find([f.key, ...f.aliases]);
      if (i !== null && !(f.key === "effectiveFrom" && target === "cogs")) {
        mapping[f.key] = i;
        used.add(i);
      }
    }
  }
  return mapping;
}

/** Required fields without a column (the Import page asks for them before going on). */
export function missingFields(target: TargetId, mapping: Mapping, options: MapOptions = {}): string[] {
  const t = TARGETS[target];
  const out = t.fields.filter((f) => f.required && (mapping[f.key] === null || mapping[f.key] === undefined)).map((f) => f.label);
  if (target === "cogs" && mapping.variantId == null && mapping.sku == null) out.push("Variant ID or SKU");
  if (target === "ad_spend" && mapping.channel == null && !options.channel) out.push("Channel (a column or one for the whole file)");
  return out;
}

export interface Rejected {
  line: number;
  reason: string;
}

export interface CogsRecord {
  /** First line of the file this record came from. */
  line: number;
  variantId: string | null;
  sku: string | null;
  effectiveFrom: string;
  unitCost: number;
}

export interface SpendRecord {
  line: number;
  date: string;
  channel: ManualChannel;
  /** Null when the file has no campaigns: the row is the channel's day total. */
  campaignId: string | null;
  campaignName: string | null;
  spend: number;
  clicks: number;
  impressions: number;
  conversions: number;
  conversionValue: number;
  currency: string | null;
}

export const RECURRENCES = ["once", "weekly", "monthly", "yearly"] as const;
export const EXPENSE_KINDS = ["fixed", "percent_revenue", "percent_ad_spend"] as const;

export interface ExpenseRecord {
  line: number;
  name: string;
  amount: number;
  start: string;
  end: string | null;
  recurrence: (typeof RECURRENCES)[number];
  kind: (typeof EXPENSE_KINDS)[number];
  category: string | null;
}

export type TargetRecord = CogsRecord | SpendRecord | ExpenseRecord;

export interface MappedFile<T> {
  records: T[];
  rejected: Rejected[];
  /** Exact copies of an earlier line, dropped. */
  duplicates: number;
  /** Lines merged into another (same campaign and day: added; same variant and date: the last wins). */
  merged: number;
  warnings: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const DEFAULT_FROM = "2000-01-01";

function recurrenceOf(raw: string): ExpenseRecord["recurrence"] | null {
  const v = normHeader(raw);
  if (!v || ["no", "false", "0", "once", "one off", "one time", "none"].includes(v)) return "once";
  if (["yes", "true", "1", "monthly", "month", "every month", "recurring"].includes(v)) return "monthly";
  if (["weekly", "week", "every week"].includes(v)) return "weekly";
  if (["yearly", "year", "annual", "annually", "every year"].includes(v)) return "yearly";
  return null;
}

function kindOf(raw: string): ExpenseRecord["kind"] | null {
  const v = normHeader(raw);
  if (!v || ["fixed", "fixed amount", "amount", "flat"].includes(v)) return "fixed";
  if (["variable", "percent", "percentage", "of revenue", "percent of revenue", "of sales", "percent of sales"].includes(v) || /revenue|sales/.test(v))
    return "percent_revenue";
  if (/ad spend|ads/.test(v)) return "percent_ad_spend";
  return null;
}

/**
 * The file as records of `target`. Exact duplicate lines are dropped; rows that fail are listed with
 * the reason and never guessed. Ad spend: rows of the same day, channel and campaign are added
 * together (reports split by device or network); Meta rows are skipped (Meta is synced).
 */
export function applyMapping(table: Table, target: TargetId, mapping: Mapping, options: MapOptions = {}): MappedFile<TargetRecord> {
  const rejected: Rejected[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  let merged = 0;
  const cell = (cells: string[], key: string) => {
    const i = mapping[key];
    return i === null || i === undefined ? "" : (cells[i] ?? "").trim();
  };
  const dateKeys = TARGETS[target].fields.filter((f) => f.kind === "day").map((f) => f.key);
  let order: DateOrder = options.dateOrder && options.dateOrder !== "auto" ? options.dateOrder : "dmy";
  if (!options.dateOrder || options.dateOrder === "auto") {
    const values = table.rows.flatMap((r) => dateKeys.map((k) => cell(r.cells, k)));
    const found = detectDateOrder(values);
    if (found === "ambiguous") {
      if (values.some((v) => /^\d{1,2}\/\d{1,2}\/\d{4}/.test(v)))
        warnings.push("Dates like 03/04/2026 could be day-first or month-first; read as day-first. Change it under Dates if that is wrong.");
    } else order = found;
  }
  const money = (raw: string, line: number, label: string, required: boolean): number | null | undefined => {
    const n = parseAmount(raw);
    if (n === null) {
      if (required) rejected.push({ line, reason: `${label} is empty.` });
      return required ? undefined : null;
    }
    if (Number.isNaN(n)) return void rejected.push({ line, reason: `${label} "${raw}" is not a number.` });
    if (n < 0) return void rejected.push({ line, reason: `${label} is below zero.` });
    if (n > 1e9) return void rejected.push({ line, reason: `${label} is too large.` });
    return n;
  };

  const out = new Map<string, TargetRecord>();
  for (const { line, cells } of table.rows) {
    const fingerprint = cells.map((c) => c.trim()).join("\u0001");
    if (seen.has(fingerprint)) {
      duplicates++;
      continue;
    }
    seen.add(fingerprint);
    // Summary lines at the bottom of platform reports ("Total: Account", "Total").
    if (cells.some((c, i) => i <= 2 && /^total\b/i.test(c.trim()))) continue;

    if (target === "cogs") {
      const variantId = cell(cells, "variantId").replace(/^gid:\/\/shopify\/ProductVariant\//, "") || null;
      const sku = cell(cells, "sku") || null;
      const costRaw = cell(cells, "unitCost");
      if (!variantId && !sku) {
        if (costRaw) rejected.push({ line, reason: "No variant ID or SKU." });
        continue;
      }
      if (!costRaw) continue; // A blank cost means "no change" (templates, product rows without cost).
      const unitCost = money(costRaw, line, "Unit cost", true);
      if (unitCost === undefined || unitCost === null) continue;
      const rawDate = cell(cells, "effectiveFrom");
      const effectiveFrom = rawDate ? parseDay(rawDate, order) : (options.effectiveFrom ?? DEFAULT_FROM);
      if (!effectiveFrom) {
        rejected.push({ line, reason: `"${rawDate}" is not a date.` });
        continue;
      }
      const key = `${variantId ?? ""}|${sku ?? ""}|${effectiveFrom}`;
      if (out.has(key)) merged++;
      out.set(key, { line, variantId, sku, effectiveFrom, unitCost: r2(unitCost) });
    } else if (target === "ad_spend") {
      const date = parseDay(cell(cells, "date"), order);
      if (!date) {
        rejected.push({ line, reason: cell(cells, "date") ? `"${cell(cells, "date")}" is not a date.` : "Date is empty." });
        continue;
      }
      const rawChannel = cell(cells, "channel");
      if (rawChannel && /^(meta|facebook|fb|instagram)( ads)?$/.test(normHeader(rawChannel))) {
        rejected.push({ line, reason: "Meta spend is synced from the Meta connection; skipped." });
        continue;
      }
      const channel = rawChannel ? channelOf(rawChannel) : (options.channel ?? null);
      if (!channel || !(SPEND_CHANNELS as readonly string[]).includes(channel)) {
        rejected.push({ line, reason: rawChannel ? `Unknown channel "${rawChannel}".` : "No channel." });
        continue;
      }
      const spend = money(cell(cells, "spend"), line, "Spend", true);
      if (spend === undefined || spend === null) continue;
      const nums: number[] = [];
      let bad = false;
      for (const [k, label] of [
        ["clicks", "Clicks"],
        ["impressions", "Impressions"],
        ["conversions", "Conversions"],
        ["conversionValue", "Conversion value"],
      ] as const) {
        const v = money(cell(cells, k), line, label, false);
        if (v === undefined) bad = true;
        nums.push(v ?? 0);
      }
      if (bad) continue;
      const campaignName = cell(cells, "campaign") || null;
      const campaignId = cell(cells, "campaignId") || campaignName;
      const currency = (cell(cells, "currency") || options.currency || "").toUpperCase() || null;
      if (currency && !/^[A-Z]{3}$/.test(currency)) {
        rejected.push({ line, reason: `Currency "${currency}" is not a three-letter code.` });
        continue;
      }
      const key = `${date}|${channel}|${campaignId ?? ""}|${currency ?? ""}`;
      const prev = out.get(key) as SpendRecord | undefined;
      if (prev) merged++;
      out.set(key, {
        line: prev?.line ?? line,
        date,
        channel,
        campaignId,
        campaignName: campaignName ?? campaignId,
        spend: r2((prev?.spend ?? 0) + spend),
        clicks: (prev?.clicks ?? 0) + Math.round(nums[0]!),
        impressions: (prev?.impressions ?? 0) + Math.round(nums[1]!),
        conversions: r2((prev?.conversions ?? 0) + nums[2]!),
        conversionValue: r2((prev?.conversionValue ?? 0) + nums[3]!),
        currency,
      });
    } else {
      const name = cell(cells, "name");
      if (!name) {
        rejected.push({ line, reason: "Name is empty." });
        continue;
      }
      const amount = money(cell(cells, "amount"), line, "Amount", true);
      if (amount === undefined || amount === null) continue;
      const start = parseDay(cell(cells, "start"), order);
      if (!start) {
        rejected.push({ line, reason: cell(cells, "start") ? `"${cell(cells, "start")}" is not a date.` : "Date is empty." });
        continue;
      }
      const endRaw = cell(cells, "end");
      const end = endRaw ? parseDay(endRaw, order) : null;
      if (endRaw && !end) {
        rejected.push({ line, reason: `"${endRaw}" is not a date.` });
        continue;
      }
      if (end && end < start) {
        rejected.push({ line, reason: "End is before the start." });
        continue;
      }
      const recurrence = recurrenceOf(cell(cells, "recurrence"));
      if (!recurrence) {
        rejected.push({ line, reason: `Repeats "${cell(cells, "recurrence")}" is not once, weekly, monthly or yearly.` });
        continue;
      }
      const kind = kindOf(cell(cells, "kind"));
      if (!kind) {
        rejected.push({ line, reason: `Type "${cell(cells, "kind")}" is not fixed, % of revenue or % of ad spend.` });
        continue;
      }
      if (kind !== "fixed" && amount > 100) {
        rejected.push({ line, reason: "A percentage is above 100." });
        continue;
      }
      const key = `${normHeader(name)}|${start}|${kind}`;
      if (out.has(key)) merged++;
      out.set(key, {
        line,
        name: name.slice(0, 120),
        amount: r2(amount),
        start,
        end,
        recurrence,
        kind,
        category: cell(cells, "category").slice(0, 60) || null,
      });
    }
  }
  const records = [...out.values()];
  if (target === "ad_spend") {
    const withCampaign = (records as SpendRecord[]).filter((r) => r.campaignId !== null).length;
    if (withCampaign && withCampaign < records.length)
      warnings.push("Some rows have a campaign and some do not; rows without one are imported as a campaign named after the channel.");
  }
  return { records, rejected, duplicates, merged, warnings };
}

/** Preset and mapping for a file in one step, as the Import page starts with them. */
export function suggest(table: Table, target?: TargetId | null, presetId?: string | null) {
  const preset = presetId ? presetById(presetId) : detectPreset(table.headers, target ?? undefined);
  const t = target ?? preset?.target ?? detectTarget(table.headers);
  if (!t) return { target: null, preset: null, mapping: {} as Mapping };
  const usable = preset && preset.target === t ? preset : null;
  return { target: t, preset: usable, mapping: autoMap(table.headers, t, usable) };
}
