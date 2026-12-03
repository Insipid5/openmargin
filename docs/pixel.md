# Pixel attribution

OpenMargin can tie each order to the visits that led to it, with your own Shopify pixel: which channel and campaign brought the buyer, how much revenue and profit each one earned under five attribution models, and how that compares with what Meta reports. Everything stays in your database.

Pages: **Attribution** (reports) and **Pixel** (setup). The order receipt shows each order's journey. API: [`/api/v1/attribution`](api.md#get-apiv1attribution) and the MCP tools `get_attribution` and `get_order_journey`.

## Install (5 minutes)

1. In OpenMargin open **Setup › Pixel**. It shows a script made for the current store, with its own ingest key.
2. Under **Allowed shop addresses**, list every address your shop is served on: its own domain and its `myshopify.com` address, for example `https://coffee.example` and `https://coffee.myshopify.com`. The Shopify shop of a connected store is added for you.
3. In Shopify admin: **Settings › Customer events › Add custom pixel**, name it OpenMargin.
   - **Customer privacy › Permission**: *Required*, with **Analytics** and **Marketing** ticked (Shopify's default for new custom pixels).
   - **Data sale**: *Data collected does not qualify as data sale*.
4. Replace the example code with the script, **Save**, then **Connect**.
5. Check the cookie banner: **Settings › Customer privacy › Cookie banner** (see [Which Shopify settings](#which-shopify-settings-eu-and-non-eu-stores) below).
6. Open your shop in a private window, accept the cookie banner if one shows, view a product. Back on the Pixel page, **Install check** says *Receiving events* and counts events by type.
7. Tag your ads so campaigns can be matched. In Meta Ads Manager, ad level › URL parameters:
   `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.id}}&utm_content={{ad.id}}`
   Campaign ids are matched exactly; campaign names (`{{campaign.name}}`) work too, case-insensitive. Google Ads adds `gclid` by itself (auto-tagging), TikTok adds `ttclid`.

If Shopify serves the pixel from an address that is not on the list, events are refused and the Pixel page lists that address with an **Allow this address** button.

## What the pixel sends and what is kept

The script subscribes to Shopify's standard events `page_viewed`, `product_viewed`, `product_added_to_cart`, `checkout_started` and `checkout_completed`. For each it sends one small JSON body (`POST /api/pixel?k=<ingest key>`, `text/plain`, `keepalive`):

| Field | Kept as |
|---|---|
| Event id and name, time | as sent (a time more than a day off is replaced by the arrival time) |
| Page URL | host and path only; **the query string is dropped**, path segments that look like tokens or email addresses are masked |
| UTM tags (`utm_source`, `_medium`, `_campaign`, `_content`, `_term`) | up to 150 characters each; a value that looks like an email address is dropped |
| Ad click id (`fbclid`, `gclid`/`gbraid`/`wbraid`, `ttclid`, `msclkid`) | **which one** was present, not its value |
| Referrer | host only; dropped when it is the shop itself, an allowed address, Shopify checkout or a payment provider (PayPal, Klarna, Stripe, …) |
| Visitor id (random, kept in the shop's local storage) and Shopify's client id | store-scoped SHA-256 hashes |
| Checkout: order id, checkout token, total and currency | as sent (`checkout_started` / `checkout_completed` only) |
| User agent | from the request header, cut to 120 characters |

Never stored: names, email addresses, phone numbers, postal addresses, IP addresses, payment details. Any other field in the body is ignored. The IP address is used only in memory, hashed, as the key of the rate limit.

## Consent

Shopify runs custom pixels in a sandbox under its [Customer Privacy API](https://shopify.dev/docs/api/customer-privacy). With the permissions above, Shopify starts the pixel only when the visitor's permissions cover analytics and marketing:

- **In the regions where your cookie banner shows**, nothing is allowed until the visitor accepts; then Shopify starts the pixel.
- **Everywhere else**, Shopify allows every purpose by default ("For other regions, the default behavior is to allow all processing purposes"), so the pixel starts on the first page view, with no banner.

The script also reads `init.customerPrivacy` and subscribes to `api.customerPrivacy`'s `visitorConsentCollected`, and stops at once when `analyticsProcessingAllowed` or `marketingAllowed` becomes `false` (a visitor who declines or withdraws consent on the page). A missing value is not treated as a refusal: the script only blocks on an explicit `false` and otherwise relies on Shopify's own gating. (Earlier builds required both to be `true`, which dropped every event where Shopify left them out.)

### Which Shopify settings (EU and non-EU stores)

| | Selling to the EU, EEA, UK or Switzerland | Selling only outside them (US, Serbia, …) |
|---|---|---|
| Custom pixel › **Customer privacy › Permission** | *Required*, **Analytics** and **Marketing** ticked | *Required*, **Analytics** and **Marketing** ticked |
| Custom pixel › **Data sale** | *Data collected does not qualify as data sale* | same |
| **Settings › Customer privacy › Cookie banner** | On. **Use automated settings** (Shopify keeps the regions current), or **Regions › Edit** and tick at least the EU, EEA, UK and Switzerland | Not needed. You may still turn it on for any region |
| What visitors there see | The banner; events start after **Accept** | No banner; events start on the first page view |
| Visitors from the banner's regions when there is **no** banner | Never tracked: consent is required and never given | (does not apply) |

Do not set the permission to *Not required* to get more events: in consent regions that sends data before consent. If you use a cookie-banner app instead of Shopify's own banner, it must pass consent to Shopify's Customer Privacy API (most do); otherwise the pixel never starts in its regions.

**No events?** Open the shop in a private window from where your buyers are, accept the banner if it shows, and view a product. Then check, in this order: the pixel says *Connected* in Customer events; the Pixel page lists no refused address (add it with **Allow this address**); an ad blocker is off; your region is not in the banner's regions without a banner. Shopify's sandbox can send events with `Origin: null` and no `Referer`; OpenMargin then checks the page address inside the event against the allowed addresses.

Visitors who decline, use an ad blocker or buy outside the online store produce orders without a journey. They are reported as **not matched**, never guessed.

## The ingest endpoint

`POST /api/pixel?k=omp_…` (and `OPTIONS` for preflight). The key is public by design (it sits in your shop's pixel) and can only add events to its own store. A request is refused when:

| Check | Answer |
|---|---|
| More than `PIXEL_RATE_LIMIT` (240) requests a minute from one address, counted before the key is looked up | `429` with `Retry-After` |
| Unknown or malformed key | `401` |
| `Origin` (or, when Shopify's sandbox sends `Origin: null`, the `Referer`'s origin, or with no `Referer` the event's page address) is not one of the store's allowed addresses | `403`; the address is listed on the Pixel page |
| More than `PIXEL_STORE_RATE_LIMIT` (1200) events a minute into one store | `429` |
| More than `PIXEL_VISITOR_RATE_LIMIT` (60) events a minute with one visitor id | `429` |
| More than `PIXEL_DAILY_CAP` (200,000) events stored for one store in one UTC day | `429`, and a warning on Data health, Pixel and Attribution |
| Body over 8 KB | `413` |
| Not JSON, or not the schema above | `400` |
| The public demo | `403` |

An accepted event answers `204` with no body and CORS headers for the shop (`Access-Control-Allow-Origin: null` for the sandboxed pixel; the answer carries no data). A retried delivery with the same event id is stored once. **Rotate key** on the Pixel page invalidates it at once (paste the new script into Shopify).

Pixel events are deleted after `PIXEL_RETENTION_DAYS` (default 400, at least 180) by every scheduled sync, whether or not `DATA_RETENTION_DAYS` is set.

### What a stranger can do

The key sits in your shop's pixel, so anyone can read it, and the `Origin` check only binds browsers: a script outside a browser can send any origin. A signature in the snippet would not help, because it would be just as public. So, with your key, a stranger can:

- **Add fake page views and journeys to your store**, at most 60 events a minute per visitor id, 240 a minute per address, 1,200 a minute and 200,000 a day for the whole store. Past the daily cap real events are refused too until the next UTC day; Data health says so. Rotate the key if you see an unexplained spike.
- **Not invent orders or revenue.** Revenue only comes from Shopify. A fake `checkout_completed` counts only when its order id matches a real Shopify order at report time, and then it can at most add touchpoints to that order's journey (it cannot change the order's amount).
- **Not read anything.** The endpoint answers with no data, and the key cannot be used anywhere else (not for the API, not for another store).

## From events to attribution

1. **Join.** An order has a journey when the pixel saw its `checkout_completed` with the same Shopify order id. Events of the same browser are joined by the visitor id and by Shopify's client id, so a checkout that ran with other storage still finds the storefront visits.
2. **Sessions.** A browser's events are cut into sessions after **30 minutes without an event**, and whenever an event arrives with a different source (other UTM tags, an ad click id, an outside referrer), as analytics tools do. Each session is one touchpoint; its channel and campaign come from its first event.
3. **Lookback.** Touchpoints that started within the lookback window (default **30 days**, 1–90 under Pixel; the Attribution page can try 7, 14, 30, 60 or 90) before the order count.
4. **Models** share the order's revenue and contribution between its touchpoints:

| Model | Credit |
|---|---|
| First click | all to the first touchpoint |
| Last click | all to the last touchpoint (usually the session the order was placed in) |
| Last non-direct click (default) | all to the last touchpoint that was not direct; direct only when every touchpoint was |
| Linear | equal shares |
| Position-based | 40 % first, 40 % last, 20 % shared by those in between (50/50 with two, all with one) |

Shares are computed in whole cents with the largest-remainder method, so each order's shares add up to its revenue **exactly**, and so do the channel totals (unit-tested on thousands of random orders).

Revenue is the order's net sales (after discounts, without tax), the same as on the Orders page; refunds are not taken off. **Contribution** is that minus COGS, shipping and fulfilment, and payment fees. **Profit after ads** is credited contribution minus spend, where the spend is known: per channel (Meta synced; Google, TikTok, Microsoft, Pinterest and other channels from **Other ad spend**) and per Meta campaign matched by `utm_campaign`.

### Channels

| Channel | Rule (first match wins) |
|---|---|
| Google Ads, TikTok ads, Microsoft Ads | `gclid` / `ttclid` / `msclkid` on the landing URL |
| Email | `utm_medium` email/newsletter, or `utm_source` Klaviyo, Mailchimp, Omnisend, Shopify Email, …, or a webmail referrer |
| SMS | `utm_medium=sms` or `utm_source` Postscript, Attentive, … |
| Affiliates | `utm_medium` affiliate, partner, influencer, creator |
| AI assistants | `utm_source=chatgpt.com` (ChatGPT adds it), or a referrer from ChatGPT, Perplexity, Gemini, Copilot, Claude |
| Meta ads | `fbclid`, unless `utm_medium` says organic/social; or `utm_source` facebook, fb, instagram, ig, meta |
| Google, TikTok, Microsoft, Pinterest ads | their `utm_source` with a paid or empty medium |
| Other paid | another `utm_source` with a paid medium (cpc, ppc, paid, cpm, display, …) |
| Organic social | social platforms with an organic medium; referrers such as instagram.com, t.co, reddit.com, youtube.com |
| Organic search | referrers such as google.*, bing.com, duckduckgo.com; `utm_medium=organic` |
| Referral | any other referrer, or UTM tags that fit nothing above |
| Direct | no tags and no outside referrer |

Meta adds `fbclid` to organic link clicks too, so tag organic posts with `utm_medium=social` if you want them apart.

## Pixel against Meta-reported

For every Meta campaign with spend: Meta's own purchase value and ROAS (its attribution setting, usually 7-day click and 1-day view, across devices), next to the revenue and ROAS the pixel credits under the selected model. Meta counts view-throughs and purchases on other devices the pixel cannot see; the pixel misses visitors who declined cookies. The truth is usually in between, and a large gap on one campaign is worth a look. Meta visits whose `utm_campaign` matches no campaign with spend are shown on their own line.

## Data health

The Attribution, Pixel and Data health pages warn when: no event has arrived yet; no event in the last 24 hours; events with your key come from an address that is not allowed; no address is allowed; or fewer than 60 % of the orders placed since the pixel's first event have a journey (with at least 20 orders). Usual causes of a low match rate: declined consent, ad blockers, orders from POS, draft orders or subscriptions, or a missing shop address.

## Retention and deletion

Pixel events are deleted with the store's data (**Delete all synced data**), with the store, and after `DATA_RETENTION_DAYS`. **Erase one customer** also deletes the events of the browser that placed that customer's orders (by visitor id and Shopify client id). See [environment.md](environment.md).

## Limits

- Only Shopify's online store and checkout; POS, draft and subscription renewal orders have no journey.
- One browser is one visitor: the same person on phone and laptop is two journeys, unless Shopify's client id joins them.
- The lookback and models apply when the report is read; changing them recalculates everything, nothing is stored per model.
- Server-side events (Meta Conversions API) are not sent; this is reporting, not ad-platform optimisation.
