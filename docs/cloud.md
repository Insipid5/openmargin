# OpenMargin Cloud: cloud control

Cloud control is the small service that turns a Polar purchase into a running, private OpenMargin instance and deletes it after the customer leaves. The owner does nothing per customer. Code: [`cloud/`](../cloud).

## What happens

| Polar event | Cloud control does |
| --- | --- |
| `subscription.created` with status `incomplete` | Records the customer as `awaiting_payment`. Nothing is built. |
| `subscription.created` / `subscription.active` (status `active` or `trialing`) | Records the customer and queues **provision** (below). |
| `subscription.updated` with another product | Changes the plan and sets `OPENMARGIN_PLAN` (plus `PLAN_ENV_*`) on the instance. |
| `subscription.canceled` (cancel at period end) | Status `cancel_scheduled`; emails the customer when the instance stops and how to export data. The instance keeps running; the customer has paid for the period. |
| `subscription.uncanceled` | Back to `active`. Nothing is deleted. |
| `subscription.revoked` (period over, immediate revoke, or failed payments) | Status `pending_deletion`, `deleteAfter = now + DELETION_GRACE_DAYS` (default 14, maximum 30); emails the deletion date and export steps. The instance stays online for the export. |
| Hourly sweep after `deleteAfter` | Deletes the app service, the Postgres service and its volume; emails a confirmation; status `deleted`. |
| Customer subscribes again (same Polar customer) before deletion | The same instance is reattached to the new subscription and kept. |
| Revoked before the instance was ever delivered | Deleted at once (no data to export). |

**Provision**, step by step (every step records the Railway id it got, so a retry resumes where it stopped and never builds twice):

1. Postgres service `om-xxxxxxxx-db`, created empty (nothing runs yet) with the same variables as Railway's Postgres template, `POSTGRES_PASSWORD` from `${{secret(32)}}`.
2. Region `europe-west4-drams3a` (EU West, Amsterdam), a volume at `/var/lib/postgresql/data` in the same region, then the image `ghcr.io/railwayapp-templates/postgres-ssl:18` is connected and deployed.
3. App service `om-xxxxxxxx`, created empty with `NODE_ENV=production`, `HOSTED=true`, `TRUST_PROXY=1`, `OPENMARGIN_PLAN`, `DATABASE_URL=${{om-xxxxxxxx-db.DATABASE_URL}}`, `APP_SECRET=${{secret(48)}}`, `ADMIN_PASSWORD=${{secret(24)}}`, `CRON_SECRET` (see below); EU region; healthcheck `/api/health`; then the GitHub repo (`APP_REPO`, `APP_BRANCH`, default `Insipid5/openmargin@main`) is connected and deployed. Cloud runs the public source, which is what AGPL section 13 asks for.
4. A Railway domain on port 8080: `https://om-xxxxxxxx-production.up.railway.app`. The slug is random, not the customer's name, so URLs give nothing away.
5. Polls `https://…/api/health` every 30 s. When it answers 200: status `active` and the welcome email. If it never does within `HEALTH_TIMEOUT_MINUTES` (30), the job is retried with backoff and then marked `failed`, and the owner gets an email.

`${{secret()}}` is documented by Railway as a *template* function. Cloud control therefore reads the variables back after writing them; any value Railway stored literally (or too short) is replaced at once with one from `node:crypto`. Either way the values are never logged and never stored by cloud control. `SECRET_SOURCE=local` skips Railway's generator altogether.

**Scheduled sync.** Cloud control replaces the per-instance cron service: its hourly sweep checks each running instance's `/api/health` and POSTs `/api/cron/sync` with that instance's `CRON_SECRET`. That secret is `HMAC-SHA256(CONTROL_SECRET, "cron:" + customer id)`, so nothing per customer has to be stored. Set `RUN_INSTANCE_CRON=false` to turn it off.

## Owner sign-in on a new instance

The app's team logins make the first sign-in with `ADMIN_PASSWORD` create the owner account (`src/app/auth-actions.ts`); after that `ADMIN_PASSWORD` is only the recovery path. Cloud control builds on that:

- **Today (fallback, default):** the welcome email holds a one-time link to cloud control, `https://<control>/setup/<token>`. Opening it shows a button; pressing it reads the instance's `ADMIN_PASSWORD` from Railway, shows it once, and burns the link (only `sha256(token)` is stored, and it is deleted on use). GET never burns the link, because mail scanners open links before people do. Links expire after `SETUP_LINK_TTL_HOURS` (168). The customer then signs in at `/login` with **their email address and that password**. On this first sign-in the email they enter becomes the **owner account** of the instance (team logins work that way: the first sign-in with `ADMIN_PASSWORD` creates the owner, with any email), so the welcome email and the one-time page both tell them to use the address they want to sign in with from now on. They then set their own password under Your account; `ADMIN_PASSWORD` stays as the owner's recovery path (`/login/recover`). Teammates are invited later under Team & audit log and sign in with their own email. **/admin › New setup link** rotates `ADMIN_PASSWORD` and sends a fresh welcome email.
- **When the app supports it (`APP_SUPPORTS_BOOTSTRAP=true`):** cloud control also sets `BOOTSTRAP_TOKEN=${{secret(43)}}` on the instance and emails `https://<instance>/setup?token=<BOOTSTRAP_TOKEN>` instead. The interface the app needs:
  - `BOOTSTRAP_TOKEN` (env, optional, at least 32 characters). While no account exists, `GET /setup?token=…` shows a "create owner" form (email, name, password); `POST` checks the token in constant time, creates the owner and records `sha256(token)` as used in the database.
  - After the first owner exists, or once that hash is recorded, the token is refused (410) even if the variable is still set. With `HOSTED=true` and `BOOTSTRAP_TOKEN` set, the "first sign-in with ADMIN_PASSWORD creates the owner" path should be off.
  - The page must not be cached (`Cache-Control: no-store`), must not leak the token in a `Referer` (`Referrer-Policy: no-referrer`), and is rate-limited like `/login`.
- **Plan limits:** instances get `OPENMARGIN_PLAN=founding|growth`, plus any variables in `PLAN_ENV_FOUNDING` / `PLAN_ENV_GROWTH` (JSON, for example `{"OPENMARGIN_MAX_STORES":"3"}`). The app does not read them yet; enforcing a limit (stores, team seats) belongs in the app, reading these variables. Cloud control refuses plan variables that would override `HOSTED`, secrets or `DATABASE_URL`.

## Architecture and why

```
Polar ──webhook──▶ cloud control (Railway service, root /cloud) ──GraphQL──▶ Railway API
                     │  Postgres (schema cloud_control): customers, events, jobs
                     │  Resend (HTTPS) or SMTP: welcome / cancel / deletion emails
                     └─ hourly: deletions due, health, /api/cron/sync on each instance
Customer A: om-aaaa (app) + om-aaaa-db (Postgres + volume)   EU West
Customer B: om-bbbb (app) + om-bbbb-db (Postgres + volume)   EU West
```

- **Plain `node:http`**, TypeScript compiled with `tsc`; runtime dependencies are only `postgres` and `nodemailer` (both already used by the app).
- **Webhook handling** is fast and durable: verify the signature, store the webhook id (duplicates get 200 and do nothing), update the customer row, queue a job, answer 202. Polar wants a 2xx within 10 s and disables an endpoint after 10 failures in a row. If handling fails, the id is forgotten and 500 is returned, so Polar's retry gets another try. Payloads older than the last applied event for that subscription are ignored (out-of-order delivery).
- **Signature**: Standard Webhooks, HMAC-SHA256 over `id.timestamp.body`, 5-minute tolerance, constant-time compare. Both Polar key schemes are accepted (secret base64-decoded after `whsec_` for endpoints made since 2026-09-08; the UTF-8 bytes of the whole `whsec_…` string for older ones), as Polar's own SDK does.
- **Jobs** live in Postgres (`for update skip locked`), so a redeploy loses nothing. Failures retry with backoff (30 s doubling to 1 h) up to 8 attempts; then provisioning is `failed`, a deletion goes back to `pending_deletion` so the next sweep tries again, and the owner is emailed either way.
- **Railway calls**: 429 is retried after `Retry-After`; network errors are retried; a mutation that got a 5xx response is not repeated blindly (Railway's guidance), the job retries it after first looking the resource up by name. GraphQL `errors` are checked on every 200.
- **Cloud control's own state**: a small dedicated Postgres in the Cloud project, schema `cloud_control` (`CONTROL_DB_SCHEMA`). Not the production app's Postgres: that one lives in another Railway project (no private reference across projects) and holds a merchant's store data.

### One project, one environment, one service + one database per customer

Railway offers three token kinds: account, workspace, and **project token** ("scoped to a specific environment within a project", sent as `Project-Access-Token`). The project token is the least privilege available, and the per-customer resources Cloud needs (services, volumes, variables, domains) all live inside one environment. So:

- **Recommended:** a dedicated Railway project `openmargin-cloud` (EU), and a project token for its `production` environment. All customer services go into that environment. The token cannot touch the main `openmargin` project (production app and demo).
- **Not chosen: an environment per customer.** It would give each customer its own private network, but creating environments needs a workspace token, which can also change or delete the production app and every other project in the workspace. Deleting one environment is tidy, but a leaked workspace token would be far worse than a leaked project token.
- **What isolation means here:** each customer has their own app process, their own database with its own random password and its own volume, their own `APP_SECRET`. Instances in one environment share Railway's private network, so an instance could in principle reach another customer's database host; it would still need that database's password, and `HOSTED=true` stops customers from making the app call private addresses (security review finding 3). This matches the DPA's "one instance and one database per customer".
- **Verified live (4 Dec 2026):** a *project* token creates services, volumes, variables and domains, but Railway refuses it the one call that attaches the GitHub repo to the new app service (`deploymentTriggerCreate: Bad Access`). Set an **account token** as `RAILWAY_API_TOKEN` on cloud control: when it is set it is used for every call (the target project and environment default to the ones cloud control runs in), and the project token stays as a fallback. Without it, a new customer waits in `provisioning` and the owner alert says how to finish it by hand (connect the repo once on that service; the job then completes by itself, as the first live customer did). Cloud control only ever deletes service and volume ids it recorded for a customer.

## Environment variables (cloud control service)

Required: `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCTS_FOUNDING` and/or `POLAR_PRODUCTS_GROWTH` (comma-separated product ids), `RAILWAY_PROJECT_TOKEN` (or `RAILWAY_API_TOKEN` + `RAILWAY_TARGET_PROJECT_ID` + `RAILWAY_TARGET_ENVIRONMENT_ID`), `CONTROL_DATABASE_URL`, `BREVO_API_KEY`, `RESEND_API_KEY` or `SMTP_URL`, `CONTROL_ADMIN_PASSWORD` (16+), `CONTROL_SECRET` (32+), `PUBLIC_URL` (or Railway's `RAILWAY_PUBLIC_DOMAIN`).

Optional: `MAIL_FROM`, `OWNER_EMAIL` (failure alerts), `SUPPORT_EMAIL`, `POLAR_PORTAL_URL`, `CONTROL_ADMIN_USER` (default `owner`), `DELETION_GRACE_DAYS` (14; 1-30), `RAILWAY_REGION` (`europe-west4-drams3a`), `RAILWAY_MAX_SERVICES` (50; services one Railway project may hold, two per customer; a provision past it fails with a clear error), `APP_REPO`, `APP_BRANCH`, `APP_PORT` (8080), `POSTGRES_IMAGE`, `SECRET_SOURCE` (`railway`|`local`), `APP_SUPPORTS_BOOTSTRAP`, `SETUP_LINK_TTL_HOURS` (168), `PLAN_ENV_FOUNDING`, `PLAN_ENV_GROWTH`, `RUN_INSTANCE_CRON` (true), `HEALTH_TIMEOUT_MINUTES` (30), `SWEEP_INTERVAL_MINUTES` (60), `WORKER_INTERVAL_SECONDS` (5), `CONTROL_DB_SCHEMA` (`cloud_control`), `TRUST_PROXY` (true), `RAILWAY_API_URL`, `LOG_LEVEL`, `DRY_RUN`, `CONTROL_STATUS_TOKEN` (32+; turns on `GET /status.json`).

**Monitoring.** With `CONTROL_STATUS_TOKEN` set, `GET /status.json` with `Authorization: Bearer <token>` returns counts by status and plan, each instance's slug, plan, status, last health and scrubbed last error, and the open/retrying jobs. No emails, names, Polar or Railway ids. Read-only; failed tokens count toward the admin sign-in limit. Without the variable the route answers 404. oss-forge's `manage` skill reads it hourly.

`DRY_RUN=true` logs every Railway call it would make (operation, ids, variable *names*) instead of making it, treats instances as healthy, and runs without `RAILWAY_*`, `CONTROL_DATABASE_URL` (in-memory state) and `RESEND_API_KEY`/`SMTP_URL` (emails are logged by subject and recipient only).

## Owner setup (once)

1. **Railway project.** New project `openmargin-cloud`. Add a Postgres database to it (this one is for cloud control's own state). Sign Railway's DPA if not done (security review 4.4).
2. **Cloud control service.** In that project: New › GitHub repo › `Insipid5/openmargin`. Settings: Root Directory `/cloud`, Config file `/cloud/railway.json`, Region EU West. Networking › Generate domain. Set the variables:
   - `CONTROL_DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `CONTROL_ADMIN_PASSWORD` = `${{secret(32)}}`, `CONTROL_SECRET` = `${{secret(48)}}` (check in the Variables tab that Railway shows generated values, not the formula; otherwise paste `openssl rand -base64 36` output)
   - `DRY_RUN` = `true` for the first test
3. **Railway token.** Project `openmargin-cloud` › Settings › Tokens › New token, environment `production`. Paste it into the cloud control service as `RAILWAY_PROJECT_TOKEN`. Then also create an **account token** (railway.com/account/tokens, no workspace) and paste it as `RAILWAY_API_TOKEN`: only an account token may attach the GitHub repo to each new customer's service. The target ids default to cloud control's own project and environment.
4. **Polar products.** polar.sh/dashboard/openhub › Products: copy the ids of both Founding member products into `POLAR_PRODUCTS_FOUNDING` (comma-separated) and both Growth products into `POLAR_PRODUCTS_GROWTH`. `POLAR_PORTAL_URL` = `https://polar.sh/openhub/portal`.
5. **Polar webhook.** Settings › Webhooks › Add endpoint: URL `https://<cloud control domain>/webhooks/polar`, format **Raw**, events `subscription.created`, `subscription.active`, `subscription.updated`, `subscription.canceled`, `subscription.uncanceled`, `subscription.revoked`. Copy the secret (`whsec_…`) into `POLAR_WEBHOOK_SECRET`.
6. **Email.** Railway's Free, Trial and Hobby plans block outbound SMTP ports (only Pro allows them), so on Hobby use an HTTPS email API. **No domain:** Brevo (free, 300 emails a day) lets you verify one sender address such as your support Gmail: brevo.com › Senders, domains & dedicated IPs › Senders › Add a sender, click the link Brevo emails you, then SMTP & API › API keys › Generate → `BREVO_API_KEY` (`xkeysib-…`), and `MAIL_FROM` = `OpenMargin Cloud <that address>`. **With a domain:** Resend › API Keys › Create (Sending access) → `RESEND_API_KEY` (`re_…`); Resend sends to customers only from a verified domain. On Railway Pro or another host, `SMTP_URL` = `smtps://user:password@smtp.provider.com:465` works too; Order when several are set: Resend, Brevo, SMTP. `MAIL_FROM` = `OpenMargin Cloud <cloud@yourdomain>`, `OWNER_EMAIL`, `SUPPORT_EMAIL`.
7. **Test** (next section), then set `DRY_RUN=false`. Open `https://<cloud control>/admin` (user `owner`, `CONTROL_ADMIN_PASSWORD`).

The customer services connect to the same GitHub repo, so each push to `main` redeploys every Cloud instance (and cloud control). That is how customers get updates; it also means a broken `main` reaches every customer. Keep CI green before merging.

## Testing end to end with the Polar sandbox

1. Create a sandbox org at **sandbox.polar.sh** with two subscription products (Founding, Growth). Sandbox and production are separate: other product ids, other webhook secret.
2. Deploy a second cloud control service (for example `cloud-control-sandbox`) with the sandbox product ids, a sandbox webhook pointing at it, `DRY_RUN=true`, its own `CONTROL_DB_SCHEMA` (for example `cloud_control_sandbox`).
3. Buy a subscription in the sandbox checkout with card `4242 4242 4242 4242`, any future date, any CVC. Expect in the logs: `webhook processed`, `customer recorded`, ten `dry-run: would call Railway` lines (database service, region, volume, image, deploy, app service, region, repo, deploy, domain), and in /admin the customer `active`. Without `RESEND_API_KEY` or `SMTP_URL` the email is logged by subject only.
4. In the sandbox customer portal: cancel (expect `cancel_scheduled`), resume (`active`), cancel and revoke from the dashboard (`pending_deletion` with a date). Set `DELETION_GRACE_DAYS=1` on the sandbox service to see the deletion the next day.
5. For a real build: set `DRY_RUN=false` on the sandbox service with a project token for a throwaway Railway project, buy again, and wait for the welcome email; open the instance and sign in through the one-time link. Then use /admin › Delete now (type the slug) and check in Railway that both services and the volume are gone.
6. Polar's dashboard shows every delivery and lets you redeliver one: a redelivery must answer 200 `{"duplicate":true}`.

Local runs: `cd cloud && npm ci && npm test` (unit tests; set `TEST_DATABASE_URL` to also run the store tests against Postgres). `npm run dry-run` with the required variables starts the server in dry-run mode.
