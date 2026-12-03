# Privacy Policy

Last updated: 3 December 2026 (pixel attribution added; exchange-rate file named)

This policy explains what personal data OpenMargin handles, why, and what your rights are. It covers the project website, the public demo and **OpenMargin Cloud**, the hosted service.

**If you self-host OpenMargin, this policy does not apply to your install.** The software has no telemetry and sends nothing to us: it talks only to the Shopify and Meta APIs you connect, to the digest channels and summary model you add yourself, and, when an ad account's currency differs from its store's (or daily rates are switched on), to the European Central Bank's public exchange-rate file, which receives no data about your store. You are the only one handling that data.

## Who we are

OpenMargin Cloud is operated by Filip Nonković, trading as VeyroApps, Belgrade, Serbia ("we", "us"). Contact for anything in this policy: team.veyroapps@gmail.com.

We act in two different roles:

- **Controller** for the data described in section 1: we decide why and how it is used.
- **Processor** (under GDPR and UK GDPR) and **service provider** (under the CCPA) for the store data described in section 2. The merchant who connects a store is the controller of that data, and our [Data Processing Agreement](dpa.md) applies. If you are a shopper of a store that uses OpenMargin, please contact that store about your data; we will help the store answer you.

## 1. Data we handle as a controller

| Data | Where it comes from | Why we use it | Legal basis (GDPR Art. 6) | Kept for |
| --- | --- | --- | --- | --- |
| Account and billing contact: name, email, country, plan, invoices, subscription status | You, and Polar (our merchant of record) | To provide the service, handle billing questions and keep accounting records | Contract (6(1)(b)); legal obligation (6(1)(c)) for accounting records | The life of the account; invoices and tax records for the period the law requires (up to 10 years) |
| Support messages and what you send with them | You | To answer you and fix problems | Contract (6(1)(b)); legitimate interest in running support (6(1)(f)) | 24 months after the conversation ends |
| Waitlist or product-news email address, if you sign up | You | To tell you when Cloud is available and send product news you asked for | Consent (6(1)(a)); withdraw with the unsubscribe link in every email or by writing to us | Until you unsubscribe |
| Server logs of the hosted app: IP address, time, URL, user agent | Your browser or API client | Security, abuse prevention, debugging | Legitimate interest in keeping the service secure (6(1)(f)) | Up to 30 days |
| Sign-in session and theme cookies | Your browser | To keep you signed in and remember your display settings | Strictly necessary; see the [Cookie Notice](cookie-notice.md) | See the Cookie Notice |

We do not hold your card or bank details. Payments are taken by **Polar Software, Inc.**, which sells OpenMargin Cloud to you as merchant of record and is an independent controller of the payment and tax data it collects; see Polar's privacy policy.

We do not sell personal data, share it for cross-context behavioural advertising, use it for automated decisions with legal or similar effects, or use it to train machine-learning models.

## 2. Store data we process for merchants (as a processor)

When a merchant connects a Shopify store and a Meta ad account to OpenMargin Cloud, the service reads and stores:

- **Orders**: Shopify order ID and order number, dates, currency, amounts (sales, discounts, shipping, tax, refunds), payment gateway name, shipping method name, financial status, line items (product and variant titles, SKU, quantity, price).
- **A customer pseudonym**: a keyed hash of the Shopify customer ID and the date of that customer's first order, used only to tell new customers from returning ones.
- **Products**: titles, SKUs, prices and unit costs.
- **Ad data**: campaign, ad set and ad names and IDs with daily spend, impressions, clicks and purchases, as reported by Meta, plus spend figures the merchant types in.
- **On-site behavioural events (only if the merchant installs the OpenMargin pixel)**: page views, product views, add-to-cart, checkout started and checkout completed on the merchant's shop, each with its time, page host and path (without the query string), UTM campaign tags, which ad click identifier was present (fbclid, gclid, ttclid or msclkid; not its value), the referring site's host name, a hash of a random visitor identifier kept in the shopper's browser and of Shopify's own browser identifier, the order ID and order total at checkout, and the browser's user-agent string shortened to 120 characters. The pixel runs under Shopify's Customer Privacy API and sends nothing unless the shopper allowed analytics and marketing where consent is required. The shopper's IP address is used only in memory to limit request rates and is never stored.
- **Credentials and settings**: API credentials, webhook URLs and bot tokens (encrypted with AES-256-GCM), digest recipients, cost settings.

OpenMargin **does not request or store** shoppers' names, email addresses, phone numbers, postal or IP addresses, or payment details. A pseudonym or a hashed visitor identifier is still personal data under the GDPR, which is why the Data Processing Agreement covers it.

This data is used only to produce the merchant's own reports, digests and API responses. It is not combined across merchants, not used for benchmarking, and not used to train any model.

**Optional features the merchant switches on** send data to recipients the merchant chooses: daily digests and alerts (aggregated figures) to the merchant's Slack, Discord, Telegram or email recipients, and, if a summary model is configured, period dates, the currency and aggregated profit figures (no orders, customers or product names) to the model endpoint and API key the merchant entered. These are off by default.

**Deletion and retention.** A merchant can erase one customer (with the pixel events of the browser that placed their orders), delete all synced data (pixel events included), or delete everything from Settings › Data & privacy at any time. With `DATA_RETENTION_DAYS` set, orders, ad rows and pixel events older than that are deleted automatically. When a subscription ends we delete the instance and its database within 30 days. Backups, where kept, expire within a further 30 days.

## 3. Who receives data

| Recipient | Role | What | Where |
| --- | --- | --- | --- |
| Railway Corporation | Hosting and database for OpenMargin Cloud and the demo (sub-processor) | Everything in section 2, server logs | EU West (Amsterdam, Netherlands); Railway's primary operations are in the United States |
| Polar Software, Inc. | Merchant of record: checkout, invoices, tax, subscription management (independent controller) | Billing contact and payment data | United States and EU |
| GitHub, Inc. | Hosts the website and the public issue tracker | Website server logs; anything you post in an issue | United States |
| Google (Gmail) | Sends support and service email | Your email address and message contents | USA (EU-U.S. Data Privacy Framework) |
| Authorities | Where the law requires it | Only what is required | |

The full sub-processor list for store data, including the optional services a merchant can switch on, is in the [Data Processing Agreement](dpa.md#annex-3-sub-processors).

## 4. International transfers

We are established in Serbia and some providers are in the United States. Where personal data from the EEA, the UK or Switzerland is transferred to a country without an adequacy decision, the transfer is covered by the European Commission's Standard Contractual Clauses (and the UK Addendum where relevant), or by the recipient's certification under the EU-U.S. Data Privacy Framework. You can ask us for a copy of the safeguards.

## 5. Security

Credentials are encrypted at rest with AES-256-GCM; API tokens are stored only as hashes; all traffic uses TLS; the database is not reachable from the public internet; access to production is limited to the operator and protected by multi-factor authentication. Details are in [SECURITY.md](../../SECURITY.md). No system is perfectly secure; if a breach affects your data we will tell you, and merchants, without undue delay, as the law and the DPA require.

## 6. Your rights

Depending on where you live you have the right to access, correct, delete or export your personal data, to restrict or object to its processing, and to withdraw consent at any time. Write to team.veyroapps@gmail.com; we answer within one month. We do not discriminate against anyone for using these rights.

- **EEA, UK, Switzerland:** you can also complain to your data protection authority.
- **Serbia:** you can complain to the Commissioner for Information of Public Importance and Personal Data Protection (poverenik.rs).
- **California:** you have the rights to know, delete, correct and to opt out of sale or sharing. We do not sell or share personal information as the CCPA defines those terms.

## 7. Children

OpenMargin is a business tool and is not directed at anyone under 18.

## 8. Changes

We will post changes here and change the date at the top. If a change is significant we will email account holders at least 14 days before it takes effect.
