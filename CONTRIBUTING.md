# Contributing

Thanks for helping. Bug reports, fixes and new connectors are all welcome.

## Run it locally

```sh
npm install
npm run demo     # dashboard with a generated store at http://127.0.0.1:3000
npm run dev      # empty install, the way a new user sees it (listens on 127.0.0.1 only)
```

No database or API keys are needed: without `DATABASE_URL` the app uses an embedded Postgres (PGlite) in `./data`. Delete that folder to start over. Environment variables are listed in [docs/environment.md](docs/environment.md).

## Before you open a pull request

```sh
npm run lint
npm run typecheck
npm test            # unit tests (Vitest), no network
npm run build
npm run test:e2e    # Playwright against the demo build; run `npx playwright install chromium` once
```

CI runs the same steps.

## Pull requests and deploys

`main` deploys the live demo and the site. Work on a branch and open a pull request; the owner merges it after CI is green. Never push to `main` while the owner is in a form (Shopify, Meta, Railway or Polar setup, a live test): a deploy restarts the app under them and the form's server action fails. Open a pull request instead and say when it can be merged.

## Where things live

| Path | What |
|---|---|
| `src/lib/metrics` | Pure P&L functions (net profit, ROAS, CAC, cohorts). Every formula is unit-tested; change a formula and its test together. |
| `src/lib/shopify`, `src/lib/meta` | API clients and response parsers. Parsers are tested against fixtures in `tests/fixtures`, shaped like the official API docs. |
| `src/lib/sync` | Incremental, idempotent sync into the database. |
| `src/lib/demo` | Deterministic demo store generator. |
| `src/config/brand.ts` | Product name, tagline, URLs and brand colour. Never hard-code the name elsewhere. |
| `src/config/api-versions.ts` | Shopify and Meta API versions. |
| `drizzle/` | SQL migrations, applied automatically on start. |
| `scripts/` | Helper scripts (demo seeding, screenshots, 390 px overflow check, migrations). |
| `site/` | Static landing page. `.github/workflows/pages.yml` publishes it to GitHub Pages on every push to `main` that changes it (Settings › Pages › Source: GitHub Actions). |

## Changing the database schema

Edit `src/db/schema.ts`, then run `npm run db:generate` and commit the new file in `drizzle/`.

## Adding a connector

Write the parser first, against a JSON fixture copied from the provider's documentation, with tests. Then the client (pagination, rate limits, retries), then the sync step. Keep tokens encrypted with `encrypt()` from `src/lib/crypto.ts`.

## Ground rules

- No telemetry, analytics or calls to services the user did not configure. The one exception is the European Central Bank's public rate file, fetched only when an ad account's currency differs from its store's; it receives no store data. A new outbound call needs the same: documented in README, SECURITY.md and the privacy policy.
- UI copy is plain and specific; errors say what happened and how to fix it.
- By contributing you agree that your contribution is licensed under the AGPL-3.0, like the rest of the project.
