# Data Processing Agreement

Last updated: 3 December 2026

This Data Processing Agreement ("DPA") is part of the [Terms of Service](terms-of-service.md) between the customer ("Customer", "you") and Filip Nonković, trading as VeyroApps, Belgrade, Serbia ("OpenMargin", "we") for OpenMargin Cloud. It applies whenever we process personal data on your behalf. It takes effect when you accept the Terms of Service; no signature is needed, but we will countersign a copy if you ask at team.veyroapps@gmail.com.

It does not apply to the self-hosted software, where we process nothing for you.

## 1. Roles and scope

1.1 For the personal data described in Annex 1 ("Customer Personal Data") you are the controller (or a processor acting for your own client) and we are your processor. Under the California Consumer Privacy Act ("CCPA") you are the business and we are your service provider.

1.2 "Data Protection Law" means the EU General Data Protection Regulation 2016/679 ("GDPR"), the UK GDPR and Data Protection Act 2018, the Swiss Federal Act on Data Protection, the Serbian Law on Personal Data Protection, the CCPA and any other data protection law that applies to the processing.

1.3 You are responsible for having a legal basis for the processing, for the notices you give your own customers, and for the accuracy and lawfulness of the data and instructions you give us.

## 2. Our obligations (GDPR Art. 28(3))

2.1 **Instructions.** We process Customer Personal Data only on your documented instructions: the Terms of Service, this DPA, and the settings you choose in the service (which sources to connect, which digests and optional features to switch on). This includes transfers to a third country. If the law requires us to process it otherwise, we tell you first unless that law forbids it. We tell you immediately if we believe an instruction infringes Data Protection Law.

2.2 **Purpose limitation.** We do not use Customer Personal Data for our own purposes. We do not sell or share it, combine it with data from other customers or sources, use it for benchmarking, profiling or advertising, or use it to create, train or improve machine-learning models.

2.3 **Confidentiality.** Everyone we authorise to access Customer Personal Data is bound by a duty of confidentiality.

2.4 **Security.** We apply the technical and organisational measures in Annex 2 (GDPR Art. 32) and keep them at least as protective during the term.

2.5 **Sub-processors.** You give us general authorisation to use the sub-processors in Annex 3. We bind each of them by contract to data protection obligations equivalent to this DPA and remain liable for their performance. We will announce a new or replacement sub-processor by email at least 14 days before it starts processing; you may object on reasonable data protection grounds within that time, and if we cannot resolve the objection you may end the affected service and receive a refund for the unused period.

2.6 **Data subject requests.** The service gives you the tools to answer requests yourself: exports (CSV and API), erasure of one customer by Shopify customer ID, and deletion of all data. If a data subject contacts us about your data we pass the request to you without answering it ourselves, and we help you respond as far as the nature of the processing allows.

2.7 **Assistance.** Taking into account the information we hold, we help you with security obligations, breach notifications, data protection impact assessments and prior consultations (GDPR Art. 32 to 36).

2.8 **Personal data breach.** We notify you without undue delay, and in any case within 48 hours, after becoming aware of a personal data breach affecting Customer Personal Data, with the information we have about what happened, what data is affected, and what we are doing about it, and we keep you updated. Where the breach involves data obtained through the Shopify or Meta APIs, you authorise us to also make the notifications those platforms' terms require.

2.9 **Deletion and return.** You can export and delete Customer Personal Data in the service at any time. When the service ends we delete all Customer Personal Data within 30 days, including the instance database; copies in backups are overwritten within a further 30 days. On request we confirm the deletion in writing. We keep data longer only where the law requires it, and then only for that purpose.

2.10 **Audits.** We make available the information needed to show compliance with this DPA and with GDPR Art. 28, and answer reasonable written security questionnaires once a year. Because the software is open source, you can inspect exactly what it does with your data. If that is not enough to meet a legal requirement, you may audit us, or have an independent auditor bound by confidentiality do so, on 30 days' notice, during business hours, not more than once a year (unless a breach or a regulator requires more), at your cost and without access to other customers' data.

## 3. International transfers

3.1 We are established in Serbia, which the European Commission has not recognised as providing adequate protection, and our hosting sub-processor may process data in the United States.

3.2 **EEA.** Where you transfer Customer Personal Data that is subject to the GDPR to us, the Standard Contractual Clauses in the Annex to Commission Implementing Decision (EU) 2021/914 ("SCCs") are incorporated into this DPA and apply as follows: Module Two (controller to processor), or Module Three where you are a processor; Clause 7 (docking) applies; Clause 9(a) Option 2 (general authorisation, 14 days' notice); the optional wording in Clause 11 does not apply; Clause 17 Option 1 and Clause 18(b): the law and courts of Ireland; Annex I is Annex 1 of this DPA, with you as exporter and us as importer; the competent supervisory authority is the one that supervises you; Annex II is Annex 2; Annex III is Annex 3.

3.3 **UK.** For data subject to the UK GDPR, the UK International Data Transfer Addendum to the SCCs (version B1.0) applies, completed with the information in this DPA; neither party may end the Addendum under its Section 19.

3.4 **Switzerland.** For data subject to Swiss law, the SCCs apply with references to the GDPR read as references to the Swiss Federal Act on Data Protection, and the Swiss Federal Data Protection and Information Commissioner as the competent authority.

3.5 **Onward transfers.** We transfer Customer Personal Data to a sub-processor outside the EEA, UK or Switzerland only under an adequacy decision, the SCCs, or the EU-U.S. Data Privacy Framework and its UK and Swiss extensions.

3.6 If the SCCs and this DPA conflict, the SCCs prevail.

## 4. CCPA service-provider terms

We process personal information only for the business purpose of providing the service to you. We do not sell or share it; do not retain, use or disclose it outside our direct business relationship with you or for any other purpose; and do not combine it with personal information from other sources, except as the CCPA allows a service provider to. We will tell you if we can no longer meet our CCPA obligations, and you may then take reasonable steps to stop and remedy unauthorised use.

## 5. Liability and term

The limits of liability in the Terms of Service apply to this DPA, except where Data Protection Law or the SCCs do not allow that towards data subjects. This DPA lasts as long as we process Customer Personal Data for you.

## Annex 1: Description of the processing

| | |
| --- | --- |
| **Subject matter and purpose** | Calculating and showing the Customer's profit reports, digests, alerts and API responses from its store and ad data |
| **Duration** | The term of the subscription, plus up to 30 days for deletion (and up to 30 further days in backups) |
| **Nature** | Collection through the Shopify and Meta APIs with the Customer's credentials and, where the Customer installs the OpenMargin pixel, through the Customer's Shopify custom pixel, storage, calculation, display, and transmission to destinations the Customer configures |
| **Data subjects** | The Customer's shoppers (people who placed orders in the connected store) and, with the pixel, visitors of the Customer's online store who allowed analytics and marketing; the Customer's staff who receive digests |
| **Personal data** | Shopify order ID and order number, order dates, amounts, payment gateway and shipping method names, line items; a keyed hash of the Shopify customer ID with the date of the first order; email addresses or chat IDs of digest recipients; with the pixel, **on-site behavioural events** (page view, product view, add to cart, checkout started, checkout completed) with time, page host and path without query string, UTM tags, the name of the ad click identifier present, referrer host, hashed visitor and Shopify browser identifiers, order ID and total at checkout, and a user-agent string cut to 120 characters. **Not processed:** shoppers' names, email addresses, phone numbers, postal or IP addresses, payment details |
| **Special categories** | None. The Customer must not submit any |
| **Frequency of transfer** | Continuous (scheduled syncs, at most hourly) |
| **Other data (not personal)** | Product and variant titles, SKUs, costs; Meta campaign, ad set and ad names with daily spend and results; cost settings |

## Annex 2: Technical and organisational measures

- **Data minimisation and pseudonymisation.** The service requests no contact or address fields from Shopify. Shopify customer IDs are replaced by a keyed hash (HMAC-SHA-256) before storage; the hashing secret is random per instance and stored encrypted.
- **Encryption.** TLS for all traffic to and from the service. API credentials, webhook URLs, bot tokens and model API keys are encrypted with AES-256-GCM before storage. API tokens are stored only as SHA-256 hashes. The hosting provider encrypts storage at rest.
- **Isolation.** Each customer has a separate application instance and a separate database; data from different customers is never held in the same database. The database has no public network endpoint.
- **Access control.** Sign-in is required for every page, data loader and API route; sessions are signed, expire, and are all invalidated on sign-out or password change; repeated wrong passwords are slowed down; API tokens are read-only, revocable and rate-limited. Operator access to hosting is limited to named individuals with multi-factor authentication.
- **Application security.** Parameterised database queries; a Content-Security-Policy and HSTS; outbound requests to user-supplied URLs are restricted to public addresses and allow-listed hosts; CSV exports neutralise spreadsheet formulas; dependencies are audited in CI, which fails on high or critical advisories; a published vulnerability reporting channel.
- **Pixel ingest.** The public ingest key can only add events to one store, only from the shop addresses the Customer allows; requests are size-limited, validated against a fixed schema (other fields are dropped) and rate-limited per address and per store; IP addresses are used in memory for rate limiting only and never stored; the pixel honours the Shopify Customer Privacy API.
- **Retention and deletion.** In-product erasure of a single customer (including the pixel events of the browser that placed their orders), deletion of all data, and an optional automatic retention period that also covers pixel events; deletion of the instance at the end of the service.
- **Resilience.** Automated health checks and restarts; database backups where the hosting plan provides them.
- **Incident response.** Security reports are triaged within days; affected customers are notified as described in section 2.8.

## Annex 3: Sub-processors

**Engaged by us for every customer**

| Sub-processor | Purpose | Data | Location | Transfer safeguard |
| --- | --- | --- | --- | --- |
| Railway Corporation (which runs on Google Cloud Platform) | Hosting of the application instance and its PostgreSQL database; server logs | All Customer Personal Data | EU West (Amsterdam, Netherlands); support and operations in the United States | Railway DPA with SCCs and UK Addendum |

**Used only if you switch the feature on, with the account, credentials or endpoint you provide**

These recipients are chosen and instructed by you; you hold the account with them and their terms with you apply. We list them so that you have the full picture.

| Recipient | Feature | Data sent | Location |
| --- | --- | --- | --- |
| Slack Technologies, LLC | Digest and alerts to a Slack webhook | Aggregated daily figures and alert text | United States |
| Discord Inc. | Digest and alerts to a Discord webhook | Aggregated daily figures and alert text | United States |
| Telegram (Telegram FZ-LLC) | Digest and alerts through your Telegram bot | Aggregated daily figures and alert text; the chat ID | United Arab Emirates and others |
| Google (Gmail) (SMTP) | Digest and alerts by email | Aggregated daily figures; recipient email addresses | USA (EU-U.S. Data Privacy Framework) |
| The model provider you configure (for example OpenAI, Anthropic, or your own endpoint), with your own API key | Optional plain-language summary of a profit change | Period dates, currency and aggregated profit figures. No orders, customer pseudonyms or product names | Depends on the provider |

**Not sub-processors**

- **Shopify** and **Meta** are your own providers: the service reads from them with credentials you issue.
- **Polar Software, Inc.** is the merchant of record for your subscription and an independent controller of billing data. It receives no store data.
- **GitHub, Inc.** hosts the website and source code and receives no store data.
