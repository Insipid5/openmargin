# Cost rules, expenses and the monthly P&L

Costs the way you are actually charged, with the rule shown on every order. Open **Setup › Cost rules**.

## What a rule can cost

| Kind | Matches on | Amount | Line on the receipt |
|---|---|---|---|
| Shipping (carrier) | ship-to countries, weight band, carrier or shipping method name | fixed + per kg + per item | Shipping |
| Packaging | anything (usually every order) | fixed per order (+ per item) | Packaging |
| Pick fee | anything | per item (+ fixed per order) | Pick fee |
| Payment fee | payment gateway (`shopify_payments`, `paypal`, …) | % of the order total incl. tax and shipping + fixed | Payment fee |
| Sales channel fee | sales channel name (`TikTok`, `Amazon`, …) | % of the order's net revenue (ex tax) + fixed | Channel fee |

Every rule also has a name (printed on receipts), a priority (lower wins, default 100) and optional first and last days.

Conditions:

- **Countries**: two-letter codes, or the groups `EU`, `DACH`, `NORDICS`, `North America`. Empty: every country.
- **Weight band**: from (inclusive) and up to (not inclusive), in kg. An order without a weight only matches rules without a band.
- **Carrier or method**: the order's shipping method title or carrier contains the text, any case (`DHL` matches `DHL Express Worldwide`).
- **Channel**: the order's sales channel contains the text, any case.
- **Gateway**: exact gateway handle, any case.

All conditions of a rule must hold.

## Which cost wins (precedence)

For each kind, per order, in this order:

1. **Shipping only:** a shipping cost imported for that order (see below) wins over every rule.
2. Among the rules **in effect on the order day** whose conditions all match:
   lowest priority number → more conditions set (more specific) → later first day → lower rule number.
   The same rules in any order give the same answer.
3. No rule matched: the simple costs in **Costs & settings** (shipping rate per method, else the shipping the customer paid; fulfilment per order; fee per gateway, else the default fee). When rules of that kind exist on that day, the order is listed on **Data health** and **Cost rules** as "matched no rule", so it never silently costs zero.

A packaging or pick-fee rule replaces the simple fulfilment cost per order for the orders it matches (no double counting). A channel fee only applies when a rule matches.

Rules are never written onto orders. Every report works them out when it is opened, so saving, editing or deleting a rule changes every report at once, and a rule dated 1 December leaves November exactly as it was.

## Money maths

Rule amounts are stored and computed in integer cents. A percentage is applied once per line and rounded half away from zero (2.9 % of 33.33 = 96.657 → 0.97). Weight costs: per-kg cents × grams ÷ 1000, rounded once. Without any rule the numbers are exactly those of the simple settings, as before.

Example receipt line:

```
Shipping   −7.84
DHL EU 2–5 kg, DE, 2.40 kg, dhl-express: 5.20 + 1.10/kg × 2.40 kg → 7.84 (rule #3)
```

## Test a rule before saving

**Test this rule** adds the rule (or the edited version) to the store's rules and works out the last 30 days again. It shows how many orders it would decide, the change in net profit, the newest orders it matches with their cost now and with the rule, and the newest it does not match with the reason (country, weight, method, or "another rule wins"). Nothing is saved; it works for analysts and in the demo.

## Order details the rules use

The Shopify sync reads, per order: `totalWeight` (grams), `shippingAddress.countryCodeV2` (only the country code; no name, street or postcode), the creating app's name or `sourceName` (sales channel), and the first shipping line's `source` (carrier; `shopify` means a custom rate and is ignored).

- Shopify refuses the address to apps without protected customer data access to addresses. The sync then reads orders without the country, carries on, and Connections says so: request **Protected customer data access › Address** for the app in the Dev Dashboard, release, approve and reconnect. Until then country rules match no order.
- Orders synced before this version have none of these details. **Re-read order details** on Cost rules starts the Shopify sync over (365 days); every order is updated in place, nothing is added twice. Costs need no backfill of their own: they are always worked out from the rules.

## Imports (idempotent)

Re-importing a file never adds to an earlier import. Both imports have tests that import the same file twice and check that the totals do not change.

**Shipping rate table** (`/api/export/cost-rules` exports yours in the same format):

| Column | |
|---|---|
| `name` | required; printed on receipts |
| `countries` | codes or groups, separated by spaces or commas |
| `methods` | carrier or method names, separated by `|` or commas |
| `min_kg`, `max_kg` | weight band; empty is open |
| `fixed`, `per_kg`, `per_item` | amounts in the store currency; `7.40` or `"7,40"` |
| `priority`, `effective_from`, `effective_to` | optional |

Each row has a key (name, countries, methods, weight band, first day). Importing a row with the same key updates that rule's amounts, priority and last day; duplicate rows in one file count once.

**Shipping cost per order** (a 3PL or label invoice): columns `order` (`#1001`, `1001` or the Shopify order id) and `shipping_cost`. One amount per order: a second import replaces it. **Remove imported costs** lets the rules decide again.

**Expenses** come in through [Import & export](switch.md) (`/import`), from a Triple Whale expense list or any CSV with a name, amount and start date. Name, start date and type identify an entry, so re-importing updates amounts instead of adding entries, and **Undo** puts back what the last import replaced.

## Payment fee presets

**Add Shopify Payments rule** creates a gateway rule from Shopify's published online rates for standard domestic cards (shopify.com pricing pages, checked 4 Dec 2026):

| Country | Basic | Grow | Advanced |
|---|---|---|---|
| US (USD) | 2.9 % + 0.30 | 2.7 % + 0.30 | 2.5 % + 0.30 |
| GB (GBP) | 2 % + 0.25 | 1.7 % + 0.25 | 1.5 % + 0.25 |
| CA (CAD) | 2.8 % + 0.30 | 2.6 % + 0.30 | 2.4 % + 0.30 |
| AU (AUD) | 1.7 % + 0.30 | 1.55 % + 0.30 | 1.35 % + 0.30 |

Premium, international and in-person cards cost more. Your exact rates: Shopify admin › Settings › Payments › Shopify Payments › Manage › View payment rates. Edit the rule if yours differ.

## Expenses

Counted with fixed costs, on the days they apply:

- **Amount**: once (on the first day), every week, month or year. Monthly and yearly amounts are spread over the real days of that month or year, so a full month is exactly the amount and an expense ending on the 15th of a 30-day month costs half.
- **% of ad spend**: an agency or ad-management fee; each day's share follows that day's spend, of every channel or one.
- **% of net revenue**: royalties, revenue-based fees.

The single "monthly fixed costs" number in Costs & settings still counts too (spread as 12 equal months over 365 days).

## Monthly P&L and accounting files

**Reports › Monthly P&L** shows one month line by line: gross sales, shipping charged, tax inside prices, discounts, refunds, COGS, carrier, packaging, pick fees, payment fees, channel fees, ad spend per channel, each expense, net profit, and as memo the tax collected and refunded with a table per ship-to country. **Print or save as PDF** prints only the table.

Downloads (`/api/export/pnl?month=YYYY-MM&format=…`, or `/api/v1/pnl` with a token):

| `format` | Columns |
|---|---|
| `plain` | `Month, Section, Line, Amount, Currency` |
| `quickbooks` | `Journal No, Journal Date, Account Name, Debits, Credits, Description, Name, Currency Code` (QuickBooks Online: Settings › Import data › Journal entries) |
| `xero` | `*Narration, *Date, Description, *AccountCode, *TaxRate, *Amount, TrackingName1, TrackingOption1, TrackingName2, TrackingOption2` (Xero: Accounting › Manual journals › Import; debits positive, credits negative; `?taxRate=` sets the tax rate name, default `Tax Exempt`) |

The journal books the month's management P&L as one balanced entry: revenue credited, costs debited, and a clearing line that takes the difference (the net profit). Default accounts:

| Line | QuickBooks account name | Xero code |
|---|---|---|
| Gross sales, tax inside prices | Sales | 200 |
| Shipping charged | Shipping Income | 260 |
| Discounts | Discounts given | 200 |
| Refunds | Refunds | 200 |
| COGS | Cost of Goods Sold | 310 |
| Carrier, packaging, pick fees | Shipping, Freight & Delivery | 425 |
| Payment fees | Bank Charges & Fees | 404 |
| Channel fees | Commissions & fees | 404 |
| Ad spend | Advertising & Marketing | 400 |
| Expenses | Other Business Expenses | 429 |
| Balance (net profit) | OpenMargin Clearing | OMCLEAR |

Create the clearing account, or rename accounts in the file or on import to match your chart. If your books already record Shopify payouts or ad invoices, import only the lines you need, or use the plain table. Dates are ISO (`YYYY-MM-DD`, the month's last day, or today for the current month). The column layouts follow each product's import template as documented; they have not yet been imported into a live QuickBooks or Xero company, so check the first import.

## API and MCP

- `GET /api/v1/cost-rules`: rules, expenses, the simple settings, imported shipping costs and the last 30 days' unmatched orders. MCP tool `get_cost_rules`.
- `GET /api/v1/pnl?month=YYYY-MM` (default: the last complete month): the monthly P&L as JSON; `&format=plain|quickbooks|xero` returns the CSV and accepts `?token=` for spreadsheets. MCP tool `get_monthly_pnl`.

## Limits

- Shopify Payments fees and label costs are not read from Shopify (that needs live payouts to verify); fees are your rules.
- Shopify's `totalWeight` is the weight on the product variants; boxes are not included unless you add them to the products.
- The ship-to country needs protected customer data access to addresses (see above).
