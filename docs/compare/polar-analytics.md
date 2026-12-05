# OpenMargin vs Polar Analytics

Polar Analytics is a hosted business-intelligence platform for ecommerce teams, priced by online GMV. OpenMargin is a free, open-source, self-hosted profit dashboard for Shopify.

| | **OpenMargin** | Polar Analytics |
|:---|:---|:---|
| Price | Free to self-host; hosted Cloud from $19/mo | Core plan from about $750/mo, by online GMV; discounts on annual terms |
| Price grows with | Nothing | Online GMV |
| Open source, self-hosted, your own database | ✅ | ❌ Hosted (warehouse included) |
| Daily net profit after every cost | ✅ | ✅ |
| Connectors | Shopify, Meta; Google, TikTok, Microsoft, Pinterest by script or report (beta) | Unlimited connectors |
| Custom BI and Klaviyo audiences | ❌ | ✅ |
| MCP | ✅ Included | ✅ Polar MCP |
| QuickBooks / Xero journal | ✅ | Not listed |

Sources: [Polar Analytics on the Shopify App Store](https://apps.shopify.com/polar-analytics), checked 5 Dec 2026 (price shown in EUR there and converted at the listing's rate of 1 EUR = 1.083 USD). Prices are list prices before tax; ask Polar Analytics for a current quote.

**Pick OpenMargin if** you want daily profit you can check down to every order, for nothing, on your own server.

**Polar Analytics fits if** you are a larger team that wants a hosted warehouse, custom BI and many connectors.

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
2. **Import & export** reads Polar Analytics's cost and ad spend files, Shopify's product export and the ad platforms' reports.
3. Keep Polar Analytics for two weeks and upload its daily export to the **Side-by-side check**. Once every line matches, or you know why it differs, cancel the subscription.

OpenMargin is not affiliated with, endorsed by or sponsored by Polar Analytics. Names are trademarks of their owners. [All comparisons](../../README.md#how-it-compares)
