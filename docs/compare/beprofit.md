# OpenMargin vs BeProfit

BeProfit is a hosted profit-analytics app for Shopify and other channels, with plans by monthly orders. OpenMargin is free, open source and self-hosted.

| | **OpenMargin** | BeProfit |
|:---|:---|:---|
| Price | Free to self-host; hosted Cloud from $19/mo | Free up to 150 orders/mo (6 months of history); Basic about $29/mo (450 orders), Pro about $99 (900), Scale about $149 (1,700); $0.30 per extra order |
| Price grows with | Nothing | Monthly orders |
| Open source, self-hosted, your own database | ✅ | ❌ Hosted |
| Profit on every order with each cost line | ✅ Receipt per order naming the rule behind each cost | ✅ |
| Shipping charged vs carrier cost | ✅ Rules by country, weight and carrier, or the carrier's per-order file | ✅ |
| P&L | ✅ Monthly P&L, PDF, CSV, QuickBooks / Xero journal | ✅ Real-time P&L on Scale |
| History | Everything Shopify gives (365 days on first sync, more with read_all_orders) | 6 months to 2 years, by plan |
| Daily profit email | ✅ Email, Slack, Discord, Telegram | ✅ Email |
| Ask an AI about your numbers | ✅ MCP, local model possible | ✅ Claude or ChatGPT |

Sources: [BeProfit on the Shopify App Store](https://apps.shopify.com/beprofit-profit-tracker), checked 5 Dec 2026 (prices shown in EUR there and converted at the listing's rate of 1 EUR = 1.083 USD). Prices are list prices before tax; ask BeProfit for a current quote.

**Pick OpenMargin if** you want unlimited history and orders at no cost, your data in your own database and an accountant-ready journal.

**BeProfit fits if** you sell on several marketplaces beyond Shopify and want a hosted app.

## What you get with OpenMargin, free

- Net profit per day after cost of goods, shipping and fulfilment, payment fees, ad spend and fixed costs, as a receipt, a daily chart and a waterfall.
- Cost rules the way you are billed: shipping by ship-to country, weight band and carrier, packaging, pick fees, payment fees per gateway, sales-channel commissions, agency fees as a % of ad spend, dated recurring expenses. Every order receipt names the rule behind each cost.
- A dated COGS ledger: each order uses the cost valid on its order day.
- MER, break-even MER, CAC, new-customer ROAS, break-even ROAS and max CPA per product, cohorts and LTV:CAC.
- Meta synced through its API; Google Ads by a script in your own account and TikTok, Microsoft and Pinterest from report files (beta).
- Pixel attribution with five models, each order's journey, and pixel revenue next to what each platform reports.
- A monthly P&L for your accountant, as PDF, CSV or a QuickBooks Online / Xero journal.
- A daily profit slip by email, Slack, Discord or Telegram, with alerts.
- A read-only API, a Google Sheets CSV link and an MCP server for Claude and other assistants.
- Several stores in one install, team logins with roles and two-factor sign-in.
- The [Side-by-side check](../../README.md#trust-the-numbers-before-you-switch): run OpenMargin next to your current tool and see, day by day, where the numbers agree and why they differ.

## Moving over

1. Install OpenMargin ([Docker Compose, Railway or Node](../../README.md#install)) and connect Shopify and Meta (read-only).
2. **Import & export** reads BeProfit's bulk-update cost file, Shopify's product export and the ad platforms' reports.
3. Keep BeProfit for two weeks and upload its daily export to the **Side-by-side check**. Once every line matches, or you know why it differs, cancel the subscription.

OpenMargin is not affiliated with, endorsed by or sponsored by BeProfit. Names are trademarks of their owners. [All comparisons](../../README.md#how-it-compares)
