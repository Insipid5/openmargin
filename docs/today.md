# Today

`/today` is one screen for an owner who does not read dashboards: what the store kept yesterday, whether the month is on pace for a profit goal, and the return today's ads need. It is the first item in the menu. **Make Today my start page** sends `/` (where a sign-in lands) to Today for that store; the Overview stays one click away in the menu.

## What it shows

- **Yesterday's receipt**: net revenue, cost of goods, shipping and fulfilment, payment fees, ad spend, fixed costs and what was kept, next to the average of the 7 days before. Below it, today so far.
- **This month**: net profit of the finished days (the 1st to yesterday), the goal, a bar of the goal reached with a mark for how much of the month is gone, and the pace.
- **Ad return you need today**: the MER (revenue ÷ ad spend) at which today's ads break even, and the MER that keeps the month on the goal's pace.
- **Needs you**: at most three things, most urgent first, each linking to where it is fixed: a failing or stale sync, the Google Ads Script gone quiet for two days, yesterday's MER below break-even, profit under the alert line, products sold without a cost, an ad spend spike. Every alert kind is checked here, also kinds switched off for the digest.
- **Monthly profit goal**: one number per store, net profit after every cost. Empty removes it; without a goal the page shows no pacing.

Each theme draws the top of the page its own way: Till prints a slip, Halo shows yesterday's ring and a goal ring, Meter a dot-matrix readout, an LED strip for the month and a dial for the MER needed.

## How it is worked out

`src/lib/today.ts`, unit-tested in `tests/v05-today-setup.test.ts`:

| Figure | Formula |
|---|---|
| Finished days | the 1st up to yesterday (0 on the 1st) |
| Run rate | month to date ÷ finished days × days in the month. No forecast model beyond this; on the 1st there is none. |
| Need per day | (goal − month to date) ÷ days left including today, never below 0 |
| Pace | reached (month to date ≥ goal), on pace (run rate within 2 % of the goal), ahead, behind, or "first day" |
| Contribution rate | this month's (net revenue − COGS − shipping − fees) ÷ net revenue; the last 7 days' when the month has no revenue yet |
| Ad budget today | ad spend per day, averaged over the 7 days up to yesterday |
| Revenue needed | (profit needed + ad budget + fixed costs per day) ÷ contribution rate |
| Break-even MER | revenue needed with profit needed = 0, ÷ ad budget |
| MER for the goal | revenue needed with profit needed = need per day, ÷ ad budget |

Example: on the 11th of a 30-day month (10 finished days) with 4,000 kept and a 15,000 goal, the run rate is 12,000, the page needs 550 a day for the 20 days left, and at 1,000 of ads, 100 of fixed costs a day and 40 % contribution the goal needs 4,125 of revenue today: an MER of 4.13×.

## Digest

With a goal set, the daily digest adds the same line as the page, e.g. `Goal: Month to date $4,000.00 of $15,000.00 (27%), on pace for $12,000.00. Need $550.00 a day.` It is worked out for the morning after the digest's day, with the same inputs and formula as Today.

## API and MCP

`GET /api/v1/today` and the MCP tool `get_today` return yesterday, today so far, the month (goal, month to date, run rate, need per day, status and the sentence) and the ad return (budget, contribution rate, break-even and goal MER and revenue), plus the issues. See [api.md](api.md).
