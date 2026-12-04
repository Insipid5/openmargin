# Switching: import your data, export all of it

**Import & export** (`/import`) brings the costs, past ad spend and expenses you have in another tool into OpenMargin the same afternoon, and gives you everything back as files whenever you like.

## Import

1. **Choose a file.** CSV (comma, semicolon or tab separated, up to 2 MB and 20,000 rows). Save Excel files as CSV first. Title lines above the header (Google Ads downloads have two) are skipped.
2. **Detect.** The format is recognised from its headers and what it holds is picked: product costs, ad spend or expenses. You can change both.
3. **Map.** Every field shows the column it reads, with a sample value; change any of them. Options: the channel for rows without one, the currency of the amounts (another than the store's is converted at each day's ECB rate, like all ad spend), the date costs without a date apply from (empty: every past order), and whether dates like 03/04/2026 are day-first (read from the column when a day is above 12).
4. **Preview.** The first rows as they will be stored, read in your browser. Rejected rows are listed with the line and reason; nothing is guessed: an unknown channel, a SKU not in the store, an amount like "abc" or a date that is not one is skipped and listed.
5. **Check.** The server reads the file again with the same code and compares it with what is stored: how many entries are new, changed, unchanged or skipped. Nothing is written.
6. **Import.** Only new and changed values are written. Importing the same file again changes nothing (it says when it was imported before).
7. **Undo.** The latest import can be undone: everything it replaced is put back exactly, and the rows it added are removed. Undo again for the one before.

Amounts are read as spreadsheets in different countries write them: `€ 4,80`, `4,80 €`, `1.234,56`, `1,234.56`, `CHF 1'250.00`, `(12.00)`. Exact duplicate lines are dropped; rows for the same campaign and day (a report split by device or network) are added together; for costs, the last row for a variant and date wins.

### What goes where

| Import into | Fields | Stored as |
|---|---|---|
| Product costs (COGS) and their history | Variant ID or SKU, unit cost, optional from-date | Entries in the [dated COGS ledger](cogs-ledger.md), source `csv`. A SKU shared by several variants sets all of them. |
| Ad spend per day | Date, channel (or one for the file), spend, optional campaign and campaign ID, clicks, impressions, conversions, conversion value, currency | Each day and channel in the file replaces what is stored for it. With campaigns they show on the Ads page against break-even; the day totals count in ad spend, MER, CAC and net profit. Meta rows are skipped (Meta is synced). |
| Expenses | Name, amount, date or start, optional end, repeats (once, weekly, monthly, yearly; yes/true = monthly), type (fixed, % of revenue, % of ad spend), category | Entries in the cost rules' [expenses ledger](cost-rules.md#expenses): a fixed amount in its currency, or a percentage for the % types (of all channels' ad spend). A line is the same expense as an existing entry when name (case ignored), start date and type match, including entries typed in by hand: a changed amount or end date updates that entry, an unchanged one is left alone, so the same file twice changes nothing. Two lines for one expense in a file: the later wins. The category is shown in the preview but not stored. |

### Recognised formats

| Format | Into | Status | Columns read (documented by the vendor) |
|---|---|---|---|
| OpenMargin COGS ledger export | Product costs | tested (round trip) | `variant_id`, `sku`, `effective_from`, `unit_cost` |
| OpenMargin ad spend export (`ad_spend.csv`, `ad_campaign_spend.csv`) | Ad spend | tested (round trip) | `date`, `channel`, `campaign_id`, `campaign_name`, `spend`, `clicks`, `impressions`, `conversions`, `conversion_value` |
| Shopify product export | Product costs | beta | `Variant SKU` (or `SKU`), `Cost per item`; matched by SKU, the export has no variant ID ([Shopify](https://help.shopify.com/en/manual/products/import-export/using-csv)) |
| Triple Whale ads table | Ad spend | beta | `event_date`, `channel`, `campaign_id`, `campaign_name`, `spend`, `clicks`, `impressions`, `conversions`, `conversion_value`, `currency` ([Triple Whale](https://triplewhale.readme.io/docs/ads-table)) |
| Triple Whale custom expenses | Expenses | beta | Title, Cost, Type, Start date, End date, Recurring ([Triple Whale](https://kb.triplewhale.com/en/articles/6119764-setting-up-your-expenses-in-triple-whale)); Triple Whale documents these as app fields, not a file |
| Lifetimely product costs | Product costs | beta | `SKU`, `product_cost` (`shipping_cost` is per order and not imported) ([Lifetimely](https://help.useamp.com/article/694-can-i-manually-import-my-product-costs-into-lifetimely)) |
| BeProfit bulk-update file | Product costs | beta | `cogs_price` with variant ID or SKU (`handling_cost` not imported) ([BeProfit](https://help.runviably.com/beprofit/bulk-update-product-costs/cogs-beprofit-help-center)) |
| TrueProfit COGS export (Version 2) | Product costs | beta | `Variant_Id`, `Cost per unit`; export the Worldwide zone; bundle rows and blank costs are skipped ([TrueProfit](https://helpdesk.trueprofit.io/en/articles/18487819-version-2-export-and-import-cogs-in-bulk-with-a-csv-file)) |
| TrueProfit COGS export (Version 1) | Product costs | beta | `COGS`, `Handling fee`, SKU or variant ID; older files from TrueProfit's Version 1 Cost of Goods page ([TrueProfit help center](https://helpdesk.trueprofit.io/en/collections/12820636-product-cost-cogs)) |
| Google Ads campaign report | Ad spend (Google) | beta | Day, Campaign, Campaign ID, Cost, Clicks, Impr., Conversions, Conv. value, Currency code |
| TikTok Ads Manager report | Ad spend (TikTok) | beta | By Day, Campaign name, Campaign ID, Cost, Clicks, Impressions, Conversions, Total complete payment, Currency |
| Microsoft Advertising report | Ad spend (Microsoft) | beta | TimePeriod, CampaignName, CampaignId, Spend, Clicks, Impressions, Conversions, Revenue, CurrencyCode |
| Pinterest Ads report | Ad spend (Pinterest) | beta | Date, Campaign name, Campaign ID, Spend in account currency, Pin clicks, Impressions, Total conversions |

**Beta** means the format is built from the vendor's documented column names, not from a real exported file: no sample files from Shopify, Triple Whale, Lifetimely, BeProfit, TrueProfit or the ad platforms were available. The preview shows exactly what is read, and the column mapper covers any difference. If a file of yours is read wrong, please open an issue with its header row.

## Export everything

**Download all data (ZIP)** (`/api/export/all`, signed-in browser) returns one ZIP for the current store:

- one CSV per table: products, variants, cogs_ledger, orders, order_lines, refunds, customers (pseudonymous IDs), meta_ad_insights, ad_spend, ad_campaign_spend, alert_rules, sync_runs, import_batches;
- `settings.json`: cost settings and preferences (goal, start page);
- `daily_pnl.csv`: the daily P&L of the last two years as OpenMargin computes it;
- `openmargin-export.json`: all of the above in one JSON file;
- `README.txt`.

Credentials are not included: Shopify and Meta tokens, digest destinations, API token hashes, the pixel key and the Google Ads Script key. The COGS ledger and ad spend files re-import into any OpenMargin install with the OpenMargin presets; orders, refunds and Meta spend come back by connecting Shopify and Meta again.

## Code

`src/lib/switch/parse.ts` (delimiters, amounts, dates), `src/lib/switch/presets.ts` (targets and formats), `src/lib/switch/mapping.ts` (detection, mapping, dedupe), `src/lib/switch/apply.ts` (check, import, undo), `src/lib/switch/export.ts` and `src/lib/zip.ts`. Tests: `tests/v05-switch.test.ts` with one fixture per format in `tests/fixtures/switch`, and `e2e/v05-*.spec.ts`.
