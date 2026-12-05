<a href="https://insipid5.github.io/openmargin/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
    <img alt="OpenMargin: know your true profit, every day. The open-source alternative to Triple Whale." src="docs/images/banner-light.png" width="100%">
  </picture>
</a>

<h3 align="center">The open-source alternative to Triple Whale. Know your true profit, every day.</h3>

<p align="center">
  A self-hosted profit dashboard for Shopify stores that run ads.<br>
  Net profit per day after cost of goods, shipping, payment fees, ad spend and fixed costs, printed like a receipt.
  <br>
  <br>
  <b><a href="https://insipid5.github.io/openmargin/">Website</a></b> ·
  <b><a href="https://openmargin-demo-production.up.railway.app">Live demo</a></b> ·
  <b><a href="#install">Install</a></b> ·
  <b><a href="#connecting-shopify-and-meta">Connect guide</a></b> ·
  <b><a href="docs/api.md">API &amp; MCP</a></b> ·
  <b><a href="https://github.com/Insipid5/openmargin/issues">Issues</a></b>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-1D3CE6" alt="License: AGPL-3.0"></a>
  <a href="https://github.com/Insipid5/openmargin/actions/workflows/ci.yml"><img src="https://github.com/Insipid5/openmargin/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/Insipid5/openmargin/stargazers"><img src="https://img.shields.io/github/stars/Insipid5/openmargin?color=1D3CE6" alt="GitHub stars"></a>
</p>

<img src="docs/images/demo.gif" alt="The demo store: the Overview receipt prints, the day's first loss-making order opens as a receipt with a LOSS stamp, the profit change is split line by line, then the theme picker switches from Till to Halo to Meter and back" width="100%">

Try it in the browser with the [live demo](https://openmargin-demo-production.up.railway.app) (a read-only generated store), or locally with Node.js 20.9+ and no API keys:

```bash
git clone https://github.com/Insipid5/openmargin.git && cd openmargin
npm install
npm run demo    # then open http://127.0.0.1:3000
```

## What is OpenMargin?

OpenMargin is a free, open-source profit dashboard for Shopify stores that run ads. It pulls your orders, refunds and product costs from Shopify and your ad spend from Meta, adds Google, TikTok, Microsoft and Pinterest spend, subtracts cost of goods, shipping, payment fees and fixed costs, and shows what you kept each day, down to every order.

It is one Next.js app with its own database, on your own server with your own API keys. Your numbers never leave it.

## Why stores choose OpenMargin

- **Costs the way you are actually billed.** Shipping by country, weight and carrier, packaging, pick-and-pack, payment fees per gateway, sales-channel commissions, agency fees as a % of ad spend, recurring expenses. Every rule is dated, and every order receipt names the rule behind each cost. Two stores with the same revenue and ad spend can keep very different profit; this is where that shows.
- **Every number explains itself.** Each headline figure has its formula one click away, every order opens as a receipt from gross sales to profit, and Shopify's own totals sit next to net revenue so you can reconcile any day.
- **You own the data.** Orders, costs and ad spend live in your database (Postgres or the embedded one). Export everything as one ZIP whenever you like. No telemetry.
- **A price that does not grow with your revenue.** Self-host for free, every feature included, no contract. Going from $50k to $500k a month costs you nothing extra.
- **Ready for your accountant.** A monthly P&L with tax per country, as PDF, CSV or a balanced journal in QuickBooks Online and Xero import layouts.
- **Try it next to your current tool.** The [Side-by-side check](#trust-the-numbers-before-you-switch) compares OpenMargin with Triple Whale, Lifetimely, TrueProfit, BeProfit, Shopify's reports or your spreadsheet, day by day, and tells you why any number differs.

## Trust the numbers before you switch

A dashboard is only useful if its profit is right. OpenMargin is built so you can prove that for your own store in an afternoon, and keep proving it while you run it next to the tool you use today.

**Side-by-side check** (`/side-by-side`): five live checks on your synced data, and a day-by-day comparison with a daily export from your current tool.

| Check | What OpenMargin does |
|---|---|
| Revenue matches Shopify | Net revenue + tax against Shopify's own order totals every day, to the cent; days that differ are listed with the orders behind them. |
| Every variant has a cost | A dated COGS ledger: each order uses the cost valid on its order day, so a cost change never rewrites last month. Variants without a cost are listed. |
| Shipping and fees follow your rules | Shopify Payments fees are the ones Shopify charged. Each order is matched to a shipping, payment and channel rule; orders no rule matched are listed instead of costing zero. Import your carrier's per-order file to use the billed amounts. |
| Ad spend is complete | Meta is stored per day and ad, so a re-sync never counts spend twice; imported reports replace each day and channel. A steady ratio against your other tool is flagged as a currency difference, double spend as an account counted twice. |
| Profit matches your records | Upload a daily CSV from Triple Whale, Lifetimely, TrueProfit, BeProfit, Shopify's sales report or your own sheet. Columns are matched by name; each line gets matching days, totals and the likely reason for any difference (tax or shipping included on one side, refunds on another day, a time-zone shift, a missing channel, a currency). |

**How the hard cases are handled**

- **Refunds** count on the day they are issued, like Shopify's reports, with their tax taken out.
- **Currency**: ad spend in another currency is converted at each day's European Central Bank rate; the original amount and the rate are kept on every row.
- **VAT-inclusive prices** (EU, UK, Australia) have their tax taken out of revenue.
- **Attribution never touches profit.** Net profit uses store revenue and total ad spend only, so two platforms claiming the same order cannot inflate it. Campaign ROAS is shown both as the platform reports it and capped at what the store actually took.

**Tested at scale.** A generated store of 120,000 orders over a year (2,000 variants, refunds days after the order, discounts, tax, a Pacific time zone and repeat customers) goes through the real Shopify client and sync, and every day of OpenMargin's orders, gross sales, discounts, refunds, shipping, tax and net revenue matches the generator's totals to the cent ([tests/scale.test.ts](tests/scale.test.ts)). The Shopify sync has also run against a live Shopify development store, with net revenue matching Shopify to the cent.

## Features

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img alt="Overview of the demo store: the true profit receipt for the last 30 days with every cost line down to net profit, the daily profit and ad spend chart, and tiles for net revenue, AOV, MER, break-even MER, contribution margin, new customers, CAC and new-customer ROAS" src="docs/images/overview-light.png" width="100%">
</picture>

- **Net profit per day**: net revenue minus cost of goods, shipping and fulfilment, payment fees, ad spend and fixed costs, as a receipt, a daily chart and a revenue-to-profit waterfall. Ranges of 7, 30, 90 days or custom, compared with the period before.
- **MER and break-even MER**: store revenue ÷ total ad spend (2.84× means $2.84 of revenue per $1 of ads), next to what Meta reports, the MER at which ads pay for themselves, and the higher MER that also covers fixed costs.
- **CAC and new-customer ROAS**: ad spend per first-time customer, and first-order revenue ÷ ad spend.
- **Meta campaigns against break-even**: campaigns, ad sets and ads with spend, purchases, CPA, CTR, Meta-reported ROAS and ROAS capped at your real store revenue, flagged when they are below break-even.
- **Pixel attribution**: a Shopify custom pixel generated per store (copy, paste into Customer events) records visits, UTM tags, ad click ids and referrers, with consent checked through Shopify's Customer Privacy API and no emails, phones or IP addresses stored. Orders are joined to their journeys and credited per channel and campaign under first click, last click, last non-direct, linear or position-based (40/20/40) with a lookback you choose, split in whole cents. ROAS and profit after ads per channel, pixel revenue next to Meta-reported per campaign, a journey timeline on every order, and warnings when events stop or the match rate drops. See [docs/pixel.md](docs/pixel.md).
- **Daily digest and alerts**: yesterday's net profit as a plain-text receipt (every cost line, vs the 7-day average, best and worst product, the losing campaign) to email, Slack, Discord or Telegram, plus alerts for profit under a line, MER below break-even, an ad spend spike, a failing sync and products without a cost. Sent from the existing cron call; **Send test** sends one now. See [docs/digest.md](docs/digest.md).
- **Side-by-side check**: five live trust checks and a day-by-day comparison with your current tool's export, with the reason for every difference. See [Trust the numbers](#trust-the-numbers-before-you-switch).
- **Data health and per-order receipts**: products without a cost, failed or stale syncs, days where Shopify's own order totals differ from net revenue + tax (with the difference and the orders behind it), and Meta spend on days without orders. Every order opens a receipt with each step from gross sales to profit and the rule behind each number.
- **Break-even ROAS and max CPA per product**: units, net sales, refunds, refund rate, COGS, gross profit and margin per product and variant, plus the ROAS at which ads for that product break even and the most one order of it can cost to acquire, from the product's own margin after COGS, shipping and fees.
- **Today, one screen for busy days**: what you kept yesterday against the 7-day average, the month to date against a monthly profit goal you set, a run-rate forecast, the profit each remaining day needs, the MER today's ads need to break even and to stay on pace, and the top three things that need you. Optional start page; the goal line is in the daily digest. See [docs/today.md](docs/today.md).
- **Guided setup with live checks**: six steps from an empty install to a number you can check (store, Shopify, costs, Meta, pixel, digest), each checked: credentials work, scopes granted (with `read_all_orders`), orders synced, products without a cost, yesterday's revenue against Shopify's totals, pixel events arriving. A progress score, saved between visits, about 14 minutes. See [docs/setup.md](docs/setup.md).
- **Import from the tool you are leaving, export everything**: a column-mapping CSV importer (detect, map, preview, check, import, undo; importing the same file twice changes nothing) for product costs and their history, past ad spend and expenses, with formats for Shopify's product export, Triple Whale, Lifetimely, BeProfit, TrueProfit and the ad platforms' reports (beta). One ZIP of every table as CSV plus JSON, so you are never locked in. See [docs/switch.md](docs/switch.md).
- **Ad spend from any channel**: daily spend for Google, TikTok, Microsoft (Bing), Pinterest or other channels, with optional conversions and value. Google Ads spend per campaign arrives daily from a script you paste into your own Google Ads account (beta; no developer token or approval needed); TikTok, Microsoft and Pinterest report files are recognised on import (beta); or type a day in. It counts in ad spend, MER, CAC and net profit, and shows next to Meta on the Ads page with a channel filter. See [docs/google-tiktok.md](docs/google-tiktok.md).
- **Dated COGS ledger**: a unit cost per variant with the date it applies from, typed in or imported and exported as CSV. Each order uses the cost valid on its order day; a cost change in Shopify becomes a new dated entry at the next sync. Older orders keep the cost they were first synced with. See [docs/cogs-ledger.md](docs/cogs-ledger.md).
- **Why profit changed**: the change in net profit against the previous period split into orders, revenue per order, refunds, COGS, shipping, fees, ad spend and fixed costs, adding up to the cent. An optional plain-language summary comes from a local Ollama model or an OpenAI- or Anthropic-compatible endpoint with your key; it is off by default and only sends those totals.
- **Read-only API and MCP server**: hashed, revocable read-only tokens for JSON endpoints (summary, daily, products, campaigns, cohorts, profit change, attribution, order journeys, cost rules, monthly P&L, Today, setup checks), an MCP server over HTTP and stdio with twelve tools for Claude and other assistants, and a CSV link for Google Sheets' `IMPORTDATA`. See [docs/api.md](docs/api.md).
- **Customer cohorts**: revenue per customer 30, 60 and 90 days after the first order, by first-order month, with repeat rate, CAC per month and gross-margin LTV:CAC.
- **Costs the way you are actually charged**: shipping by ship-to country, weight band and carrier (typed in or imported as a rate table), packaging per order, a pick fee per item, payment fees as Shopify Payments actually charged them (read from each order's transactions; other gateways use a fee per gateway, with Shopify Payments presets for the US, UK, Canada and Australia), a commission per sales channel (TikTok Shop, marketplaces), and dated expenses: one-off, weekly, monthly or yearly, an agency's % of ad spend or a % of revenue. Rules have start and end dates and a fixed precedence, money is worked out in cents, and every order receipt names the rule behind each cost ("Shipping: DHL EU 2–5 kg, DE, 2.40 kg → 7.84, rule #3"). **Test this rule** shows what a rule changes on the last 30 days before you save it; orders no rule matched are listed on Data health instead of costing zero. Re-importing a rate table or a per-order shipping cost file never doubles a cost. Ship-to countries need Shopify's protected customer data access to addresses. See [docs/cost-rules.md](docs/cost-rules.md).
- **Monthly P&L for the accountant**: one month line by line, with tax collected per ship-to country, printable as PDF and downloadable as a plain CSV or as a balanced journal in QuickBooks Online and Xero import layouts (beta).
- **Daily P&L as CSV**: every cost line per day, for your accountant or your own spreadsheet.
- **Three themes, light and dark**: Till, Halo and Meter; see [Pick your theme](#pick-your-theme).
- **Installable on a phone**: a web app manifest and icons, so the dashboard can be added to the home screen.
- **VAT-inclusive stores**: tax inside prices is taken out of revenue, so EU, UK, Swiss and Australian stores are not overstated.
- **Several stores in one install**: each store has its own Shopify and Meta connections, costs, COGS ledger, digest and API tokens; switch between them in the sidebar. **All stores** on the Overview adds them up in one reporting currency, converted at rates you type in or fetch daily from the European Central Bank, and says which rates it used. See [docs/multi-store.md](docs/multi-store.md).
- **Team logins**: accounts for an owner, admins and read-only analysts, with access per store, single-use invitation links, optional two-factor sign-in (TOTP, with recovery codes), sign-out everywhere and an audit log of sign-ins and changes. See [docs/teams.md](docs/teams.md).
- **Demo mode**: `npm run demo` starts two generated stores (a US coffee store and a small EU tea store in EUR); no API keys needed.

<table>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/today-dark.png"><img src="docs/images/today-light.png" alt="Today screen of the demo store: yesterday's kept profit against the 7-day average, the month to date against a monthly profit goal with the profit needed per day, break-even MER and the MER needed for the goal, and the things that need attention"></picture><p align="center"><b>Today: yesterday, the month and the goal</b></p></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/setup-dark.png"><img src="docs/images/setup-light.png" alt="Guided setup: six steps from an empty install to a checked profit number, each checked live, with a setup score"></picture><p align="center"><b>Guided setup in six checked steps</b></p></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/cost-rules-dark.png"><img src="docs/images/cost-rules-light.png" alt="Cost rules: shipping by country, weight and carrier, with the orders that matched no rule and a form to test a new rule before saving it"></picture><p align="center"><b>Cost rules the way you are billed</b></p></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/import-dark.png"><img src="docs/images/import-light.png" alt="Import and export: a CSV importer that recognises exports from Shopify, Triple Whale, Lifetimely, BeProfit, TrueProfit and the ad platforms, and one ZIP of every table"></picture><p align="center"><b>Import from the tool you are leaving</b></p></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/order-receipt-dark.png"><img src="docs/images/order-receipt-light.png" alt="Receipt for the demo's first order that lost money today: gross sales, a large discount, cost of goods, shipping and fulfilment, payment fee and its share of the day's ad spend, ending in a loss with a red LOSS stamp"></picture><p align="center"><b>Every order as a receipt</b></p></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/profit-change-dark.png"><img src="docs/images/profit-change-light.png" alt="Why profit changed: the change in net profit against the previous 30 days, split into orders, revenue per order, refunds, cost of goods, shipping, fees, ad spend and fixed costs, adding up to the cent"></picture><p align="center"><b>Why profit changed</b></p></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/products-dark.png"><img src="docs/images/products-light.png" alt="Profit by product with units, net sales, refunds, cost of goods, gross profit, margin, break-even ROAS and max CPA"></picture><p align="center"><b>Break-even ROAS and max CPA per product</b></p></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/ads-dark.png"><img src="docs/images/ads-light.png" alt="Ads page: return on ad spend by campaign against the break-even line for Meta, Google and TikTok spend, with a LOSING stamp on the campaigns below it"></picture><p align="center"><b>Campaigns from every channel against break-even</b></p></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/attribution-dark.png"><img src="docs/images/attribution-light.png" alt="Attribution page of the demo store: revenue, ROAS and profit after ads per channel and campaign from the store's own pixel, under the chosen attribution model, with the match rate"></picture><p align="center"><b>Pixel attribution per channel and campaign</b></p></td>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/all-stores-dark.png"><img src="docs/images/all-stores-light.png" alt="All stores view: a US store in dollars and an EU store in euros added up in one reporting currency, with the rate used and a by-store table"></picture><p align="center"><b>Several stores, one reporting currency</b></p></td>
  </tr>
  <tr>
    <td width="50%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/digest-dark.png"><img src="docs/images/digest-light.png" alt="Digest and alerts: yesterday's profit printed as a plain-text slip, with the alert rules and channels next to it"></picture><p align="center"><b>The daily digest slip</b></p></td>
    <td width="50%" align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/mobile-dark.png"><img src="docs/images/mobile-light.png" alt="The overview on a phone, 390 pixels wide, with the true profit receipt" width="240"></picture><p align="center"><b>On a phone</b></p></td>
  </tr>
</table>

## Pick your theme

Three looks for the same numbers, each in light and dark. Pick one per browser in **Costs &amp; settings › Appearance**, or set it for the whole install with `DEFAULT_THEME`.

<table>
  <tr>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png"><img src="docs/images/overview-light.png" alt="Till theme: the overview as a thermal receipt on Klein blue"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/theme-halo-dark.png"><img src="docs/images/theme-halo-light.png" alt="Halo theme: frosted glass with a profit ring where every cost carves a grey slice"></picture></td>
    <td width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/theme-meter-dark.png"><img src="docs/images/theme-meter-light.png" alt="Meter theme: an aluminium instrument with a dot-matrix profit readout and a needle for MER"></picture></td>
  </tr>
  <tr>
    <td><b>Till</b> (default): thermal receipts on Klein blue. Every day closes with a printed slip; red stamps only for losses.</td>
    <td><b>Halo</b>: frosted glass. Revenue is a full ring; every cost carves a grey slice and the arc left is your profit.</td>
    <td><b>Meter</b>: an aluminium instrument. A dot-matrix profit readout, a needle for MER against break-even, faders for products.</td>
  </tr>
</table>

## How it compares

OpenMargin focuses on one question, how much your store actually kept, and answers it in more detail than the subscription tools, at no cost per order.

| | **OpenMargin** | Triple Whale | Lifetimely | TrueProfit | BeProfit | Polar Analytics |
|:---|:---:|:---:|:---:|:---:|:---:|:---:|
| Starting price | **Free** (self-host) | Free plan; paid from about $219/mo | Free to 50 orders/mo; $49/mo | $35/mo | Free to 150 orders/mo; about $29/mo | About $750/mo |
| Price grows with | Nothing | Annual GMV | Orders | Orders ($0.07–0.30 per extra order) | Orders ($0.30 per extra order) | Online GMV |
| At 3,000 orders a month <sup>a</sup> | **$0** + your server | Quote, by GMV | $149/mo | $200/mo | about $539/mo | from about $750/mo |
| Contract | None | 12 months on paid plans | Monthly | Monthly | Monthly or yearly | Annual discounts |
| Open source, self-hosted, your own database | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Shipping by country, weight and carrier, each order naming its rule | ✅ Dated rules + receipts | Shipping profiles | Not listed | Weight-based shipping | Carrier-billed vs charged | Not listed |
| Monthly P&L as a QuickBooks / Xero journal | ✅ | Not listed | Not listed | Not listed | Not listed | Not listed |
| Side-by-side check against your current tool | ✅ | Not listed | Not listed | Not listed | Not listed | Not listed |
| MCP server for AI assistants | ✅ Included | Paid plans | Paid plans | ✅ | ✅ Claude / ChatGPT | ✅ |
| AI on a local model, nothing sent out | ✅ Ollama | Hosted only | Hosted only | Hosted only | Hosted only | Hosted only |
| Several stores | ✅ One install, one currency view | ✅ Paid plans | Not listed | Each store its own plan | ✅ Multi-store reports | Not listed |

<sup>a</sup> From each vendor's published list prices, checked 5 Dec 2026: [Lifetimely pricing](https://useamp.com/pricing) (M plan, up to 3,000 orders), [TrueProfit pricing](https://trueprofit.io/pricing) (Enterprise, 3,500 orders included), [BeProfit on the Shopify App Store](https://apps.shopify.com/beprofit-profit-tracker) (Scale, 1,700 orders included + 1,300 × $0.30; prices shown in EUR there, converted at the listing's rate), [Polar Analytics on the Shopify App Store](https://apps.shopify.com/polar-analytics) (Core plan, "from", by GMV), Triple Whale from [a third-party pricing snapshot](https://venon.io/blog/triple-whale-pricing) (its [pricing page](https://www.triplewhale.com/pricing) lists no prices). Taxes and add-ons not included; ask each vendor for a quote. Feature rows are from each vendor's pricing page and app listing on the same day; "Not listed" means we did not find it there, not that it cannot be done. Detailed pages: [vs Triple Whale](docs/compare/triple-whale.md) · [vs Lifetimely](docs/compare/lifetimely.md) · [vs TrueProfit](docs/compare/trueprofit.md) · [vs BeProfit](docs/compare/beprofit.md) · [vs Polar Analytics](docs/compare/polar-analytics.md).

## OpenMargin vs Triple Whale

<!-- compare:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/compare-dark.png"><img src="docs/images/compare-light.png" alt="OpenMargin vs Triple Whale, 28 lines printed as a receipt: OpenMargin ahead on 9 (price, contract, price not tied to revenue, open source, self-hosting, own database, QuickBooks and Xero journals, Discord and Telegram reports, local AI), even on 13, Triple Whale ahead on 6 (ad platforms, pixel, campaign profit, creative analytics, AI analyst, phone app). The same table follows as text." width="800"></picture>

| Feature | **OpenMargin** | Triple Whale |
|:---|:---:|:---:|
| **Money & ownership** | | |
| Price <sup>1</sup> | Free to self-host | Free plan; paid from about $219/mo |
| Commitment on paid plans <sup>2</sup> | None | 12-month subscription |
| Price stays the same as your revenue grows <sup>3</sup> | ✅ Self-host is free | ❌ Set by annual GMV |
| Source code you can read and change | ✅ AGPL-3.0 | ❌ Closed |
| Runs on your own server, no telemetry <sup>4</sup> | ✅ Your server | ❌ Hosted only |
| Raw data in a database you own <sup>5</sup> | ✅ Your Postgres | ◐ Warehouse add-on |
| **Profit truth** | | |
| True profit after COGS, shipping, fees, ad spend and fixed costs | ✅ Daily receipt | ✅ |
| Profit by product | ✅ | ✅ |
| MER (blended ROAS) and CAC | ✅ | ✅ |
| Customer cohorts and LTV <sup>6</sup> | ✅ 30/60/90 days | ✅ |
| Shipping cost by country, weight and method <sup>7</sup> | ✅ Rules + rate table | ✅ Shipping profiles |
| Recurring expenses and agency fees as % of ad spend <sup>8</sup> | ✅ Dated ledger | ✅ Custom expenses |
| Monthly P&L as a QuickBooks or Xero journal <sup>9</sup> | ✅ CSV journal files | Not listed |
| Daily pacing against a goal <sup>10</sup> | ✅ Today + profit goal | ✅ Moby pacing |
| **Ads & attribution** | | |
| Ad platforms synced <sup>11</sup> | Meta; Google by script and others by report file (beta) | 16 ad platforms |
| Pixel-based multi-touch attribution <sup>12</sup> | ◐ New, 5 models | ✅ Mature pixel |
| Profit per Meta campaign <sup>13</sup> | ◐ Estimate + pixel | ✅ |
| Creative analytics <sup>14</sup> | ❌ | ✅ |
| **Data access & AI** | | |
| Daily profit report by email or Slack <sup>15</sup> | ✅ Plain-text receipt | ✅ |
| Daily profit report in Discord or Telegram <sup>16</sup> | ✅ | Not listed |
| Read-only API and Google Sheets export <sup>17</sup> | ✅ API + CSV link | ✅ API + Sheets |
| Move in from another tool, take everything out <sup>18</sup> | ✅ Import + ZIP export | ✅ Enterprise migration |
| MCP server for AI agents <sup>19</sup> | ✅ Included | ✅ Paid plans |
| AI analyst that chats and takes actions <sup>20</sup> | ◐ Explains changes | ✅ Moby |
| AI on a local model, nothing sent out <sup>21</sup> | ✅ Ollama | ❌ Hosted only |
| **Team & stores** | | |
| Several stores in one install <sup>22</sup> | ✅ One-currency view | ✅ Paid plans |
| Team logins with roles <sup>23</sup> | ✅ Roles + 2FA | ✅ Unlimited on paid |
| Phone app <sup>24</sup> | Web app fits a phone | iOS and Android |

<sup>1</sup> Triple Whale publishes no prices on its [pricing page](https://www.triplewhale.com/pricing). About $219/month for the paid Foundation plan under $250K yearly revenue is from [a third-party pricing snapshot](https://venon.io/blog/triple-whale-pricing) (July 2026, citing Triple Whale's Shopify listing), checked Dec 2026; ask Triple Whale for a current quote. A hosted OpenMargin Cloud starts at $19/month ([Founding member](https://buy.polar.sh/polar_cl_uMpXJ9VDrkPUrjHrtXHNPGO3Sm9zvL562GZ8q4UhAdG)); self-hosting stays free with every feature.  
<sup>2</sup> Per Triple Whale's [pricing page](https://www.triplewhale.com/pricing) (checked 4 Dec 2026): paid plans are 12-month subscriptions, billed monthly or yearly. The free plan has no commitment.  
<sup>3</sup> Triple Whale's [pricing page](https://www.triplewhale.com/pricing) (checked 4 Dec 2026): "All prices are based on a combination of your brand's annual GMV and the package you choose."  
<sup>4</sup> OpenMargin only calls the Shopify and Meta APIs you connect, the ECB's public rate file when currencies differ, and an AI endpoint only if you set one. Triple Whale is a hosted service; its [pricing page](https://www.triplewhale.com/pricing) lists no self-hosted option (checked 4 Dec 2026).  
<sup>5</sup> OpenMargin keeps everything in your own Postgres (or the embedded PGlite). Triple Whale's [pricing page](https://www.triplewhale.com/pricing) lists Data Warehouse Sync as a "Talk to sales" add-on (checked 4 Dec 2026).  
<sup>6</sup> OpenMargin: revenue per customer 30, 60 and 90 days after the first order, by first-order month, with repeat rate and CAC. Triple Whale's [pricing page](https://www.triplewhale.com/pricing) lists Cohort Analysis: "Track customer retention and LTV over time" (checked 4 Dec 2026).  
<sup>7</sup> OpenMargin: dated cost rules by ship-to country, weight band and carrier or method (fixed + per kg + per item), a rate table or per-order cost file imported without doubling, and each order receipt names the rule behind its cost. Triple Whale's shipping profiles are "based on country/region, weight and shipping method", with a per-order CSV import and ShipStation or ShipBob data ([help center](https://kb.triplewhale.com/en/articles/8722714-add-shipping-costs), checked 4 Dec 2026).  
<sup>8</sup> OpenMargin: one-off, weekly, monthly or yearly expenses (spread over the real days), % of ad spend for one channel or all, % of revenue. Triple Whale's custom expenses are fixed (one date range or recurring) or variable, which "fluctuate in direct correlation with your ad spend" ([help center](https://kb.triplewhale.com/en/articles/6338626-add-custom-expenses), checked 4 Dec 2026).  
<sup>9</sup> OpenMargin: one month line by line with tax per ship-to country, printable, and CSV journals in the QuickBooks Online and Xero import layouts. No accounting software is on Triple Whale's [integrations page](https://www.triplewhale.com/integrations) and its [pricing page](https://www.triplewhale.com/pricing) lists CSV export but no P&L or accounting export (checked 4 Dec 2026).  
<sup>10</sup> OpenMargin's Today screen: yesterday against the 7-day average, month to date against a monthly net-profit goal, the profit each remaining day needs and the MER today's ads need; the goal line is in the daily digest. Triple Whale's [pricing page](https://www.triplewhale.com/pricing) shows daily Moby, on every paid plan, posting a pacing report with "blended ad spend and ROAS against target" (checked 4 Dec 2026).  
<sup>11</sup> OpenMargin syncs Meta through its API. Google Ads spend per campaign arrives daily from a script you paste into your own Google Ads account, and TikTok, Microsoft and Pinterest report files import with their campaigns (both beta). Triple Whale's [integrations page](https://www.triplewhale.com/integrations) lists Meta, Google Ads, Microsoft Ads, TikTok, Snapchat, Pinterest, X, LinkedIn, Reddit, Taboola, Outbrain, Criteo, MNTN, AppLovin, AdRoll and StackAdapt (checked 4 Dec 2026).  
<sup>12</sup> OpenMargin: a Shopify custom pixel with five models; only visitors who allow analytics and marketing cookies. Verified live on a Shopify development store on 3 Dec 2026. Triple Whale's full Triple Pixel is on its paid plans and a partial one on the free plan ([pricing page](https://www.triplewhale.com/pricing), checked 4 Dec 2026).  
<sup>13</sup> From OpenMargin's own pixel on the Attribution page (visitors who allow cookies). The Ads page also shows an estimate that caps Meta's attributed revenue at store revenue.  
<sup>14</sup> Triple Whale's [Creative Analysis dashboard](https://kb.triplewhale.com/en/articles/6362638-analyze-creative-performance-with-the-creative-analysis-dashboard) compares ads on Facebook, Google Ads, TikTok and Twitter (checked 4 Dec 2026).  
<sup>15</sup> OpenMargin sends yesterday's profit as a plain-text receipt with alerts. Triple Whale's agents deliver reports to email, Slack, webhooks, Google Sheets and iOS push ([help center](https://kb.triplewhale.com/en/articles/11164727-agent-building-step-4-send-your-reports-to-the-right-destinations), checked 4 Dec 2026).  
<sup>16</sup> Discord and Telegram are not among the report destinations in Triple Whale's [help center](https://kb.triplewhale.com/en/articles/11164727-agent-building-step-4-send-your-reports-to-the-right-destinations) (checked 4 Dec 2026); its webhook destination could be wired to one by hand.  
<sup>17</sup> OpenMargin: hashed, revocable read-only tokens for JSON endpoints and a CSV link for Google Sheets. Triple Whale's [pricing page](https://www.triplewhale.com/pricing) lists a Data-Out API and export to Google Sheets or CSV (checked 4 Dec 2026).  
<sup>18</sup> OpenMargin: a column-mapping CSV importer with undo for product costs, ad spend and expenses (formats for Triple Whale, Lifetimely, BeProfit, TrueProfit, Shopify and the ad platforms in beta), and one ZIP of every table. Triple Whale's [pricing page](https://www.triplewhale.com/pricing) lists "custom onboarding & migration" on Enterprise, and CSV export and a Data-Out API (checked 4 Dec 2026).  
<sup>19</sup> OpenMargin: read-only, over HTTP and stdio, included in the free self-hosted version. Triple Whale's read-only MCP is "available on eligible Triple Whale plans, including Foundation, Automate, and Enterprise" ([help center](https://kb.triplewhale.com/en/articles/15656798-triple-whale-mcp), checked 4 Dec 2026).  
<sup>20</sup> OpenMargin writes one plain-language summary of why profit changed (off by default); further questions go through your own AI assistant over MCP. Triple Whale's Moby answers questions on paid plans and adds automations and actions on Automate ([pricing page](https://www.triplewhale.com/pricing), checked 4 Dec 2026).  
<sup>21</sup> OpenMargin's summary can run on a local Ollama model, so no data leaves your server; an OpenAI- or Anthropic-compatible endpoint with your own key is the other option. Triple Whale is hosted only, so Moby runs on Triple Whale's side.  
<sup>22</sup> OpenMargin: a store switcher and an All stores view converted to one currency (one rate per currency for the range). Triple Whale's paid plans "integrate with as many stores as needed", with multi-brand reporting on Enterprise ([pricing page](https://www.triplewhale.com/pricing), checked 4 Dec 2026).  
<sup>23</sup> OpenMargin: owner, admin and read-only analyst, access per store, optional two-factor sign-in, no seat limit. Triple Whale: 10 users on the free plan, unlimited on paid plans ([pricing page](https://www.triplewhale.com/pricing), checked 4 Dec 2026).  
<sup>24</sup> Triple Whale has [iOS and Android apps](https://kb.triplewhale.com/en/articles/5725295-our-full-feature-mobile-apps) (checked 4 Dec 2026). OpenMargin is a web app with a phone layout.

Triple Whale details checked 4 Dec 2026 from its [pricing page](https://www.triplewhale.com/pricing), [integrations page](https://www.triplewhale.com/integrations), [help center](https://kb.triplewhale.com) and a third-party pricing snapshot; each row's source is in its note. OpenMargin rows are checked against its code. Triple Whale is a broad marketing-analytics suite; this table is about the profit numbers most stores check every day. OpenMargin is not affiliated with, endorsed by or sponsored by Triple Whale Inc., Shopify Inc. or Meta Platforms, Inc. Names are trademarks of their owners.


**Pick OpenMargin if**

- You want net profit after every cost each morning, with costs worked out the way your carrier, payment provider and agency bill you, and a receipt for every order.
- You want a monthly P&L your accountant can import into QuickBooks or Xero.
- You don't want a 12-month contract or a price that rises with your revenue.
- You want orders, costs and ad spend in your own database, an import from the tool you are leaving and a full export, and AI that can run on a local model.
- You want the daily profit slip in Slack, Discord, Telegram or email, and your AI agent reading it over MCP.

**Triple Whale fits if** you want a hosted marketing suite with API connections to 16 ad platforms, creative analytics, an AI agent that acts on your ad accounts and native phone apps.

[Full comparison](https://insipid5.github.io/openmargin/openmargin-vs-triple-whale/).
<!-- compare:end -->

## Install

OpenMargin needs a password, a secret and somewhere to keep its data:

- `ADMIN_PASSWORD`: at least 12 characters. The first sign-in with any email and this password creates the owner account; after that it only works as the owner's recovery path ([docs/teams.md](docs/teams.md)). Without it, and without accounts, a production server shows a locked login and no data.
- `APP_SECRET`: encrypts your Shopify and Meta credentials and signs the login cookie. Generate it with `openssl rand -base64 32` and keep it: if it changes, you have to reconnect Shopify and Meta. A production server refuses to start without it.
- A database: Postgres via `DATABASE_URL`, or nothing at all, in which case the embedded database ([PGlite](https://pglite.dev)) is stored in `DATA_DIR` (default `./data`). Migrations run on start.

Every variable is described in [docs/environment.md](docs/environment.md).

### Docker Compose (app + Postgres)

```bash
git clone https://github.com/Insipid5/openmargin.git && cd openmargin
cp docs/environment.example .env    # then set APP_SECRET and ADMIN_PASSWORD in it
docker compose up -d
```

Open http://localhost:3000, sign in with your email and `ADMIN_PASSWORD` (that creates the owner account), and go to **Connections** to paste your keys (see below). Every variable in `.env` reaches the app. Compose publishes the app on `127.0.0.1:3000` only, so nothing else on the network reaches it over plain HTTP: put HTTPS in front on the same machine (for example Caddy) and set `TRUST_PROXY=1` so the login throttle sees each visitor's real address, or change the port line to `"3000:3000"` for a trusted home network.

### Railway, from this repository

The repository has a `railway.json` that builds the Dockerfile and checks `/api/health`; the live demo runs this way. There is no one-click template yet; set it up by hand:

1. Fork this repository, then in Railway create a project with **Deploy from GitHub repo** and pick your fork.
2. Add a **Postgres** database to the project. Without it the embedded database lives inside the container and is lost on every deploy.
3. On the app service, set the variables `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`, `APP_SECRET`, `ADMIN_PASSWORD`, `COOKIE_SECURE` = `true` and `TRUST_PROXY` = `1`.
4. Generate a domain under **Settings › Networking** and open it.

### Node (npm), without Docker

```bash
npm install
npm run build
cp docs/environment.example .env   # once; then set APP_SECRET and ADMIN_PASSWORD in it
npm start                          # reads .env every time it starts
```

Generate `APP_SECRET` once (`openssl rand -base64 32`) and write it into `.env`; never generate it in the start command, because a new secret signs everyone out and makes the saved Shopify and Meta credentials unreadable. [docs/environment.md](docs/environment.md#template) has a one-line way to fill it in. Set `DATABASE_URL=postgres://…` in `.env` to use Postgres instead of the embedded database.

Opening it over plain HTTP from another machine (for example `http://nas.lan:3000`) works: the login cookie is only marked `Secure` when the request came over HTTPS, directly or through a proxy that sends `X-Forwarded-Proto: https`.

### Backups and updates

**Back up** the database once a day. With Docker Compose:

```bash
docker compose exec -T db pg_dump -U app -Fc app > openmargin-$(date +%F).dump
# restore into a fresh install: docker compose exec -T db pg_restore -U app -d app --clean < openmargin-2026-12-05.dump
```

With Railway, turn on backups for the Postgres service. With the embedded database, stop the app and copy `DATA_DIR`. Keep `APP_SECRET` with the backup: the saved Shopify and Meta credentials can only be read with it. **Import & export › Export everything** also downloads orders, refunds, products, costs, ad spend and settings as one ZIP, without credentials.

**Update** by pulling the new version and starting it again. Migrations run on start.

```bash
git pull && docker compose up -d --build        # Docker Compose
git pull && npm install && npm run build && npm start   # Node
```

Railway redeploys on its own when your fork gets the new commits. Read [CHANGELOG.md](CHANGELOG.md) before a minor version (0.6 → 0.7).

### Scheduled syncs

Syncs start when you connect a source and when you press **Sync now**. For automatic syncs, and for the daily digest and alerts, set `CRON_SECRET` and call the endpoint from any scheduler (crontab, GitHub Actions, Railway cron), about once an hour:

```bash
curl -X POST "$APP_URL/api/cron/sync" -H "Authorization: Bearer $CRON_SECRET"
```

`APP_URL` is where your copy is served. Without `CRON_SECRET` the endpoint is switched off. The answer is `200` with each connector's result, also when one of them failed (an expired Meta token while Shopify synced gives `"partial": true`, and the error shows on Connections); it is `500` when nothing synced. Call `/api/cron/sync?strict=1` to get `500` whenever any connector failed, so your scheduler alerts on it. A failed connector is never silent either way: it shows on Connections and Data health and goes out as an alert in the daily digest. The same call sends the daily digest once a day after the hour you pick; email needs `SMTP_FROM` plus `RESEND_API_KEY`, `BREVO_API_KEY` or `SMTP_URL` ([docs/digest.md](docs/digest.md)).

### Connecting Shopify and Meta

The **Connections** page in the app has the same steps next to the forms. Access is read-only; nothing in your store or ad account changes.

**Shopify** (Dev Dashboard app with client credentials):

1. Open the [Shopify Dev Dashboard](https://dev.shopify.com) with the account that owns the store, and create an app.
2. On the app's version, select the Admin API scopes `read_orders`, `read_products`, `read_inventory` and `read_customers`. Under protected customer data, declare that the app reads customer data, so orders include their customer.
3. Release the version and install the app on your store. The store must belong to the same Shopify organization as the app (that is how Shopify's client credentials grant works).
4. Copy the **client ID** and **client secret** from the app's settings and paste them in OpenMargin with your `.myshopify.com` domain.
5. **Optional, for more than 60 days of history.** Without `read_all_orders` Shopify returns only the last 60 days of orders (and returning customers can look new); everything else works, and Connections shows a warning. Shopify rejects that scope as "invalid" until you ask for it: first request access to the **Read all orders** scope in the app's API access requests, then add `read_all_orders` to a new version, release it, approve the update on the store and reconnect.

OpenMargin reads the scopes Shopify actually granted and shows a warning naming any that are missing. If you have an Admin API access token (`shpat_…`) from a custom app created in the Shopify admin, you can paste that instead.

**Meta Ads** (system-user token):

1. In Meta Business Settings, go to **Users › System users** and add a system user (the Employee role is enough).
2. Assign your ad account to it with permission to view performance.
3. Click **Generate new token**, pick any app in your business, tick `ads_read` and leave the expiry at **Never**. System-user tokens do not expire; a token from the Graph API Explorer or your own user expires within hours or 60 days, and the sync then stops with "Meta rejected the access token".
4. Copy the ad account ID from Ads Manager (the number after `act=` in the URL) and paste both in OpenMargin.

The first sync reads up to 365 days of orders and ad data and saves its progress page by page; the **Sync log** shows how far it is. An ad account in another currency than the store is converted per day at the European Central Bank's reference rate (typed-in rates where the ECB has none, such as RSD); the original amounts and the rate are kept.

## How the numbers are calculated

| Metric | Formula |
|---|---|
| Net revenue | gross sales − discounts − refunds + shipping charged, all without tax. Refunds count on the day they are issued; cancelled and test orders are left out. |
| Net profit | net revenue − COGS − shipping and fulfilment − payment fees − ad spend − fixed costs (monthly fixed costs spread evenly over the days) |
| Contribution margin | net profit before fixed costs |
| MER | net revenue ÷ total ad spend (also called blended ROAS) |
| Break-even MER | net revenue ÷ (net revenue − COGS − shipping − payment fees): the MER at which ads pay for themselves |
| Break-even MER with fixed costs | net revenue ÷ (net revenue − COGS − shipping − payment fees − fixed costs and expenses): the MER the whole business needs to break even. Shown under the break-even tile, and used on Today |
| CAC | ad spend ÷ first-time customers |
| New-customer ROAS | revenue from first orders, after their refunds ÷ ad spend |
| AOV | (gross sales − discounts) ÷ orders, like Shopify |
| Capped ROAS (per campaign) | platform ROAS × min(1, store net revenue ÷ purchase value claimed by all channels) |
| Break-even ROAS (per product) | (net sales − refunds) ÷ (net sales − refunds − COGS − the product's share of shipping, fulfilment and payment fees, split by line revenue) |
| Max CPA (per product) | (net sales − refunds − COGS − share of shipping and fees) ÷ orders containing the product |
| COGS | units × the unit cost valid on the order day: COGS ledger entry, else the Shopify cost when the order was first synced, else the default COGS % ([details](docs/cogs-ledger.md)) |
| 90-day LTV:CAC | 90-day revenue per customer × (1 − (COGS + shipping + fees) ÷ net revenue in the selected range) ÷ CAC of that cohort month |

The formulas live in [`src/lib/metrics`](src/lib/metrics) and each one has unit tests. Worked examples: [Shopify true profit](https://insipid5.github.io/openmargin/shopify-true-profit-calculator/) and [blended ROAS vs MER](https://insipid5.github.io/openmargin/blended-roas-vs-mer/).

## What does it cost to run?

- **Software**: free, AGPL-3.0.
- **Hosting**: one small Node process. Postgres is optional; the embedded database works for one store or a few.
- **APIs**: the Shopify Admin API and the Meta Marketing API cost nothing for your own store and ad account. The digest uses your own SMTP server, a Resend or Brevo key (both have free tiers), or free webhooks. The optional summary model costs whatever your provider charges, or nothing with a local Ollama model.

## FAQ

**Is OpenMargin a Triple Whale alternative?**
For knowing your real profit, yes: net profit per day after every cost, MER, CAC, profit by product, cohorts, pixel attribution with five models, several stores and team logins, free to self-host. [How it compares](#how-it-compares) · [full comparison](docs/compare/triple-whale.md).

**Can I trust its numbers?**
Check them on your own store: the [Side-by-side check](#trust-the-numbers-before-you-switch) compares revenue with Shopify's own totals to the cent and compares any daily export from your current tool, line by line, with the reason for each difference. The profit maths is plain TypeScript with unit tests, and a 120,000-order generated store matches to the cent through the real sync.

**How are refunds, gift cards, duties, chargebacks and subscriptions counted?**
- Refunds count on the day the money went back, like Shopify's reports. Refunded units get their cost of goods back when the refund restocked them in Shopify; a damaged or unreturned item keeps its cost.
- Gift cards you sell are not sales (you owe the goods); orders paid with a gift card count in full, as in Shopify's reports.
- Duties, tips and import taxes collected at checkout are passed on, not revenue; the revenue check against Shopify names them.
- Shopify Payments fees are the ones Shopify charged, including any extra fees it lists on the transaction.
- Chargebacks and dispute fees go in as a one-off expense on the day; recurring costs as a weekly, monthly or yearly expense.
- Subscription renewals (Shopify Subscriptions, Recharge and others) arrive as ordinary Shopify orders and count on the day they are charged.
- Landed cost: put freight and duties you pay into each variant's unit cost in the dated COGS ledger, so each order uses the cost that applied that day.

**Should I switch straight away?**
Run it next to your current tool for two weeks with the Side-by-side check, then cancel the subscription once every line matches or you know why it differs. Your costs, ad spend and expenses import from Triple Whale, Lifetimely, TrueProfit, BeProfit and Shopify in minutes.

**How do I calculate true profit for a Shopify store?**
Net revenue minus product cost, shipping, payment fees, ad spend and fixed costs. [Formula and worked example](https://insipid5.github.io/openmargin/shopify-true-profit-calculator/).

**Is blended ROAS the same as MER?**
Yes. Both are total store revenue divided by total ad spend. [ROAS vs MER explained](https://insipid5.github.io/openmargin/blended-roas-vs-mer/).

**Is it free?**
Self-hosting is free under AGPL-3.0, with every feature. Hosted Cloud: your own private instance in the EU from $19/month ([Founding member](https://buy.polar.sh/polar_cl_uMpXJ9VDrkPUrjHrtXHNPGO3Sm9zvL562GZ8q4UhAdG)) or $49/month ([Growth](https://buy.polar.sh/polar_cl_G1EVPt2lf20dbMqmrZGNqnATB4k0xUPrpO7Iy2eOiAl)); yearly saves two months. Self-host free today.

**Which ad platforms does it support?**
Meta is synced. Google Ads spend per campaign arrives daily from a script you paste into your Google Ads account, with no developer token or approval; TikTok, Microsoft (Bing) and Pinterest spend comes from their report files, recognised on import; any channel can be typed in (both beta). See [docs/google-tiktok.md](docs/google-tiktok.md).

**Can I ask Claude or another assistant about my numbers?**
Yes. Create a read-only token under **API & MCP** and connect the MCP server over HTTP or with `npx openmargin-mcp` from the repository. See [docs/api.md](docs/api.md).

## Security

Your data stays on your server: OpenMargin sends nothing to us, has no telemetry, and only talks to the APIs you connect.

- Shopify, Meta and every other credential is encrypted with AES-256-GCM before it is stored, and never reaches the browser.
- Customer names, emails, phone numbers and street addresses are never requested. The only part of an address read is the ship-to country, for shipping rules. Customer IDs are replaced with a keyed hash before they are saved.
- Every page, loader and API route checks the session, and the end-to-end tests check that signed-out requests get no data. API tokens are read-only, stored hashed and revocable.
- Logins are throttled, sessions end on sign-out, and responses carry a strict Content-Security-Policy, HSTS and frame blocking.
- CI runs `npm audit` and fails on any high or critical advisory, and runs lint and the full test suite on Postgres on every change.

- Hosted Cloud gives each customer their own app, their own database with its own password, and their own encryption secret; nothing is shared between stores. See [docs/cloud.md](docs/cloud.md).

Details: [SECURITY.md](SECURITY.md). Report a problem privately through [GitHub security advisories](https://github.com/Insipid5/openmargin/security/advisories/new).

## Tech stack

- [Next.js](https://nextjs.org) and [React](https://react.dev): app, server rendering and API routes
- [Tailwind CSS](https://tailwindcss.com) and [Recharts](https://recharts.org): interface and charts
- [Drizzle ORM](https://orm.drizzle.team) with [Postgres](https://www.postgresql.org), or the embedded [PGlite](https://pglite.dev) by default: no database to set up
- [Zod](https://zod.dev): validation
- [Nodemailer](https://nodemailer.com): the email digest
- [Vitest](https://vitest.dev) and [Playwright](https://playwright.dev): unit and end-to-end tests

## Project status

OpenMargin is under active development (0.6.0) and released early so stores can use it and shape it. Integrations marked **beta** are built from each platform's documentation and covered by tests; if anything looks off for your store, [open an issue](https://github.com/Insipid5/openmargin/issues) and it gets fixed fast. Every change is covered by the test suite (<!-- forge:test-counts:start -->440 unit and 303 end-to-end tests in the app, 67 in cloud control<!-- forge:test-counts:end -->, counted by `scripts/test-counts.mjs`).

## Community

- Bugs and ideas: [Issues](https://github.com/Insipid5/openmargin/issues)
- Security problems: please report them privately, see [SECURITY.md](SECURITY.md)
- Pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). For anything large, open an issue first.

## License

OpenMargin is open source under the [AGPL-3.0 licence](LICENSE), with every feature in the self-hosted app. Hosted Cloud: your own private instance in the EU from $19/month ([Founding member](https://buy.polar.sh/polar_cl_uMpXJ9VDrkPUrjHrtXHNPGO3Sm9zvL562GZ8q4UhAdG)) or $49/month ([Growth](https://buy.polar.sh/polar_cl_G1EVPt2lf20dbMqmrZGNqnATB4k0xUPrpO7Iy2eOiAl)); yearly saves two months. Self-host free today.

OpenMargin is not affiliated with, endorsed by or sponsored by Triple Whale Inc., Shopify Inc. or Meta Platforms, Inc. Triple Whale, Shopify and Meta are trademarks of their owners.
