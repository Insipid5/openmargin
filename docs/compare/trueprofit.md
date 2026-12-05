# OpenMargin vs TrueProfit

TrueProfit is a hosted net-profit tracker for Shopify with plans by monthly orders and a charge per extra order. OpenMargin is free, open source and self-hosted.

| | **OpenMargin** | TrueProfit |
|:---|:---|:---|
| Price | Free to self-host; hosted Cloud from $19/mo | $35/mo (300 orders), $60 (600), $100 (1,500), $200 (3,500); $0.07–0.30 per extra order up to a monthly cap; each store needs its own plan |
| Price grows with | Nothing | Monthly orders |
| Open source, self-hosted, your own database | ✅ | ❌ Hosted |
| Real-time / daily net profit | ✅ | ✅ |
| P&L report | ✅ Monthly P&L, PDF, CSV, QuickBooks / Xero journal | ✅ From the Advanced plan |
| Shipping costs | ✅ By country, weight band and carrier, dated, named on each order | ✅ Weight-based shipping cost |
| Marketing attribution | ✅ Own pixel, five models | ✅ From the Ultimate plan |
| Team members | ✅ No limit | 3 to unlimited, by plan |
| MCP | ✅ Included | ✅ TrueProfit MCP |
| Mobile app | Web app for the phone | ✅ |

Sources: [TrueProfit pricing](https://trueprofit.io/pricing), checked 5 Dec 2026. Prices are list prices before tax; ask TrueProfit for a current quote.

**Pick OpenMargin if** you want every feature without plan tiers or per-order charges, several stores in one install, and costs worked out the way your carrier and payment provider bill you.

**TrueProfit fits if** you want a native mobile app and a hosted tool with nothing to run.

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
2. **Import & export** reads TrueProfit's COGS export (Version 1 and 2), Shopify's product export and the ad platforms' reports.
3. Keep TrueProfit for two weeks and upload its daily export to the **Side-by-side check**. Once every line matches, or you know why it differs, cancel the subscription.

OpenMargin is not affiliated with, endorsed by or sponsored by TrueProfit. Names are trademarks of their owners. [All comparisons](../../README.md#how-it-compares)
