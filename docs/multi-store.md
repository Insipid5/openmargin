# Several stores

<picture><source media="(prefers-color-scheme: dark)" srcset="images/all-stores-dark.png"><img alt="All stores: the demo's coffee store (USD) and tea store (EUR) combined in USD at 1 EUR = 1.08 USD, as one profit receipt with a daily chart and KPI tiles" src="images/all-stores-light.png" width="100%"></picture>

From 0.3.0 one install holds several stores. Each store has its own:

- Shopify and Meta connections, sync log and sync cursor;
- costs and settings (currency, timezone, fees, shipping, fixed costs, default COGS %), COGS ledger and other ad spend;
- digest settings, alert rules and channels;
- API tokens (or tokens for all stores, see below) and its own customer pseudonym key.

Its data is kept apart: every row carries its store, every query is filtered by it, and an order or product id in one store never matches another store's.

## Adding and switching

The owner adds stores under **Stores & currency** (name, currency, timezone; connecting Shopify later replaces currency and timezone with the shop's). The new store opens on **Connections**. Rename or delete stores there too; deleting removes the store with all its data, connections, channels and its API tokens. The last store cannot be deleted (use **Costs & settings › Data & privacy** instead).

Everyone switches stores at the top of the sidebar. Each person only sees the stores they have access to ([teams.md](teams.md)). The choice is remembered per browser.

The scheduled call to `/api/cron/sync` syncs every store, then sends each store's digest when it is due (the subject names the store when there is more than one).

## All stores

With access to two or more stores, the switcher offers **All stores, combined** (`/?view=all`): the Overview for every store you can see, added up in one **reporting currency**.

- Each store's money amounts are multiplied by that store's rate into the reporting currency, then added. MER, margin, break-even MER, CAC and AOV are worked out again from the converted totals, never averaged.
- Days are each store's own calendar days: the range Dec 1 – Dec 7 means those dates in each store's timezone.
- New customers are added up per store: someone who bought in two stores counts twice.
- A note above the numbers names the rates and where they came from. A store without a rate is left out and named.
- The **By store** table shows each store in its own currency next to its converted net revenue.

Only this view converts. Every other page shows one store in its own currency.

### Rates

**Stores & currency › Reporting currency and rates** (owner):

- **Reporting currency**: three letters, e.g. `USD`.
- **Rates**: for each other store currency, "1 EUR = 1.08 USD". Rates are stored together with the currency they are quoted in; when you change the reporting currency, save it first and then enter rates into it.
- **ECB rates**: tick **Fetch the European Central Bank's daily reference rates** to have the cron route fetch `https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml` about twice a day, or press **Fetch ECB rates now**. Cross rates are worked out from the euro rates. The fetch goes only to that host, over HTTPS, with no redirects, a 15-second timeout and a 1 MB cap, and refuses private addresses (the same guard as webhooks). Nothing about your stores is sent. Currencies the ECB does not quote keep the rate you typed. It is off by default.

One rate per currency is used for the whole range, not a rate per day, so a long range is an approximation when rates moved. The demo uses a typed-in 1 EUR = 1.08 USD, and says so.

## API, MCP and the CSV link

- `GET /api/v1/stores` lists the stores a token (or session) may read and the default one.
- Every other endpoint takes `?store=<id>`; without it, a token reads its own store, and a session reads the store picked in the sidebar.
- MCP has a `list_stores` tool, and every other tool takes an optional `store` argument.
- A token is created for the current store, or (owners and all-store admins) for **every store you can see**. A token never reads more than its creator can still see; asking for another store answers `403`.

See [api.md](api.md).

## Upgrading from 0.2.x

Migration `0005_multistore_teams` runs on start. It creates store 1, named after the connected Shopify shop (else "My store"), and moves everything into it: orders, products, customers, ad rows, costs, the COGS ledger, settings, connections, channels, alert rules, logs and API tokens (existing tokens read store 1 only). The default theme moves to the install-wide settings. Nothing is deleted and no sync starts over. It is tested on PGlite and on Postgres 16 (`tests/v03-migration.test.ts`; set `TEST_DATABASE_URL` to an empty Postgres database to run the Postgres part).
