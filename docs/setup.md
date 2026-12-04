# Guided setup

`/setup` takes a new install from empty to a profit number you can check against Shopify, in six steps of about 14 minutes together. Every step is checked against what is stored, and **Check again** asks Shopify and Meta live with the saved credentials. Progress is saved per store: close the tab and the page opens at the first step that still needs you. `/welcome` (the old first-run page) redirects here, and every report page sends a store without data here.

| Step | Minutes | Checked | Optional |
|---|---|---|---|
| 1. Your store | 1 | Currency and time zone saved; Shopify's shop currency is the same as the store's | no |
| 2. Connect Shopify | 5 | Credentials work (live on **Check again**); the four Admin API scopes are granted, a missing one named; `read_all_orders` granted (a warning without it: 60 days of orders); first sync: orders found, or the sync's error | no |
| 3. Check costs and revenue | 3 | Variants sold in the last 30 days without a unit cost (green at 0, a warning up to 10 %, a problem above); yesterday's net revenue + tax against Shopify's own order totals, with the difference; shipping methods and payment gateways seen in the orders without a rule of their own | no |
| 4. Connect Meta Ads | 2 | Token works (live on **Check again**), last sync and rows | yes |
| 5. Install the pixel | 2 | Last event less than 48 hours ago | yes |
| 6. Daily digest | 1 | A channel exists and its last send did not fail; the digest is on; a monthly profit goal is set (a warning without one) | yes |

Every warning or problem says what to do and links to the screen where it is fixed: the Shopify Dev Dashboard, Connections, the COGS ledger or the Import page, Costs & settings, Data health, the Pixel page or Digest & alerts. The Shopify and Meta forms are the same as on Connections, with their **Where do I find this?** helpers.

**Score.** Steps weigh 10 (store), 30 (Shopify), 25 (costs), 15 (Meta), 10 (pixel) and 10 (digest). A step counts when none of its checks is a problem or still to do; warnings do not hold it back. A skipped optional step leaves the total, so the score is the share of the steps you chose that are done. The page shows the minutes left for the open steps.

**Finish.** The last step's button marks setup finished and opens [Today](today.md).

**API.** `GET /api/v1/setup` (and the MCP tool `get_setup_status`) returns the same steps, checks and score from what is stored; it never calls Shopify or Meta. See [api.md](api.md).

## What is verified

The checks are unit-tested (`tests/v05-today-setup.test.ts`) and the page runs end to end on the demo and on a password-protected install, on PGlite and on Postgres 16 (`e2e/v05-*.spec.ts`). The live **Check again** makes the same read-only calls as Connecting does (Shopify's `shop` query with its granted scopes, Meta's ad-account endpoint). Those calls ran against a Shopify development store on 3 Dec 2026; the setup page's own live check has not been run against a live store yet.
