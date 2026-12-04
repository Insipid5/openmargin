# Google Ads and TikTok Ads spend without API approval (beta)

OpenMargin syncs Meta. For Google Ads and TikTok Ads a synced API connection needs approval that each self-hoster would have to get on their own: a Google Ads developer token, and a TikTok developer app that TikTok reviews. Instead, spend arrives two ways that need nobody's approval. Both are **beta: not yet run in a live Google Ads or TikTok account.**

Spend from either way is ad spend like any other: it counts in ad spend, MER, CAC and net profit, campaigns show on the Ads page against break-even, and amounts in another currency than the store's are converted at each day's ECB rate (typed-in rates where the ECB has none). It is total account spend per campaign, not only the spend an attribution tool assigns to orders.

## Google Ads: a script in your own account

**Other ad spend › Google Ads: daily spend by script › Create the script** generates a [Google Ads Script](https://developers.google.com/google-ads/scripts) for the store. In Google Ads:

1. Tools › Bulk actions › Scripts › **+** (new script). Delete the sample code and paste the script.
2. **Authorise**, then **Preview**: the log should end with `OpenMargin answered 200`. **Save**.
3. Set **Frequency** to **Daily**, at an hour after midnight in the account's time zone.

Each run reads the account's own campaign report (`AdsApp.report`, GAQL `FROM campaign`, `segments.date` for today and the 7 days before) and sends cost, clicks, impressions, conversions and conversion value per campaign and day, in the account's currency, to this install. It changes nothing in Google Ads. Days sent again replace what OpenMargin has for them, so late conversions are corrected and nothing is counted twice. Data health and Today warn when no push has come for two days.

What Google documents and the script relies on:

- `UrlFetchApp.fetch` can send a `POST` with a JSON payload (`contentType: "application/json"`) to an external address, and `muteHttpExceptions` returns error answers instead of throwing ([Third-party APIs](https://developers.google.com/google-ads/scripts/docs/features/third-party-apis)).
- Reports are read with `AdsApp.report(query).rows()` and `row["metrics.cost_micros"]` ([Reports](https://developers.google.com/google-ads/scripts/docs/concepts/reports)).
- Limits: a script runs at most 30 minutes ([Limits](https://developers.google.com/google-ads/scripts/docs/limits)); URL fetches are capped at 20,000 a day (100,000 for Google Workspace accounts), 50 MB per request and 2 KB of URL ([Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)). The script makes one request per 2,000 campaign days, so a daily run uses one or a few.

Not verified yet: a run in a live Google Ads account (the script is tested against stand-ins for `AdsApp`, `UrlFetchApp`, `Utilities` and `Logger` in `tests/v05-ad-ingest.test.ts`, and its payload against the real endpoint in the e2e suite). Campaigns with no impressions on a day are not in Google's report; a day on which no campaign spent anything sends nothing, so an earlier value for that day stays.

### The ingest address

The script posts to `POST /api/ingest/ads?k=omi_…`. The key works like the pixel's:

- It is per store and write-only: it can add Google spend to its own store and nothing else, and reads nothing back. **New key** replaces it; the old script is refused from then on. Only a SHA-256 hash is used to find the store; the key itself is stored encrypted with `APP_SECRET` so the script can be shown again.
- Rate limits: 30 requests a minute per address (`AD_INGEST_RATE_LIMIT`) and 12 per store (`AD_INGEST_STORE_RATE_LIMIT`).
- Size: at most 1 MB and 5,000 campaign days per request; `Content-Type` must be JSON.
- Validation: the body must be `{ v: 1, source: "google_ads_script", currency: "EUR", account?, rows: [{ date, campaignId, campaign, cost, clicks?, impressions?, conversions?, value? }] }`; dates `YYYY-MM-DD`, not in the future (one day of slack for time zones) and not more than 400 days old; amounts from 0 to 1,000,000,000. A refused push is shown on the Other ad spend page with the reason.
- The public demo refuses every write.

Answers: `200 {"ok":true,"days":…,"campaigns":…}`, `400` invalid body, `401` unknown key, `403` demo, `405` not POST, `413` too large, `415` not JSON, `422` no exchange rate for the currency, `429` rate limit (with `Retry-After`).

The account's days are its own time zone's; if that differs from the store's, a few hours of spend can land on the neighbouring day, as with Meta.

## TikTok, Microsoft and Pinterest: the report file

Download a campaign report broken down by day as CSV and drop it on **Import & export** (or **Other ad spend › Import a report**). The format is recognised (TikTok Ads Manager, Google Ads, Microsoft Advertising, Pinterest, Triple Whale's ads table), the channel is set, and campaigns are stored like the script's: days in the file replace what is stored for them, so importing an overlapping report again does not add. See [switch.md](switch.md) for the columns read.

TikTok Ads Manager can [schedule a custom report](https://ads.tiktok.com/help/article/create-scheduled-reports) and email it to up to five addresses, about 5–6 hours after the day ends; download the file from the email and drop it on the Import page. Export CSV, not XLSX.

## Why there is no TikTok API connection

The TikTok Marketing API can be used with your own developer app, but the app has to be submitted for review, which TikTok says can take up to seven business days, and an advertiser authorises it through a redirect that returns a one-hour, single-use `auth_code` that is exchanged for a long-term token ([how a token is obtained](https://docs.owox.com/packages/connectors/src/sources/tik-tok-ads/credentials), [TikTok for Developers](https://developers.tiktok.com/doc/obtain-access-token-for-apis)). That review and the token exchange could not be tested here, so OpenMargin does not ship a TikTok connection; the report file covers the need. A Google Ads API connection is left out for the same reason (it needs a developer token with Basic access).

## Code

`src/lib/ads-ingest/script.ts` (generator), `payload.ts` (validation), `ingest.ts` (endpoint logic), `campaign-spend.ts` (storing days and their totals), `src/app/api/ingest/ads/route.ts`. Tests: `tests/v05-ad-ingest.test.ts`, `e2e/v05-auth.spec.ts`.
