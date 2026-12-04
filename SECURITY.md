# Security

## Reporting a vulnerability

Please report security problems privately through GitHub:
[Security › Report a vulnerability](https://github.com/Insipid5/openmargin/security/advisories/new).
Do not open a public issue. You should get a first reply within a few days.

## Supported versions

Only the latest release and the `main` branch get security fixes.

## How OpenMargin protects your data

- Shopify and Meta credentials, digest webhook URLs, Telegram bot tokens and the optional summary model's API key are encrypted with AES-256-GCM (key derived from `APP_SECRET`) before they are stored, and are never sent to the browser.
- Every page, data loader and API route checks the admin session; the e2e suite checks that unauthenticated page, RSC and API requests return no data.
- Read-only API tokens (`/api/v1`, `/api/mcp`) are stored as SHA-256 hashes, shown once and revocable. A token can only read reports through the same data loaders as the pages; every action that changes data still needs the admin session. Only `/api/v1/daily.csv` accepts the token in the URL (for spreadsheets).
- Requests to user-supplied URLs (Slack and Discord webhooks, Telegram, model endpoints) follow no redirects, time out, cap the response at 1 MB and refuse private and link-local addresses, checked on every resolved address at connect time. Webhook hosts are allow-listed. Only a local Ollama endpoint may use a private address; cloud metadata addresses are always refused.
- Wrong passwords slow logins down instead of locking anyone out: after 3 failures from one address, each further attempt from it waits 1 second, doubling up to 30 seconds, one at a time; per account from all addresses, each attempt waits on its own (at most 10 seconds, skipped on a browser that has signed in to that account before), so guessing at someone's email cannot queue them out; after 100 failures overall, every attempt waits 2 seconds more. The right password is always accepted. Behind a reverse proxy, set `TRUST_PROXY` so the address comes from the part of `X-Forwarded-For` a visitor cannot forge (see [docs/environment.md](docs/environment.md)).
- `ADMIN_PASSWORD` must be at least 12 characters, a production server refuses to start without `APP_SECRET`, and changing the password signs every browser out. So does signing out: sessions are signed with a counter that moves on at sign-out, so a copied cookie stops working. `APP_SECRET` can be rotated with `APP_SECRET_PREVIOUS`.
- No customer names, emails, phone numbers or addresses are requested from Shopify. Customer IDs are replaced by a keyed hash (HMAC-SHA-256, random secret per install, stored encrypted) before they are saved; installs that synced before this are converted at the next start. Settings › Data & privacy erases one customer, deletes all synced data or deletes everything, and `DATA_RETENTION_DAYS` deletes old records automatically.
- `/api/v1` and `/api/mcp` are rate-limited per address (300 requests a minute by default), MCP batches are capped at 20 messages, and internal errors are logged, not returned.
- Two write paths are open to the internet, each with a per-store, write-only key that can add one kind of data to its own store and read nothing: `/api/pixel` (storefront events, also checked against the shop's addresses) and `/api/ingest/ads` (daily Google Ads campaign spend from the store's generated script; [docs/google-tiktok.md](docs/google-tiktok.md)). Both are rate-limited per address and per store, size-limited and strictly validated, refuse writes in the demo, and stop accepting a key as soon as it is replaced. The ingest key is found by its SHA-256 hash and kept encrypted.
- Imports (Import & export) need an owner or admin session; files are parsed with the same code in the browser (preview) and on the server, at most 2 MB and 20,000 rows, and every import can be undone. The full export needs a signed-in session and leaves out every credential.
- Meta paging links are followed only on `https://graph.facebook.com`, so the access token cannot be sent anywhere else.
- With `HOSTED=true` (running OpenMargin for other people) the local-Ollama exception is off: no user-supplied URL can reach a private address.
- Shop domains must end in `.myshopify.com`, so credentials are only ever sent to Shopify.
- Responses carry a Content-Security-Policy, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Cross-Origin-Opener-Policy: same-origin` and a strict referrer policy. `script-src` still allows inline scripts (Next.js needs them without a nonce); the app never renders user-supplied HTML.
- No telemetry: the app only talks to the Shopify and Meta APIs you connect, to digest channels and a summary model you add yourself, and, only when an ad account's currency differs from its store's (or you switch on daily rates for All stores), to the European Central Bank's public rate file at `www.ecb.europa.eu`, which receives no data about your store. That request is HTTPS only, to that one host, with no redirects (`src/lib/fx-daily.ts`).
- Dependencies: `npm audit` reports 0 vulnerabilities as of 3 Dec 2026; CI fails on any high or critical advisory.
