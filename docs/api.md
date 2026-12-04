# Read-only API, MCP server and spreadsheet link

Example responses below are from the demo store (`npm run demo`), shortened where marked with `…`.

OpenMargin serves its reports as JSON, as CSV for spreadsheets, and as an MCP server for AI assistants. All of it is read-only: a token can read reports but cannot change settings, connect stores, send messages or see credentials.

## Tokens

Create a token under **API & MCP** in the app. It looks like `om_` followed by 43 characters and is shown once; only its SHA-256 hash is stored. **Revoke** cuts it off immediately. The page shows when each token was last used.

Send it as a header:

```bash
curl -H "Authorization: Bearer $OPENMARGIN_TOKEN" "https://profit.example.com/api/v1/summary?range=30"
```

A signed-in browser can open the same URLs without a token. The public demo answers without one. Anything else gets `401`. Responses carry `Cache-Control: no-store`.

### Stores

A token reads one store, or every store its creator can see (**Can read** when you create it; "every store" is offered to the owner and to admins with access to all stores). Either way it never reads more than its creator can still see: take a store away from someone and their tokens lose it too; remove them, or make them an analyst, and their tokens stop working. Tokens from before 0.3.0 read store 1.

Pick the store with `?store=<id>` on any endpoint (MCP: the `store` argument). Without it, a token reads its own store (an all-stores token: the first it may read) and a signed-in browser reads the store picked in the sidebar. A store the token or person may not read answers `403`; a malformed id `400`.

### `GET /api/v1/stores`

```json
{ "default": 1, "stores": [{ "id": 1, "name": "Northbound Coffee Gear", "currency": "USD", "timezone": "America/New_York" }, { "id": 2, "name": "Fjord & Leaf Tea", "currency": "EUR", "timezone": "Europe/Berlin" }] }
```

## Endpoints

Every endpoint takes a range: `?range=7`, `30` or `90` (days ending today in the store's timezone, default 30), or `?from=YYYY-MM-DD&to=YYYY-MM-DD` (inclusive, at most two years). A bad range gets `400` with `{"error": "…"}`.

Money is in the store currency (`currency` in each response), rounded to cents. Ratios are plain numbers: `margin: 0.0575` is 5.75 %, `mer: 3.08` is 3.08×. Values that cannot be computed (division by zero) are `null`.

### `GET /api/v1/summary`

The store P&L for the range and the same-length period before it.

```json
{
  "range": { "from": "2026-11-26", "to": "2026-12-02", "days": 7 },
  "previousRange": { "from": "2026-11-19", "to": "2026-11-25" },
  "currency": "USD",
  "current": {
    "orders": 685, "units": 1364, "grossSales": 68472, "discounts": 13566.4, "refunds": 1825.75,
    "shippingRevenue": 3383, "taxes": 3980.87, "netRevenue": 56462.85, "shopifyTotalSales": 60311.38,
    "cogs": 23953.5, "grossProfit": 32509.35, "shippingCost": 5959.75, "paymentFees": 2245.08,
    "adSpend": 18345.03, "metaSpend": 16195.93, "contributionMargin": 5959.49, "fixedCosts": 2715.62,
    "netProfit": 3243.87, "margin": 0.0575, "mer": 3.0778, "breakEvenRoas": 2.3231, "aov": 80.15,
    "newCustomers": 372, "returningOrders": 313, "cac": 49.31, "ncRoas": 1.5346, "metaRoas": 4.2062
  },
  "previous": { "…": "same fields" },
  "change": { "netRevenue": 0.4828, "netProfit": 0.8969, "adSpend": 0.3371, "mer": 0.1089 }
}
```

`adSpend` is Meta plus manually entered channels; `metaSpend` and `metaRoas` are Meta only. `breakEvenRoas` is the break-even MER. `change` holds relative changes (0.48 = +48 %). The formulas are in the README.

### `GET /api/v1/daily`

```json
{ "range": {…}, "currency": "USD", "days": [
  { "date": "2026-11-26", "orders": 108, "grossSales": 10658, "discounts": 2293.75, "refunds": 299.4,
    "shippingRevenue": 549.45, "taxes": 606.47, "netRevenue": 8614.3, "cogs": 3709.3, "shippingCost": 925.7,
    "paymentFees": 337.91, "adSpend": 2777.86, "contributionMargin": 863.53, "fixedCosts": 387.95,
    "netProfit": 475.59, "newCustomers": 55 }
] }
```

### `GET /api/v1/daily.csv`

The same rows as CSV with a header line. It also accepts the token as `?token=`, because Google Sheets cannot send headers:

```
=IMPORTDATA("https://profit.example.com/api/v1/daily.csv?range=30&token=om_…&store=1")
```

Anyone with that link can read the daily P&L, so give the spreadsheet its own token and revoke it if the sheet is shared. Only this endpoint accepts `?token=`.

### `GET /api/v1/products`

Products (most profitable first, up to 100) with their variants:

```json
{ "range": {…}, "currency": "USD", "products": [
  { "id": "gid://shopify/Product/8100004", "title": "Single-Origin Sampler", "units": 898, "orders": 658,
    "netSales": 40676.7, "refunds": 246, "cogs": 16399.2, "grossProfit": 24031.5, "margin": 0.5944,
    "refundRate": 0.0066, "shippingAndFees": 5290.3, "contributionBeforeAds": 18741.2,
    "breakEvenRoas": 2.1573, "maxCpa": 28.48, "variants": [ { "…": "same fields" } ] }
] }
```

- `shippingAndFees`: each order's shipping, fulfilment and payment fee, split over its lines by line revenue.
- `contributionBeforeAds` = net sales − refunds − COGS − `shippingAndFees`.
- `breakEvenRoas` = (net sales − refunds) ÷ `contributionBeforeAds`: ads that sell this product below this ROAS lose money.
- `maxCpa` = `contributionBeforeAds` ÷ `orders`: the most one order containing the product can cost to acquire. Both are `null` when the product does not cover its costs.

### `GET /api/v1/campaigns`

`?level=campaign|adset|ad` (default `campaign`), `?channel=all|meta|google|tiktok|bing|pinterest|other` (default `all`).

```json
{ "range": {…}, "currency": "USD", "level": "campaign", "channel": "tiktok", "breakEvenRoas": 2.1018,
  "rows": [ { "id": "manual:tiktok", "name": "TikTok Ads (manual)", "channel": "tiktok", "parentId": null,
    "parentName": null, "spend": 2641.55, "impressions": 0, "clicks": 0, "purchases": 81,
    "purchaseValue": 3574.93, "ctr": null, "cpa": 32.61, "platformRoas": 1.3533, "cappedRoas": 1.0557,
    "estimatedProfit": -1314.78, "belowBreakEven": true } ] }
```

`platformRoas` is what the platform claims (for manual channels, the conversion value you entered ÷ spend). `cappedRoas` scales every channel's claims down so that together they never exceed the store's real net revenue; it is a proportional estimate, not attribution. Manual channels have one row per channel at every level.

### `GET /api/v1/cohorts`

Customer cohorts by first-order month. Takes no range.

```json
{ "currency": "USD", "asOf": "2026-12-02", "cohorts": [
  { "cohort": "2026-07", "customers": 892, "firstOrderValue": 89.05, "ltv30": 113.52, "ltv60": 124.96,
    "ltv90": 133.32, "repeatRate90": 0.3475, "cac": 40.84 }
] }
```

LTV windows are `null` until every customer in the cohort has had that many days.

### `GET /api/v1/profit-change`

Why net profit changed between the range and the period before it. See [the bridge](#the-profit-bridge).

```json
{ "range": {…}, "previousRange": {…}, "currency": "USD",
  "bridge": {
    "previous": { "netProfit": 7471.7, "cents": 747170 },
    "current": { "netProfit": 8920.4, "cents": 892040 },
    "change": { "value": 1448.7, "cents": 144870 },
    "steps": [ { "key": "volume", "label": "Orders (volume)", "value": 54657.95, "cents": 5465795, "previous": 1355, "current": 1888 }, … ]
  },
  "explanation": "Net profit rose by $1,448.70, from $7,471.70 to $8,920.40. Orders (volume) added $54,657.95; …" }
```

### `GET /api/v1/attribution`

Pixel attribution per channel and per campaign for the range. `model` = `first_click`, `last_click`, `last_non_direct` (default), `linear` or `position_based`; `lookback` = 1–90 days (default: the store's setting, 30). Every model's `channels[].revenue` adds up to `matchedRevenue` to the cent; orders the pixel did not see are in `unmatched`. See [pixel.md](pixel.md).

```json
{ "range": {…}, "currency": "USD", "model": "last_non_direct", "lookbackDays": 30,
  "orders": 1888, "matchedOrders": 1591, "matchRate": 0.84, "revenue": 172580.45, "matchedRevenue": 145173.6,
  "unmatched": { "orders": 297, "revenue": 27406.85 },
  "channels": [ { "channel": "meta", "channelName": "Meta ads", "orders": 749, "revenue": 67925.1, "spend": 51055.98, "roas": 1.3304, "contribution": 32751.2, "profit": -18304.78 }, … ],
  "campaigns": [ { "channel": "meta", "campaign": "Prospecting | Advantage+ Shopping", "orders": 281, "revenue": 26760.4, "spend": 20580.96, … }, … ],
  "metaComparison": [ { "campaignId": "120210000000001", "campaign": "Prospecting | Advantage+ Shopping", "spend": 20580.96, "metaReportedRevenue": 71531.17, "metaReportedRoas": 3.4756, "pixelOrders": 281, "pixelRevenue": 26760.4, "pixelRoas": 1.3002, "pixelProfit": -7382.1 }, … ],
  "lastEventAt": "2026-12-03T09:58:12.000Z" }
```

`orders` per row are credited orders (fractional under `linear` and `position_based`). `contribution` is credited revenue − COGS − shipping − payment fees; `profit` is contribution − spend, only where spend is known (channels with ad spend; Meta campaigns matched by `utm_campaign`).

### `GET /api/v1/attribution/journey`

`?order=` a Shopify order id (`6101001` or `gid://shopify/Order/6101001`) or name (`#1001`, URL-encoded `%231001`). The visits the pixel saw before the order, oldest first, with each model's revenue credit per visit:

```json
{ "orderId": "gid://shopify/Order/6109412", "currency": "USD", "lookbackDays": 30, "matched": true, "conversionAt": "…",
  "touchpoints": [ { "start": "…", "end": "…", "channel": "meta", "channelName": "Meta ads", "utmSource": "facebook", "utmMedium": "paid", "utmCampaign": "120210000000001", "utmContent": "12021000000000101", "referrerHost": null, "clickId": "fbclid", "landingPath": "/products/cold-brew-kit", "events": 4,
      "credit": { "first_click": 61.5, "last_click": 0, "last_non_direct": 0, "linear": 30.75, "position_based": 30.75 } }, … ] }
```

### `GET /api/v1/cost-rules`

The store's cost rules (shipping by country, weight band and carrier; packaging; pick fee; payment fee per gateway; sales-channel fee), its expenses, the simple settings used when no rule matches, imported per-order shipping costs and the last 30 days' orders that no rule matched. Amounts in the store currency. See [cost-rules.md](cost-rules.md).

```json
{ "currency": "USD", "precedence": "per-order imported shipping cost > matching rule (…) > simple settings",
  "rules": [ { "id": 3, "kind": "shipping", "name": "USPS Ground 2–5 kg", "priority": 100, "effectiveFrom": null, "effectiveTo": null, "countries": ["US"], "methods": ["USPS"], "channels": [], "gateways": [], "minKg": 2, "maxKg": 5, "fixed": 5.2, "perKg": 1.1, "perItem": 0, "percent": 0 }, … ],
  "expenses": [ { "id": 6, "name": "Meta ads agency (5% of Meta spend)", "kind": "ad_spend_pct", "percent": 5, "channel": "meta", "startDate": "2026-09-05", "endDate": null, … } ],
  "last30Days": { "orders": 1926, "unmatched": [ { "kind": "shipping", "orders": 38, "examples": ["#8719"] } ], "ordersWithoutWeight": 0, "ordersWithoutCountry": 0 } }
```

### `GET /api/v1/pnl`

`?month=YYYY-MM` (default: the last complete month). One month's P&L line by line, with tax collected and refunded per ship-to country. With `&format=plain`, `quickbooks` or `xero` it returns that CSV instead, and accepts the token as `?token=` like `daily.csv`. Columns: [cost-rules.md](cost-rules.md#monthly-pl-and-accounting-files).

```json
{ "month": "2026-11", "range": { "from": "2026-11-01", "to": "2026-11-30" }, "partial": false, "currency": "USD",
  "lines": [ { "section": "Revenue", "line": "Gross sales", "amount": 187558, "account": "sales" }, …, { "section": "Result", "line": "Net profit", "amount": 4060.88, "account": null } ],
  "netProfit": 4060.88, "taxByCountry": [ { "country": "US", "collected": 10730.74, "refunded": 355.87 }, … ] }
```
### `GET /api/v1/today`

The [Today](today.md) screen: `yesterday` (every cost line, net profit and `avg7NetProfit`), `todaySoFar`, `month` (`goal`, `monthToDate`, `elapsedDays`, `remainingDays`, `progress`, `runRate`, `neededPerDay`, `forecastGap`, `status`: `no-goal`, `reached`, `ahead`, `on-pace`, `behind` or `early`, and `text`, the sentence the page and digest print), `adsToday` (`adBudget`, `fixedPerDay`, `contributionRate`, `breakEvenMer`, `breakEvenRevenue`, `goalMer`, `goalRevenue`) and `issues` (at most three, `kind`, `message`, `href`). Takes no range: yesterday and today are the store's days.

```json
{ "currency": "USD", "today": "2026-12-11", "month": { "goal": 15000, "monthToDate": 4000, "runRate": 12000, "neededPerDay": 550, "status": "behind", "text": "Month to date $4,000.00 of $15,000.00 (27%), on pace for $12,000.00. Need $550.00 a day." }, "adsToday": { "adBudget": 1000, "breakEvenMer": 2.75, "goalMer": 4.13 } }
```

### `GET /api/v1/setup`

The [guided setup](setup.md)'s steps (`store`, `shopify`, `costs`, `meta`, `pixel`, `digest`), each with `status` (`done`, `skipped`, `attention`, `todo`) and its checks (`status` `pass`, `warn`, `fail` or `todo`, `detail`, `fix`), plus `score` (0–100), `minutesLeft` and `next`. From what is stored only: it never calls Shopify or Meta.

## Write-only ingest for the Google Ads Script

`POST /api/ingest/ads?k=omi_…` is not part of the read-only API: it takes daily campaign spend from the store's generated Google Ads Script, with a per-store write-only key, rate limits, a size limit and validation. See [google-tiktok.md](google-tiktok.md#the-ingest-address).

## The profit bridge

The change in net profit is split into eight effects that add up to it exactly:

| Effect | Formula |
|---|---|
| Orders (volume) | (orders now − orders before) × revenue per order before |
| Revenue per order | change in sales before refunds − volume effect (= orders now × change in revenue per order) |
| Refunds, COGS, shipping & fulfilment, payment fees, ad spend, fixed costs | −(now − before) for each |

"Sales before refunds" is net revenue + refunds (without tax). Everything is computed in integer cents, so `sum(steps[].cents) == change.cents` always holds (a unit test checks it on 2,000 random periods). `previous` and `current` on each step are the underlying figures: order counts, revenue per order, or the cost itself.

### Optional plain-language summary

On the **Why profit changed** page, **Explain in plain language** asks a model to narrate the bridge. It is off by default. Choose a provider below the button:

| Provider | Base URL | Notes |
|---|---|---|
| Ollama (local) | `http://127.0.0.1:11434` | Runs on your own machine or network; may use `http` and private addresses. Calls `POST /api/chat`. |
| OpenAI-compatible | `https://api.openai.com/v1` | Any server with `POST /chat/completions` (OpenAI, OpenRouter, Groq, a vLLM box behind HTTPS…). Must be public `https`. |
| Anthropic-compatible | `https://api.anthropic.com` | `POST /v1/messages`. Must be public `https`. |

Only the bridge is sent: the two date ranges, the currency, net profit before and after, and each effect with its before and after figure. No orders, customers, product or campaign names. API keys are stored encrypted with `APP_SECRET` and are removed from any error message. Requests time out after 60 seconds, follow no redirects, and never reach cloud metadata addresses. The demo shows a fixed example labelled as such and calls no model.

## MCP server

The same reports are available to AI assistants over the [Model Context Protocol](https://modelcontextprotocol.io). Tools (all read-only):

| Tool | Arguments | Returns |
|---|---|---|
| `list_stores` | none | `/api/v1/stores` |
| `get_profit_summary` | `range` or `from`/`to` | `/api/v1/summary` |
| `get_daily_pnl` | `range` or `from`/`to` | `/api/v1/daily` |
| `get_products` | range, `limit` (1–100, default 25) | `/api/v1/products` |
| `get_campaigns` | range, `level`, `channel` | `/api/v1/campaigns` |
| `explain_profit_change` | range | `/api/v1/profit-change` |
| `get_attribution` | range, `model`, `lookback` | `/api/v1/attribution` |
| `get_order_journey` | `order` | `/api/v1/attribution/journey` |
| `get_cost_rules` | none | `/api/v1/cost-rules` |
| `get_monthly_pnl` | `month` (`YYYY-MM`) | `/api/v1/pnl` |
| `get_today` | none | `/api/v1/today` |
| `get_setup_status` | none | `/api/v1/setup` |

Every tool except `list_stores` also takes `store` (a store id). Each tool returns its JSON as text and as `structuredContent`. Tool errors (for example a bad range) come back as results with `isError: true`, so the model can correct itself.

### Over HTTP

`POST /api/mcp` speaks MCP's streamable HTTP transport with JSON responses (no server-sent event stream; `GET` answers `405`). It needs `Authorization: Bearer om_…`. Browser requests from another origin are refused. For clients that support remote servers with headers:

```json
{ "mcpServers": { "openmargin": { "type": "http", "url": "https://profit.example.com/api/mcp",
  "headers": { "Authorization": "Bearer om_…" } } } }
```

### Over stdio (Claude Desktop, Cursor, …)

`bin/openmargin-mcp.mjs` is a small bridge with no dependencies: it forwards each message from stdin to your server's `/api/mcp` with your token and prints the answer. From a clone of the repository (Node.js 20.9+):

```bash
OPENMARGIN_URL=https://profit.example.com OPENMARGIN_TOKEN=om_… npx openmargin-mcp
```

In an MCP client's configuration:

```json
{ "mcpServers": { "openmargin": {
  "command": "node",
  "args": ["/path/to/openmargin/bin/openmargin-mcp.mjs"],
  "env": { "OPENMARGIN_URL": "https://profit.example.com", "OPENMARGIN_TOKEN": "om_…" } } } }
```

The package is not published to npm, so `npx openmargin-mcp` works inside the clone only; elsewhere use the `node …/bin/openmargin-mcp.mjs` form. The bridge stores nothing and talks only to `OPENMARGIN_URL`.
