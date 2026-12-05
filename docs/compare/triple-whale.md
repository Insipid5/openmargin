# OpenMargin vs Triple Whale

Triple Whale is a hosted marketing-analytics suite priced by annual GMV, with 12-month plans. OpenMargin is a free, open-source, self-hosted profit dashboard that answers one question in detail: how much your store kept today.

<picture><source media="(prefers-color-scheme: dark)" srcset="../images/compare-dark.png"><img src="../images/compare-light.png" alt="OpenMargin vs Triple Whale, 28 lines printed as a receipt: OpenMargin ahead on 9 (price, contract, price not tied to revenue, open source, self-hosting, own database, QuickBooks and Xero journals, Discord and Telegram reports, local AI), even on 13, Triple Whale ahead on 6 (ad platforms, pixel, campaign profit, creative analytics, AI analyst, phone app). The same table follows as text." width="800"></picture>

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
2. **Import & export** reads Triple Whale's ads table and custom expenses, Shopify's product export and the ad platforms' reports.
3. Keep Triple Whale for two weeks and upload its daily export to the **Side-by-side check**. Once every line matches, or you know why it differs, cancel the subscription.

[All comparisons](../../README.md#how-it-compares)
