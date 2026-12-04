# Daily digest and alerts

Every morning OpenMargin can send yesterday's numbers as a plain-text receipt to email, Slack, Discord or Telegram, and add alerts when something needs a look. Set it up on the **Digest & alerts** page.

```
OpenMargin daily receipt · Tue, 1 Dec 2026
--------------------------------------------
Net revenue                        $8,434.20
Cost of goods                     -$3,622.10
Shipping & fulfilment               -$896.30
Payment fees                        -$326.56
Ad spend                          -$2,882.98
Fixed costs                         -$387.95
--------------------------------------------
Net profit                           $318.32
vs 7-day average              $607.85 (-48%)
Orders 102 · MER 2.93x · break-even 2.35x

Top: Single-Origin Sampler         $1,325.40
Bottom: Insulated Travel Tumbl…       $89.20
Losing campaign: Prospecting | Broad | Crea…
  $400.48 spend, est. -$84.02 profit

Alerts
! Net profit $318.32 on 2026-12-01 is below $500.00.
! 1 variant sold without a unit cost (Paper Filters (100)).
```

(From the demo store. The page shows the exact text of the next digest.)

## What is in it

| Line | Where it comes from |
|---|---|
| Net revenue … net profit | The same formulas as the overview, for yesterday in the store's timezone. Fixed costs are one day's share of the monthly amount. |
| vs 7-day average | Average daily net profit over the 7 days before yesterday. |
| Orders, MER, break-even | Yesterday's orders, net revenue ÷ ad spend, and the MER at which ads pay for themselves. |
| Goal | With a monthly profit goal set on [Today](today.md): month to date of the goal, the run-rate forecast and the profit each remaining day needs, the same sentence as the Today page. |
| Top / Bottom | Products with the highest and lowest gross profit yesterday. |
| Losing campaign | Yesterday's campaign (Meta or a manually entered channel) with the worst estimated profit among those whose capped ROAS was below break-even. |

## Alerts

| Alert | Fires when | Threshold |
|---|---|---|
| Net profit below | Yesterday's net profit is below the amount | Store currency, default 0 |
| MER below break-even | Yesterday's MER was below the break-even MER (ads lost money after product, shipping and fees) | — |
| Ad spend spike | Yesterday's ad spend is more than this % above the 7-day daily average | %, default 50 |
| Sync failing | A connected source's last sync failed, or it has not synced for this many hours | Hours, default 24 |
| Missing COGS | Variants sold in the last 7 days have no unit cost (no Shopify cost, no ledger entry) | — |

With the digest switched on, alerts appear at the end of it. With the digest off, enabled alerts are still sent on their own when they fire.

## Scheduling

There is no scheduler inside the app. The digest goes out from the same cron call as scheduled syncs:

```bash
curl -X POST "$APP_URL/api/cron/sync" -H "Authorization: Bearer $CRON_SECRET"
```

Call it about once an hour. On each call, after the sync, the digest is sent if the current hour in the store's timezone is at or after the hour you picked, and it has not been sent for yesterday yet. It is sent once per day, even if the sync failed (a failing sync is one of the alerts). The response includes what happened, for example `"notifications": {"status": "skipped", "reason": "Already sent for 2026-12-01."}`.

**Send test** sends yesterday's digest to one channel straight away.

## Channels

| Channel | What you need | Notes |
|---|---|---|
| Slack | An [incoming webhook](https://api.slack.com/messaging/webhooks) URL (`https://hooks.slack.com/services/…`) | Sent as a code block. |
| Discord | A channel webhook URL (`https://discord.com/api/webhooks/…`) | Sent as a code block, cut at Discord's 2,000-character limit. |
| Telegram | A bot token from [@BotFather](https://t.me/BotFather) and a chat ID | Send the bot a message first (or add it to the group), then use your user ID, the group ID (`-100…`) or `@channelname`. Sent as `<pre>` text. |
| Email | `RESEND_API_KEY` or `BREVO_API_KEY` (HTTPS, for hosts that block SMTP such as Railway Hobby) or `SMTP_URL`, plus `SMTP_FROM`, on the server ([environment.md](environment.md)), and one to ten addresses | Plain text plus an HTML version in a monospaced font. |

Webhook URLs and bot tokens are encrypted with `APP_SECRET` (AES-256-GCM) before they are stored; the page only shows the last characters. Webhook hosts are checked when you add a channel: a Slack channel must be on `hooks.slack.com`, a Discord channel on `discord.com` (or `discordapp.com`). Requests do not follow redirects, time out after 15 seconds, and refuse to connect to private or link-local addresses. Error messages from Telegram never repeat the bot token.

The last 20 messages, with errors, are listed at the bottom of the page.

## Demo mode

The public demo shows the preview and example channels but never sends anything: the buttons are disabled, the cron route answers without sending, and server actions refuse to run.
