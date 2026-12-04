import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { costRules, orderCostOverrides } from "@/db/schema";
import { chunk } from "@/db/upsert";
import type { RuleDraft } from "@/lib/metrics/cost-rules";

/*
 * The two cost imports write through these, so both are idempotent by construction:
 *  - a rate table row is keyed by (store, importKey): a re-import updates the rule's amounts;
 *  - a per-order shipping cost is keyed by (store, order): a re-import replaces the amount.
 * Nothing is ever added on top of an earlier import (the "re-uploaded CSV doubles the cost" bug).
 */

export async function upsertRateRules(db: Db, storeId: number, rows: readonly (RuleDraft & { importKey: string })[]): Promise<number> {
  const now = new Date();
  await db.transaction(async (tx) => {
    for (const part of chunk(rows, 200)) {
      await tx
        .insert(costRules)
        .values(part.map((r) => ({ ...r, storeId })))
        .onConflictDoUpdate({
          target: [costRules.storeId, costRules.importKey],
          set: {
            priority: sql`excluded.priority`,
            effectiveTo: sql`excluded.effective_to`,
            fixedCents: sql`excluded.fixed_cents`,
            perKgCents: sql`excluded.per_kg_cents`,
            perItemCents: sql`excluded.per_item_cents`,
            updatedAt: now,
          },
        });
    }
  });
  return rows.length;
}

export async function upsertShippingOverrides(db: Db, storeId: number, entries: ReadonlyMap<string, number>): Promise<number> {
  const now = new Date();
  for (const part of chunk([...entries], 500)) {
    await db
      .insert(orderCostOverrides)
      .values(part.map(([orderId, shippingCost]) => ({ storeId, orderId, shippingCost, source: "csv", importedAt: now })))
      .onConflictDoUpdate({ target: [orderCostOverrides.storeId, orderCostOverrides.orderId], set: { shippingCost: sql`excluded.shipping_cost`, importedAt: now } });
  }
  return entries.size;
}
