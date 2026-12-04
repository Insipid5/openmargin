# Environment variables

Every variable is optional for local development: `npm install && npm run dev` works with none of them.
In production (`npm start`, Docker, Railway) `APP_SECRET` is required, and the server refuses to start without it.

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | empty | Postgres connection string. Leave empty to use the embedded database (PGlite) stored in `DATA_DIR`. |
| `DATA_DIR` | `./data` | Where the embedded database and the development secret live. Must be on a persistent disk or volume when `DATABASE_URL` is empty. |
| `APP_SECRET` | generated into `DATA_DIR` in development only | Encrypts Shopify and Meta tokens (AES-256-GCM) and signs the login cookie. Required in production, at least 32 characters. Generate with `openssl rand -base64 32`. To change it without losing stored credentials, see `APP_SECRET_PREVIOUS`. |
| `ADMIN_PASSWORD` | empty | At least 12 characters. While there are no accounts, signing in with any email and this password creates the owner account. After that it is not a login any more, only the owner's recovery path at `/login/recover` (reset the owner's password, turn off their two-factor sign-in, end their sessions). In production without accounts and without it, the app shows a locked login and no data. In development without either, anyone who can reach the server can use the app; `npm run dev` listens on 127.0.0.1 only. See [teams.md](teams.md). |
| `CRON_SECRET` | empty | Bearer token for `POST /api/cron/sync`. Empty switches the endpoint off. The same call sends the daily digest and alerts when they are due ([digest.md](digest.md)). Stores sync four at a time, each up to 4 minutes before the answer moves on; `?async=1` starts the sweep in the background and answers `202` at once. |
| `SMTP_URL` | empty | SMTP server for the email digest, as a URL: `smtps://user:password@smtp.example.com:465` (TLS) or `smtp://user:password@smtp.example.com:587` (STARTTLS). URL-encode special characters in the password. Empty: email channels cannot send; Slack, Discord and Telegram still work. |
| `SMTP_FROM` | `OpenMargin <no-reply@localhost>` | Sender of the email digest and invitations, e.g. `OpenMargin <profit@example.com>`. `MAIL_FROM` works too. Most providers only accept a sender address they have verified; required with an API key below. |
| `RESEND_API_KEY` | empty | Send email through Resend's HTTPS API instead of SMTP (Railway's Free, Trial and Hobby plans block SMTP ports). Resend sends only from a verified domain. Wins over `BREVO_API_KEY` and `SMTP_URL`. |
| `BREVO_API_KEY` | empty | Send email through Brevo's HTTPS API (`xkeysib-…`). Brevo lets one verified sender address (even a Gmail address) send without a domain. Wins over `SMTP_URL`. |
| `DEMO` | `false` | `true` serves a public, read-only demo store with generated data. |
| `COOKIE_SECURE` | follows the request | Secure flag on the login cookie. Empty: set only when the request came over HTTPS, directly or with `X-Forwarded-Proto: https` from a reverse proxy, so signing in over plain HTTP on a home network (`http://nas.lan:3000`) works. `true` or `false` forces it. |
| `DEFAULT_THEME` | `till` | Theme for browsers that have not picked one: `till`, `halo` or `meter`. An admin can override it in Settings > Appearance; each browser can still pick its own (saved in a cookie). |
| `TRUST_PROXY` | `0` | Number of reverse proxies in front of the app: `0` when browsers connect directly, `1` behind Caddy, nginx, Traefik or Railway, `2` behind Cloudflare plus a proxy. The login throttle reads the visitor's address that many entries from the right of `X-Forwarded-For`, the part a visitor cannot forge. |
| `APP_SECRET_PREVIOUS` | empty | Earlier `APP_SECRET` values, comma-separated. Stored credentials that the current secret cannot decrypt are tried with these, so you can rotate `APP_SECRET`: set the new value, move the old one here, restart, then reconnect or re-save each credential and remove the old value. Rotating signs every browser out. |
| `HOSTED` | `false` | Set to `true` when you run OpenMargin for other people (a hosted service). The person signing in is then not the owner of the server's network, so a summary model on a private or loopback address (local Ollama) is refused; only public `https` endpoints are allowed. |
| `DATA_RETENTION_DAYS` | empty (keep everything) | After each scheduled sync (`/api/cron/sync`), delete orders, refunds, ad rows, pixel events and logs older than this many days, and customers left without orders. Leave empty to keep all history. Cohort reports need at least 120 days. |
| `API_RATE_LIMIT` | `300` | Requests per minute one address may make to `/api/v1` and `/api/mcp` before it gets `429`. |
| `PIXEL_RATE_LIMIT` | `240` | Pixel events per minute one address may send to `/api/pixel` (the address is hashed, kept in memory only). |
| `PIXEL_STORE_RATE_LIMIT` | `1200` | Pixel events per minute one store may receive from all addresses together. |
| `PIXEL_VISITOR_RATE_LIMIT` | `60` | Pixel events per minute from one visitor id of one store. |
| `PIXEL_DAILY_CAP` | `200000` | Pixel events stored per store per UTC day; past it events are refused and Data health warns. |
| `NEXT_DEPLOYMENT_ID` | the commit on Railway | Build-time id that tags the app's assets and requests, so a browser tab from the previous version reloads once after an update instead of failing ("The app was updated"). Railway sets one by itself; for Docker builds elsewhere pass it: `docker build --build-arg NEXT_DEPLOYMENT_ID=$(git rev-parse HEAD) .` (Compose passes the value from the project's env file). Without it updates still work; an open tab just shows an error until it is reloaded. |
| `AD_INGEST_RATE_LIMIT` | `30` | Requests per minute one address may send to `/api/ingest/ads` (the Google Ads Script; [docs/google-tiktok.md](google-tiktok.md)). |
| `AD_INGEST_STORE_RATE_LIMIT` | `12` | Pushes per minute one store may receive at `/api/ingest/ads`. |
| `PIXEL_RETENTION_DAYS` | `400` | Pixel events older than this are deleted after every scheduled sync, with or without `DATA_RETENTION_DAYS` (minimum 180). |

Slack and Discord webhook URLs, Telegram bot tokens and the API key of an optional summary model are not environment variables: you enter them in the app, and they are stored encrypted with `APP_SECRET`.

### For the stdio MCP bridge (on your own computer, not the server)

`bin/openmargin-mcp.mjs` (`npx openmargin-mcp` in a clone of the repository) reads two variables from the MCP client's configuration. They are not read by the server. See [api.md](api.md#mcp-server).

| Variable | Default | What it does |
|---|---|---|
| `OPENMARGIN_URL` | `http://127.0.0.1:3000` | Where your OpenMargin server is served. |
| `OPENMARGIN_TOKEN` | empty | A read-only API token from **API & MCP** in the app (`om_…`). |

## Template

A commented template is in [`environment.example`](environment.example). Copy it once to `.env` in the project folder and fill it in. Docker Compose passes every variable in it to the app (`env_file`), and `npm start` reads it too (Next.js loads `.env` when it starts):

```sh
cp docs/environment.example .env
# Once, never again: a new APP_SECRET signs everyone out and makes saved credentials unreadable.
sed -i.bak "s|^APP_SECRET=.*|APP_SECRET=$(openssl rand -base64 32)|" .env && rm .env.bak
```

Then set `ADMIN_PASSWORD` in the same file. Variables set in the shell or a process manager win over the file. An empty line such as `DEFAULT_THEME=` counts as not set.
