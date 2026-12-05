# Changelog

## Unreleased

- Cloud control: when `RAILWAY_API_TOKEN` (an account token) is set it is used for every Railway call, so new customers' app services get their GitHub source attached (a project token is refused `deploymentTriggerCreate`, verified live). Target project and environment default to cloud control's own. Owner alerts for this failure say how to finish by hand.

## 0.6.0 (2026-12-05)

- **Side-by-side check** (`/side-by-side`): five live checks on the synced data (revenue against Shopify's own totals, every variant with a cost, shipping and fees matched to a rule, ad spend complete, profit against your records) and a day-by-day comparison with a daily CSV from Triple Whale, Lifetimely, TrueProfit, BeProfit, Shopify's sales report or a spreadsheet. Columns are matched by name; each line shows matching days, totals and the likely reason for a difference: tax or shipping included on one side, refunds on another day, a time-zone shift, a channel missing, a currency ratio or spend counted twice. Nothing is stored. The demo has a sample Shopify report.
- **Scale test** (`tests/scale.test.ts`): a generated store goes through the real Shopify client and sync against a stand-in for the Admin GraphQL API with Shopify's rate limit on a virtual clock, and every day must match the generator to the cent. CI runs 3,000 orders; `SCALE_ORDERS=120000` runs a year of a large store.
- **Real Shopify Payments fees**: the sync reads the processing fee Shopify charged on each order's transactions (migration `0010_payment_fee`, a nullable column) and uses it instead of the estimate. Other gateways keep their cost rule or settings rate; the receipt says which. Orders synced before 0.6.0 get their fee at their next update, or all at once with **Re-read order details** in Costs (last 365 days).
- **Break-even MER with fixed costs** under the Break-even MER tile and in the API (`fullBreakEvenMer`): the MER the whole business needs once fixed costs and expenses are paid, next to the MER at which ads alone pay for themselves.
- **Refunds follow Shopify's restock flag**: refunded units get their cost of goods back only when the refund restocked them, so a damaged or unreturned item keeps its cost. Refunds synced earlier keep the old behaviour until they are re-read.
- **Scheduled sync `?strict=1`** answers 500 whenever any connector failed, for schedulers that should alert on it.
- **Gift cards** sold are left out of sales and refunds, as in Shopify's reports; orders paid with a gift card count in full.
- README: Security, Backups and updates, and how refunds, gift cards, duties, chargebacks, subscriptions and landed costs are counted.
- README leads with what OpenMargin does well, a "Trust the numbers" section and a comparison with Triple Whale, Lifetimely, TrueProfit, BeProfit and Polar Analytics (prices checked 5 Dec 2026), with a page for each in `docs/compare/`.

## 0.5.0 (2026-12-04)

One release for five pull requests (#2 to #6): costs as you are billed, a monthly P&L for the accountant, guided setup, the switch kit, Google and TikTok spend (beta), the Today screen, and cloud-control fixes. Upgrading runs two migrations, `0008_cost_rules` then `0009_switch_today`, on Postgres and PGlite alike; nothing is moved or deleted, and monthly fixed costs in Costs & settings keep counting next to the new expenses.

### Cost rules and the monthly P&L (#5)

See [docs/cost-rules.md](docs/cost-rules.md).

- **Cost rules** (Setup › Cost rules): shipping by ship-to country, weight band and carrier or method (fixed + per kg + per item), packaging per order, pick fee per item, payment fee per gateway (% + fixed; one-click Shopify Payments rates for US, UK, CA and AU from Shopify's pricing pages, checked 4 Dec 2026), sales-channel commission (% of net revenue ex tax + fixed). Start and end dates; deterministic precedence (imported per-order cost › priority › specificity › later start › lower id › simple settings); amounts in integer cents.
- Every order receipt shows one line per cost with the rule that produced it; Order facts show carrier, country, weight and channel.
- **Test this rule**: the orders a rule would decide and the change in the last 30 days' net profit, before saving (read-only, works in the demo).
- Orders no rule matched use the simple settings and are listed on Data health and Cost rules, never costed at zero.
- Idempotent imports: a shipping rate table CSV (keyed rows: a re-import updates, never adds; export in the same format) and a per-order shipping cost CSV (one amount per order). Tests import the same file twice.
- **Expenses**: one-off, weekly, monthly or yearly amounts (prorated over the real days of the month or year), % of ad spend (agency fee, all channels or one), % of net revenue. Counted in fixed costs.
- **Monthly P&L** (Reports): every line of one month, tax collected and refunded per ship-to country, print to PDF, and CSV downloads: plain table, QuickBooks Online journal, Xero manual journal (balanced against a clearing account). Layouts follow the documented import templates; not yet imported into a live company.
- Shopify sync reads `totalWeight`, the ship-to country code (no other address field), the sales channel and the shipping line's carrier. Without protected customer data access to addresses, orders are read without the country and Connections says how to enable it. **Re-read order details** fills these in for orders synced earlier.
- API: `GET /api/v1/cost-rules`, `GET /api/v1/pnl` (JSON or `?format=plain|quickbooks|xero`); MCP tools `get_cost_rules` and `get_monthly_pnl`.
- Demo: both stores cost orders with rules (weight bands, a dated rate increase, a TikTok Shop commission, an agency fee, rent and salaries as expenses); Australian orders of the coffee store have no rule on purpose and show on Data health.
- Migration `0008_cost_rules` adds `cost_rules`, `expenses`, `order_cost_overrides` and four order columns.

### Setup, switch kit, Google and TikTok spend, Today (#6)

- **Guided setup** (`/setup`, replaces `/welcome`): six steps (store, Shopify, costs, Meta, pixel, digest) with live checks (credentials work, scopes granted including `read_all_orders`, orders synced, variants sold without a cost, yesterday's net revenue + tax against Shopify's order totals, shipping methods and gateways without a cost, pixel last event, digest channel and goal), a "what to do" and a link for every problem, a progress score and minutes left, saved per store. **Where do I find this?** helpers kept. [docs/setup.md](docs/setup.md)
- **Import & export** (`/import`): column-mapping CSV importer (upload → detect → map → preview → check → import → undo) for product costs and their history, ad spend per day and campaign, and expenses (written into the cost rules' expenses ledger). Formats: OpenMargin's own exports, Shopify's product export, Triple Whale (ads table, custom expenses), Lifetimely, BeProfit, TrueProfit, Google Ads, TikTok Ads Manager, Microsoft Advertising and Pinterest reports, all beta except OpenMargin's own (built from documented columns). Decimal commas, currency signs, title lines and total rows handled; same file twice changes nothing; the last import undoes exactly. **Download all data (ZIP)**: every table as CSV plus one JSON file, without credentials. [docs/switch.md](docs/switch.md)
- **Google Ads spend by script (beta)**: a generated Google Ads Script posts daily campaign cost, clicks, impressions, conversions and value to `POST /api/ingest/ads` with a per-store write-only key (rate-limited, size-limited, validated, rotatable). Days sent again replace. TikTok, Microsoft and Pinterest report files import with their campaigns. Campaigns show on the Ads page; Data health and Today warn when the script goes quiet. No TikTok API connection (its app review cannot be tested). [docs/google-tiktok.md](docs/google-tiktok.md)
- **Today** (`/today`): yesterday's receipt against the 7-day average, today so far, month to date against a monthly profit goal, run-rate forecast, profit needed per remaining day, break-even and goal MER at the current ad budget, top three issues; a themed hero in Till, Halo and Meter; optional start page; the goal line in the daily digest. [docs/today.md](docs/today.md)
- API: `GET /api/v1/today`, `GET /api/v1/setup`; MCP tools `get_today` and `get_setup_status`.
- Migration `0009_switch_today`: `store_prefs`, `ad_ingest`, `ad_campaign_spend`, `import_batches`. New variables `AD_INGEST_RATE_LIMIT`, `AD_INGEST_STORE_RATE_LIMIT`.

- **Expenses import goes into the expenses ledger.** An expenses file (a Triple Whale expense list or any CSV with name, amount and start) is written into the cost rules' ledger: name (case ignored), start date and type identify an entry, so a re-import, or an entry typed in by hand, is updated instead of doubled; undo puts back exactly what the import replaced. Tested on PGlite and Postgres and end to end.
- MCP: twelve tools in all.
- TrueProfit's Version 2 COGS file (`Variant_Id`, `Cost per unit`, one zone per file) is recognised next to the Version 1 file; TrueProfit and BeProfit format links point to their current help centers.

### Comparison (#4)

- The OpenMargin vs Triple Whale comparison is grouped (money and ownership, profit truth, ads and attribution, data access and AI, team and stores), with a receipt card in light and dark and a source and date for every Triple Whale cell. 0.5.0 adds five rows checked on 4 Dec 2026: shipping cost by country, weight and method; recurring expenses and % of ad spend fees; monthly P&L as a QuickBooks or Xero journal; daily pacing against a goal; moving in from another tool. Tally: OpenMargin ahead on 9, even on 13, Triple Whale ahead on 6.

### Cloud control (#2, #3)

- **Read-only `GET /status.json`** for monitoring (Bearer `CONTROL_STATUS_TOKEN`): open jobs and the latest retrying ones with their errors, no personal data.
- **Provisioning fixes**: the database service gets its source through the environment-scoped `serviceInstanceUpdate`, which a project token may call (`serviceConnect` only as a fallback for workspace tokens); open jobs wake up after a restart or redeploy; provision jobs keep retrying (backoff capped at 15 minutes, one owner alert at attempt 8) with Railway's error text in the log and on the customer.

## 0.4.0 (2026-12-08, planned launch day; tag `v0.4.0` when it is published)

Launch review round 4 and the first live test:

- Pixel verified live on a Shopify development store on 3 Dec 2026: page views, product views and add-to-cart events arrived within seconds. Matching `checkout_completed` events to orders has not been verified live yet. README, site and llms.txt say so.
- `/api/cron/sync` answers `200` with every connector's result when one of them fails (an expired Meta token while Shopify synced: `"partial": true`), and `500` only when nothing synced.
- Pixel: stops only when Shopify reports analytics or marketing as explicitly refused; a missing consent value is no longer a "no" (regions without a consent requirement allow everything by default, and the old `=== true` check sent nothing there). Sandboxed events with `Origin: null` and no `Referer` are checked against the page address in the event. The Pixel page and docs/pixel.md say which Shopify settings to choose for EU and non-EU stores.
- Overview: every theme shows the metrics engine's net profit; Halo's ring no longer works out its own figure, and the animated counts are hidden from screen readers and text readers, which get the final value only. "Net revenue + taxes = Shopify total sales" names the refunded tax.
- Products: "Net product sales" explains, with the numbers, how it differs from the Overview's net revenue (refunds issued in the range, shipping charged).
- Connections: the Meta currency note is worked out from the saved rates on every view and after the scheduled ECB fetch, also while the token is invalid; an expired token links to the system-user token steps (tokens that never expire).
- Connections: the ad-account time zone note compares effective UTC offsets over the last 400 days (daylight saving included), not zone names, so two names with the same offsets (Europe/Luxembourg and Europe/Berlin) no longer warn. When days really start at other hours it explains the impact and no longer advises changing the store's time zone.
- Orders: 50 per page with Newer/Older, and a **Losses** view of the orders that lost money before ads. Phone tables say they scroll sideways; the setup menu folds away on a phone.
- Attribution: credited orders are split in hundredths with the largest-remainder method, so channel and campaign rows add up exactly.
- Version-skew reload only for real version skew: a proxy 502 or an upload over the size limit shows "Connection problem" and does not reload. One-time codes are never kept in a form draft; a stale draft is deleted.
- Demo: the first order of each day is an influencer order at 75 % off, so there is always a loss to open.
- Docker Compose passes every variable in `.env` (`env_file`), publishes on `127.0.0.1:3000` only and uses Postgres 16 like CI. The README's npm path keeps `APP_SECRET` in `.env` instead of generating a new one on every start. `NEXT_DEPLOYMENT_ID` documented.
- README, SECURITY.md and the privacy policy name the ECB rate file as the one call the app makes on its own. Test counts in the README come from `scripts/test-counts.mjs`.
- Cloud control: a webhook that was recorded but never handled (crash) is processed on Polar's retry (`processed_at`); `MAIL_FROM` is required with a Resend or Brevo key; the hourly sweep runs 10 customers at a time and starts each sync with `?async=1`; a provision that would exceed the Railway project's service limit (`RAILWAY_MAX_SERVICES`, 50) fails with a clear error; the client address is the last `X-Forwarded-For` entry.

Launch review round 3:

- Next.js 16.5 (fixes React #418 hydration errors under load; ESLint flat config) and a CI hydration stress step.
- Shopify `read_all_orders` is optional: the app works on 60 days of orders with a warning; the guide explains how to request the scope.
- Connections: Reconnect keeps the saved shop, client ID and ad account and the saved secrets (shown as "•••• saved", changed only on request) and the sync position; every field has a "Where do I find this?" helper with links.
- The demo regenerates its data when its day changes and opens the database at start; a failed first database connection is retried.
- Outbound filter catches IPv4-mapped IPv6 in hex form. The per-account login delay no longer queues; a known device skips it.
- Pixel: 1,200 events/min per store, 60/min per visitor id, 200,000 per store per day, pruned after `PIXEL_RETENTION_DAYS` (400).
- `/api/cron/sync` runs stores four at a time with a timeout each, and `?async=1`.
- Email digests and invitations over Resend or Brevo (`RESEND_API_KEY`, `BREVO_API_KEY`).

- Cloud control can send its emails over HTTPS (Brevo `BREVO_API_KEY` or Resend `RESEND_API_KEY`), because Railway's Hobby plan blocks outbound SMTP. Brevo works with a single verified sender address, no domain needed.

Pixel attribution. See docs/pixel.md.

- Shopify custom pixel, generated per store under **Setup › Pixel**: paste it into Shopify admin › Settings › Customer events. It sends page views, product views, add to cart, checkout started and checkout completed with the page, UTM tags, ad click ids (fbclid, gclid, ttclid, msclkid), referrer and a first-party anonymous visitor id. It reads `init.customerPrivacy` and its updates and sends nothing unless analytics and marketing are allowed.
- `POST /api/pixel`: a public, write-only ingest key per store; only the store's allowed shop addresses (Shopify's sandboxed `Origin: null` is checked by its Referer); rate-limited per address (`PIXEL_RATE_LIMIT`, 240/min) and per store (`PIXEL_STORE_RATE_LIMIT`, 6000/min); 8 KB body limit; strict schema. No query strings, click id values, emails, phones or IP addresses are stored; visitor ids are hashed per store; user agents are cut to 120 characters. Install check with the last event received and refused addresses (one click to allow), key rotation.
- **Attribution** page: orders joined to their journeys by order id, sessions after 30 minutes of inactivity or a new source, a lookback window (default 30 days, 1–90), and five models: first click, last click, last non-direct click, linear and position-based (40/20/40), split in whole cents so they add up to each order exactly. Channel and campaign tables with credited orders, revenue, spend, ROAS, contribution and profit after ads; Meta campaigns matched by `utm_campaign` (id or name) with Meta-reported revenue and ROAS next to the pixel's; unmatched orders on their own line.
- Channel classification from UTM tags, click ids and referrers: Meta, Google, TikTok, Microsoft and Pinterest ads, other paid, email, SMS, affiliates, AI assistants, organic search, organic social, referral, direct.
- Customer journey on every order receipt: a timeline of the visits before the order and each model's credit.
- Data health warnings for the pixel (no events, quiet for 24 hours, refused addresses, match rate under 60 %) on Attribution, Pixel and Data health.
- API: `GET /api/v1/attribution` (`?model=`, `?lookback=`) and `GET /api/v1/attribution/journey?order=`; MCP tools `get_attribution` and `get_order_journey`.
- Privacy: pixel events are a new data category (privacy policy and DPA updated); they are deleted with the store's data, by customer erasure (the events of the browser that placed the orders) and by `DATA_RETENTION_DAYS`.
- Demo: 60 days of generated pixel events for both stores (84 % of orders matched), so Attribution and the journeys look alive. The demo refuses new events.
- Migration `0006_pixel` adds `pixel_settings` and `pixel_events`.

## 0.3.0 (unreleased)

Several stores and team logins. See docs/multi-store.md and docs/teams.md.

- Several stores in one install. Each store has its own Shopify and Meta connections, settings and costs, COGS ledger, other ad spend, digest settings, alert rules and channels, API tokens, sync log and customer pseudonym key. A store switcher at the top of the sidebar; **Stores & currency** to add, rename and delete stores (owner).
- **All stores** on the Overview (`/?view=all`): every store you can see, converted into a reporting currency and added up, with ratios worked out again from the converted totals, a by-store table, and a note naming the rates used. Rates are typed in, or fetched from the European Central Bank's daily reference rates by the cron route (off by default; HTTPS to ecb.europa.eu only, through the same outbound guard as webhooks). Stores without a rate are left out and named.
- Team accounts replace the single admin password. Roles: owner (everything, including team and stores), admin (settings, costs, connections and syncs of their stores), analyst (reports only); access per store or to all stores. Invitations are single-use links that expire after 24 hours, 3 days or 7 days, optionally limited to one email address, optionally emailed through `SMTP_URL`.
- `ADMIN_PASSWORD` is now a bootstrap and recovery secret: while there are no accounts, signing in with any email and it creates the owner; after that it only unlocks `/login/recover`, which resets the owner's password, turns off their two-factor sign-in and ends their sessions.
- Passwords hashed with scrypt (OWASP parameters). Sessions per browser stored as hashes in the database: signing out ends that session, **Sign out everywhere** ends all of them, changing the password ends the others. Optional TOTP two-factor sign-in with ten single-use recovery codes; codes cannot be replayed.
- Audit log of sign-ins (failed ones too), sign-outs and every change to settings, connections, costs, tokens, team and stores, on **Team & audit log**. Pruned with `DATA_RETENTION_DAYS`.
- Wrong passwords and codes are slowed down per address and account, and per account from all addresses; never a lockout.
- The sync, the cron route, the digest, `/api/v1`, MCP, the CSV link and the exports are store-aware: `GET /api/v1/stores`, `?store=<id>` on every endpoint, an MCP `list_stores` tool and a `store` argument on every tool. Tokens are scoped to one store or to every store their creator can see, and never read more than the creator can still see.
- Demo: two stores (the coffee store and a small EU tea store in EUR with VAT included), the switcher and the All stores view at a labelled, typed-in rate.
- Migration `0005_multistore_teams` moves an existing install into store 1 (named after the Shopify shop), keeps every row and existing tokens (now reading store 1), and moves the default theme to install-wide settings. Tested on PGlite and Postgres 16. The upgrade signs every browser out once; the first sign-in afterwards with an email and `ADMIN_PASSWORD` creates the owner.
- CI: the Landing page workflow is skipped while the repository is private, instead of failing.

## 0.2.0 (unreleased)

The v1.1 feature set. `docs/` has a page for each of the larger features.

- Daily digest and alerts: yesterday's P&L as a plain-text receipt (vs the 7-day average, top and bottom product, losing campaign) to email (SMTP), Slack, Discord or Telegram. Alert rules: net profit below a line, MER below break-even, ad spend spike, sync failing or stale, variants sold without a cost. Sent once a day from `POST /api/cron/sync` after an hour you choose; **Send test** per channel; a log of the last 20 messages. Destinations are encrypted with `APP_SECRET`; webhook hosts are allow-listed. The demo shows previews and never sends. New environment variables: `SMTP_URL`, `SMTP_FROM`. See docs/digest.md.
- Data health page: variants without any cost, failed and stale syncs, days where Shopify's order totals differ from net revenue + tax (with the difference and links to the orders), Meta spend on days without orders.
- Orders page and a receipt per order: every step from gross sales to profit after its share of the day's ad spend, with the cost source of each line, the shipping and fee rules used, and refunds.
- Products: break-even ROAS and max CPA per product and variant, from the product's margin after COGS and its share of shipping, fulfilment and payment fees.
- Other ad spend: daily spend (with optional conversions and value) for Google, TikTok, Microsoft (Bing), Pinterest or other channels, typed in or imported from CSV. Included in ad spend, MER, CAC, net profit, cohort CAC and the Ads page, which gains a channel column and a channel filter. Meta ROAS is now Meta purchase value ÷ Meta spend only.
- COGS ledger: dated unit costs per variant; each order uses the cost valid on its order day. A Shopify cost change becomes a dated entry at the next sync. CSV import and export (the export doubles as a template). The upgrade adds today's Shopify costs as the first entries; older orders keep their first-synced cost. See docs/cogs-ledger.md.
- Why profit changed: the change in net profit against the previous period split into orders, revenue per order, refunds, COGS, shipping, fees, ad spend and fixed costs, computed in cents so it adds up exactly. Optional plain-language summary from Ollama or an OpenAI- or Anthropic-compatible endpoint (off by default; sends only the bridge totals; key encrypted). The demo shows a labelled example.
- Read-only API: hashed, revocable tokens created under **API & MCP**; `GET /api/v1/summary`, `daily`, `daily.csv` (accepts `?token=` for Google Sheets `IMPORTDATA`), `products`, `campaigns`, `cohorts`, `profit-change`. See docs/api.md.
- MCP server: `POST /api/mcp` (streamable HTTP, token required) and a dependency-free stdio bridge, `npx openmargin-mcp` in the repository (`bin/openmargin-mcp.mjs`), with the tools `get_profit_summary`, `get_daily_pnl`, `get_products`, `get_campaigns` and `explain_profit_change`.
- Outbound requests to user-supplied URLs (webhooks, model endpoints) follow no redirects, time out, cap the response size and check every resolved address against private and link-local ranges at connect time.
- Web app manifest and icons, so the dashboard can be installed to a phone's home screen. The Docker image now ships the `public/` folder.
- CSV exports prefix text cells that start with `=`, `+`, `-` or `@`, so spreadsheets do not run them as formulas.
- Three themes, picked per browser in Settings > Appearance (or for the whole install with `DEFAULT_THEME`), each in light and dark: **Till** (thermal receipts on Klein blue, the default), **Halo** (frosted glass with a profit ring: revenue is the circle, each cost carves a grey slice, the jade arc left is profit) and **Meter** (an aluminium instrument with a dot-matrix profit readout, a needle dial for MER against break-even, products as faders and campaigns as level meters). Fonts are self-hosted (OFL). The Overview intro plays once per browser session and never with reduced motion.
- Privacy: Shopify customer IDs are stored as keyed hashes (existing installs are converted at the next start; no names, emails or addresses were ever fetched). New **Data & privacy** panel in Settings: erase one customer by Shopify ID, delete all synced data, or delete everything. `DATA_RETENTION_DAYS` deletes old orders and ad rows after each scheduled sync.
- Security hardening from the pre-launch audit: signing out now invalidates every session (a copied cookie stops working); `APP_SECRET` can be rotated with `APP_SECRET_PREVIOUS`; HSTS and cross-origin isolation headers; `/api/v1` and `/api/mcp` are rate-limited (`API_RATE_LIMIT`), MCP batches are capped and internal errors are no longer returned to the client; Meta paging links are only followed on graph.facebook.com; gateway and shipping names from the settings form can no longer touch `Object.prototype`; CSV downloads are never cached; `HOSTED=true` blocks private-network model endpoints for hosted installs. Signing out, or upgrading to this version, signs every browser out once.
- Legal: `docs/legal/` (privacy policy, terms, DPA with sub-processors, cookie notice, refund policy, acceptable use) for OpenMargin Cloud, published under `/legal/` on the website; `THIRD_PARTY_LICENSES` generated by `scripts/third-party-licenses.mjs` and shipped in the Docker image.
- Demo store: two dated supplier price changes, Google and TikTok spend, a tip on every 97th order (shows up in the reconcile view), example channels, alert rules and an API token. An existing demo database is regenerated on upgrade.

## 0.1.0 (unreleased)

First public release.

- Overview: net profit after COGS, shipping, payment fees, ad spend and fixed costs, with a daily profit chart, a revenue-to-profit waterfall, MER, break-even MER, CAC and new-customer ROAS.
- Ads: Meta campaigns, ad sets and ads with Meta-reported ROAS next to ROAS capped at store revenue, and an estimated profit per campaign.
- Products: gross profit, margin and refund rate per product and variant, with COGS frozen at the first sync (a backfill uses today's unit cost; orders synced later keep their own).
- Customers: monthly cohorts with 30/60/90-day revenue per customer, repeat rate, CAC per month and 90-day LTV:CAC.
- Costs & settings: payment fee rules per gateway, carrier cost per shipping method, fulfilment cost, fixed costs, default COGS %.
- Daily P&L CSV export.
- Connectors: Shopify Admin GraphQL API 2026-10 (Dev Dashboard client credentials or an Admin API token) and Meta Marketing API v25.0.
- Embedded database (PGlite) by default, Postgres with `DATABASE_URL`. Docker image and Compose file.
- Read-only demo store: `npm run demo`.
- Login: the session cookie is Secure only over HTTPS, so plain-HTTP home servers work; repeated wrong passwords are slowed down per address (`TRUST_PROXY` for reverse proxies) instead of locking the admin out; changing the password signs everyone out.
- Sync: halves the Shopify orders page when a query is refused as too expensive, marks runs cut off by a restart as interrupted, and reads refunds with more than 20 lines in full.
