# OpenMargin vs Lifetimely

Lifetimely (by Amp) is a hosted profit and LTV app for Shopify, priced by monthly orders. OpenMargin is free, open source and self-hosted, and focuses on daily profit with costs worked out the way you are billed.

| | **OpenMargin** | Lifetimely |
|:---|:---|:---|
| Price | Free to self-host; hosted Cloud from $19/mo | Free up to 50 orders/mo; $49/mo up to 500 orders, $149 up to 3,000, $299 up to 7,000, $499 up to 15,000, $749 up to 25,000, $999 above |
| Price grows with | Nothing | Monthly orders |
| Open source, self-hosted, your own database | ✅ | ❌ Hosted |
| Daily profit and loss | ✅ Receipt per day and per order | ✅ |
| LTV and cohorts | ✅ 30/60/90-day revenue per customer, LTV:CAC | ✅ Predictive LTV model, customer behaviour |
| Attribution | ✅ Own pixel, five models | ✅ Ad spend, ROAS and CPC across channels |
| Shipping by country, weight and carrier, named on each order | ✅ | Not listed on the pricing page |
| QuickBooks / Xero journal | ✅ | Not listed |
| AI | Plain-language summary on a local model or your own key; MCP included | Profit Agent (5,000 credits/mo, more for $49/mo) and MCP on paid plans |
| Amazon | ❌ | +$75/mo add-on |

Sources: [Lifetimely pricing](https://useamp.com/pricing) and its [machine-readable version](https://useamp.com/pricing.md) (updated 2 Dec 2026), checked 5 Dec 2026. Prices are list prices before tax; ask Lifetimely for a current quote.

**Pick OpenMargin if** you want daily profit after every cost, costs that follow your carrier and payment rates, a P&L for your accountant and no bill that grows with your orders.

**Lifetimely fits if** you want predictive LTV, Amazon data or an AI agent that proposes and runs actions, and prefer a hosted app.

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
2. **Import & export** reads Lifetimely's product cost file, Shopify's product export and the ad platforms' reports.
3. Keep Lifetimely for two weeks and upload its daily export to the **Side-by-side check**. Once every line matches, or you know why it differs, cancel the subscription.

OpenMargin is not affiliated with, endorsed by or sponsored by Lifetimely. Names are trademarks of their owners. [All comparisons](../../README.md#how-it-compares)
