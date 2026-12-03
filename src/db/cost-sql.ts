import { sql } from "drizzle-orm";
import { cogsLedger, orderLines, orders, variants } from "./schema";

/**
 * Unit cost of an order line, in SQL. Mirrors `costOnDate` in src/lib/metrics/cogs.ts:
 *  1. the latest COGS ledger entry effective on or before the order day (store timezone)
 *  2. the unit cost copied onto the line when it was first synced
 *  3. the earliest ledger entry (backfill for orders older than the whole ledger)
 *  4. the variant's current Shopify unit cost
 *  5. the default COGS % of the selling price
 * Needs `orders`, `order_lines` and `variants` in the FROM clause (variants may be a left join),
 * joined on the store as well as the id.
 */
export function unitCostSql(defaultCogsPercent: number, timezone: string) {
  return sql<number>`coalesce(
    (select ${cogsLedger.unitCost} from ${cogsLedger}
       where ${cogsLedger.storeId} = ${orderLines.storeId}
         and ${cogsLedger.variantId} = ${orderLines.variantId}
         and ${cogsLedger.effectiveFrom} <= (${orders.createdAt} at time zone ${timezone})::date
       order by ${cogsLedger.effectiveFrom} desc limit 1),
    ${orderLines.unitCost},
    (select ${cogsLedger.unitCost} from ${cogsLedger}
       where ${cogsLedger.storeId} = ${orderLines.storeId}
         and ${cogsLedger.variantId} = ${orderLines.variantId}
       order by ${cogsLedger.effectiveFrom} asc limit 1),
    ${variants.unitCost},
    ${orderLines.unitPrice} * ${defaultCogsPercent} / 100.0)`;
}
