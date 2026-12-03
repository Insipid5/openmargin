import { isDayKey } from "./dates";
import type { DayKey } from "./types";

export interface LedgerEntry {
  effectiveFrom: DayKey;
  unitCost: number;
}

export type CostSource = "ledger" | "snapshot" | "backfill" | "shopify" | "default";

export interface ResolvedCost {
  unitCost: number;
  source: CostSource;
  /** The ledger entry used, for "ledger" and "backfill". */
  effectiveFrom?: DayKey;
}

/**
 * Unit cost of a variant on an order day. Precedence (mirrored in SQL by `unitCostSql`):
 *  1. ledger:   the latest ledger entry effective on or before the order day
 *  2. snapshot: the unit cost copied onto the order line when it was first synced
 *  3. backfill: the earliest ledger entry (orders older than the whole ledger)
 *  4. shopify:  the variant's current Shopify unit cost
 *  5. default:  the default COGS % of the line's selling price
 */
export function costOnDate(
  entries: readonly LedgerEntry[],
  day: DayKey,
  fallback: { snapshot: number | null; shopify: number | null; unitPrice: number; defaultCogsPercent: number },
): ResolvedCost {
  let onOrBefore: LedgerEntry | undefined;
  let earliest: LedgerEntry | undefined;
  for (const e of entries) {
    if (e.effectiveFrom <= day && (!onOrBefore || e.effectiveFrom > onOrBefore.effectiveFrom)) onOrBefore = e;
    if (!earliest || e.effectiveFrom < earliest.effectiveFrom) earliest = e;
  }
  if (onOrBefore) return { unitCost: onOrBefore.unitCost, source: "ledger", effectiveFrom: onOrBefore.effectiveFrom };
  if (fallback.snapshot !== null) return { unitCost: fallback.snapshot, source: "snapshot" };
  if (earliest) return { unitCost: earliest.unitCost, source: "backfill", effectiveFrom: earliest.effectiveFrom };
  if (fallback.shopify !== null) return { unitCost: fallback.shopify, source: "shopify" };
  return { unitCost: (fallback.unitPrice * fallback.defaultCogsPercent) / 100, source: "default" };
}

export const COST_SOURCE_LABEL: Record<CostSource, string> = {
  ledger: "COGS ledger",
  snapshot: "Shopify cost when first synced",
  backfill: "Earliest ledger entry (backfill)",
  shopify: "Current Shopify cost",
  default: "Default COGS %",
};

/**
 * Ledger entries to add after a Shopify variants page: Shopify's unit cost becomes a
 * new entry dated `today` when it changed since the last sync, or when a variant has
 * no ledger entry yet. Costs typed into the ledger are never overwritten by a sync
 * that did not see a change in Shopify.
 */
export function shopifyLedgerEntries(
  page: readonly { id: string; unitCost: number | null }[],
  previousShopifyCost: ReadonlyMap<string, number | null>,
  hasLedger: ReadonlySet<string>,
  today: DayKey,
): { variantId: string; effectiveFrom: DayKey; unitCost: number; source: "shopify" }[] {
  const out: { variantId: string; effectiveFrom: DayKey; unitCost: number; source: "shopify" }[] = [];
  for (const v of page) {
    if (v.unitCost === null) continue;
    const changed = previousShopifyCost.has(v.id)
      ? previousShopifyCost.get(v.id) === null || Math.abs(previousShopifyCost.get(v.id)! - v.unitCost) >= 0.005 || !hasLedger.has(v.id)
      : !hasLedger.has(v.id);
    if (changed) out.push({ variantId: v.id, effectiveFrom: today, unitCost: v.unitCost, source: "shopify" });
  }
  return out;
}

export interface CogsCsvRow {
  variantId: string | null;
  sku: string | null;
  effectiveFrom: DayKey;
  unitCost: number;
}

export const COGS_CSV_HEADER = ["variant_id", "sku", "product", "variant", "effective_from", "unit_cost"] as const;

/** Validates parsed CSV records (see parseCsv) for the COGS import. Needs variant_id or sku per row. */
export function readCogsRecords(records: readonly Record<string, string>[]): { rows: CogsCsvRow[]; errors: string[] } {
  const rows: CogsCsvRow[] = [];
  const errors: string[] = [];
  records.forEach((r, i) => {
    const line = i + 2;
    const variantId = r.variant_id?.trim() || null;
    const sku = r.sku?.trim() || null;
    const effectiveFrom = (r.effective_from ?? "").trim();
    const costText = (r.unit_cost ?? "").trim().replace(/^[^\d-]+/, "");
    if (!variantId && !sku) return void errors.push(`Line ${line}: needs variant_id or sku.`);
    if (!isDayKey(effectiveFrom)) return void errors.push(`Line ${line}: effective_from must be a date like 2026-01-31.`);
    if (costText === "") return; // A blank cost in the exported template means "no change".
    const unitCost = Number(costText);
    if (!Number.isFinite(unitCost) || unitCost < 0 || unitCost > 1e9) return void errors.push(`Line ${line}: unit_cost must be a number of 0 or more.`);
    rows.push({ variantId, sku, effectiveFrom, unitCost: Math.round(unitCost * 100) / 100 });
  });
  return { rows, errors };
}
