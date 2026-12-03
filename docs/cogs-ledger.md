# COGS ledger

The ledger holds a unit cost per variant with the date it applies from. Each order line uses the cost valid on the order day, so a new supplier price changes profit from that day on and never rewrites last month. Manage it on the **COGS ledger** page.

## Which cost an order uses

For each order line, the first of these that exists:

1. **Ledger**: the latest entry for the variant whose `effective_from` is on or before the order day (the day in the store's timezone).
2. **Snapshot**: the Shopify unit cost copied onto the order line when the order was first synced. This is how 0.1.0 froze costs, and it still covers orders older than every ledger entry.
3. **Backfill**: the earliest ledger entry for the variant, for orders older than the whole ledger that have no snapshot.
4. **Shopify now**: the variant's current unit cost in Shopify.
5. **Default %**: the default COGS % (Costs & settings) of the line's selling price.

The same rule is written twice, as SQL for the reports (`src/db/cost-sql.ts`) and as TypeScript for the per-order receipt (`costOnDate` in `src/lib/metrics/cogs.ts`); a unit test runs both on the same cases. Each order's receipt (Orders › an order) names the source of every line's cost.

Refunded units reverse the cost they were sold with.

## Where entries come from

| Source | When |
|---|---|
| Shopify | During a sync, when a variant's unit cost in Shopify differs from what the last sync saw, or the variant has no ledger entry yet. The entry is dated the sync day (store timezone). A sync never overwrites an entry you typed in for the same day. |
| Typed in | **Add a cost** on the ledger page. Saving the same variant and date again replaces the cost. |
| CSV | **Import CSV** on the ledger page. |

## Upgrading from 0.1.0 (backfill rule)

The upgrade migration (`drizzle/0002_v1_1.sql`) adds one ledger entry per variant that has a Shopify unit cost, dated the day of the upgrade, with that cost. Orders placed before that day keep the cost snapshot they were first synced with (rule 2), so no past profit changes when you upgrade. To correct older history, add entries with earlier dates: for example, a supplier price from 1 March applies to every order from 1 March on.

## CSV format

```csv
variant_id,sku,product,variant,effective_from,unit_cost
gid://shopify/ProductVariant/46000020,GRD-STL,Conical Burr Grinder,Steel,2026-06-06,52
gid://shopify/ProductVariant/46000020,GRD-STL,Conical Burr Grinder,Steel,2026-09-24,47.5
gid://shopify/ProductVariant/46000020,GRD-STL,Conical Burr Grinder,Steel,2026-12-02,
```

- Needs `variant_id` or `sku`, plus `effective_from` (`YYYY-MM-DD`) and `unit_cost`. `product` and `variant` are for you and are ignored.
- A row with a blank `unit_cost` is skipped. **Export CSV** gives every entry plus one blank row per variant dated today, so it works as a template: fill in the costs that changed and import it.
- A SKU shared by several variants updates all of them. Rows that match no variant are counted in the result message.
- Commas, semicolons or tabs as separators; a currency sign before the number is ignored. Up to 2 MB per import.
- Importing a row for a variant and date that already has an entry replaces the cost.
- Text cells in the export that start with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets do not run them as formulas.

## Variants without a cost

**Data health** lists variants that have no Shopify cost and no ledger entry, with their units sold in the last 30 days. They use the default COGS %. The *Missing COGS* alert ([digest.md](digest.md)) fires when such variants sold in the last 7 days.
