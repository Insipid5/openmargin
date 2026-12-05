import {
  bigserial,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const money = (name: string) => numeric(name, { precision: 14, scale: 2, mode: "number" });

/**
 * Every row of store data carries the store it belongs to. There is no default:
 * an insert without a store fails, so no code path can write into the wrong store
 * by forgetting it. Rows from before v0.3 were moved into store 1 by migration 0005.
 */
const storeId = () => integer("store_id").notNull();

/** One instance holds several stores (workspaces). Each has its own connections, settings, costs and data. */
export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Single-row table for settings that belong to the whole install, not to one store. */
/**
 * Daily exchange rates: units of `currency` per 1 EUR on `day` (the ECB's reference rates, or typed in).
 * Used to convert ad spend into a store's currency on the day it was spent.
 */
export const fxDaily = pgTable(
  "fx_daily",
  {
    day: date("day").notNull(),
    currency: text("currency").notNull(),
    perEur: numeric("per_eur", { precision: 20, scale: 10, mode: "number" }).notNull(),
    source: text("source", { enum: ["ecb", "manual"] }).notNull().default("ecb"),
  },
  (t) => [primaryKey({ columns: [t.day, t.currency] })],
);

export const instance = pgTable("instance", {
  id: integer("id").primaryKey().default(1),
  /** Instance default theme (till, halo, meter). Null: DEFAULT_THEME env, else till. Each browser can override it. */
  theme: text("theme"),
  /** Currency of the combined "All stores" view. */
  reportingCurrency: text("reporting_currency").notNull().default("USD"),
  /** Value of 1 unit of each currency in `fxBase`, e.g. { EUR: 1.08 } when fxBase is USD. */
  fxRates: jsonb("fx_rates").$type<Record<string, number>>().notNull().default({}),
  /** Currency the rates are quoted in; rates are only used while it equals the reporting currency. */
  fxBase: text("fx_base"),
  /** "manual" or "ecb": who set the rates last. */
  fxSource: text("fx_source"),
  /** ECB reference date of the rates (YYYY-MM-DD) or the day they were typed in. */
  fxDate: text("fx_date"),
  /** Fetch the ECB's daily reference rates from the cron route. Off by default. */
  fxAuto: boolean("fx_auto").notNull().default(false),
  fxFetchedAt: timestamp("fx_fetched_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ROLES = ["owner", "admin", "analyst"] as const;
export type Role = (typeof ROLES)[number];

/** Team members. The first one (the owner) is created by the first sign-in with ADMIN_PASSWORD. */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  /** Lower case. */
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  /** scrypt hash with its parameters (src/lib/password.ts). */
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull(),
  /** Owners always see every store; admins and analysts only when this is set, else the stores in user_stores. */
  allStores: boolean("all_stores").notNull().default(false),
  /** AES-256-GCM ciphertext of the base32 TOTP secret. Set while 2FA is being set up or on. */
  totpSecret: text("totp_secret"),
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  /** Last accepted TOTP time step, so a code cannot be used twice. */
  totpLastStep: integer("totp_last_step"),
  /** SHA-256 hashes of the unused recovery codes. */
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
});

export const userStores = pgTable(
  "user_stores",
  {
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    storeId: integer("store_id").notNull().references(() => stores.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.storeId] })],
);

/** Browser sessions. The cookie holds a random token; only its SHA-256 hash is stored here. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/** Single-use, expiring invitation links. Only a hash of the token is stored. */
export const invites = pgTable("invites", {
  id: serial("id").primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  email: text("email"),
  role: text("role", { enum: ["admin", "analyst"] }).notNull(),
  allStores: boolean("all_stores").notNull().default(false),
  storeIds: jsonb("store_ids").$type<number[]>().notNull().default([]),
  createdBy: integer("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/** Sign-ins, sign-outs and every change to settings, connections, team and stores. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    userId: integer("user_id"),
    /** Who it was at the time (kept when the user is removed), or the email tried at a failed sign-in. */
    actor: text("actor"),
    action: text("action").notNull(),
    storeId: integer("store_id"),
    detail: text("detail"),
    ip: text("ip"),
  },
  (t) => [index("audit_log_at_idx").on(t.at)],
);

/** Cost settings, one row per store: `id` is the store id. */
export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  currency: text("currency").notNull().default("USD"),
  timezone: text("timezone").notNull().default("UTC"),
  paymentFeePercent: numeric("payment_fee_percent", { precision: 6, scale: 3, mode: "number" })
    .notNull()
    .default(2.9),
  paymentFeeFixed: money("payment_fee_fixed").notNull().default(0.3),
  /** Per-gateway overrides, e.g. { "paypal": { percent: 3.49, fixed: 0.49 } }. */
  gatewayFees: jsonb("gateway_fees").$type<Record<string, { percent: number; fixed: number }>>().notNull().default({}),
  /** Pick, pack and packaging cost per order. */
  fulfilmentCostPerOrder: money("fulfilment_cost_per_order").notNull().default(0),
  /** Carrier cost per order by Shopify shipping line title, e.g. { "Standard": 4.8 }. */
  shippingRates: jsonb("shipping_rates").$type<Record<string, number>>().notNull().default({}),
  /** When a shipping method has no rate, use what the customer paid for shipping as the carrier cost. */
  shippingCostFromCharged: boolean("shipping_cost_from_charged").notNull().default(true),
  monthlyFixedCosts: money("monthly_fixed_costs").notNull().default(0),
  defaultCogsPercent: numeric("default_cogs_percent", { precision: 6, scale: 3, mode: "number" })
    .notNull()
    .default(30),
  /** Daily digest: send at or after this hour (store timezone) via the cron route. */
  digestEnabled: boolean("digest_enabled").notNull().default(false),
  digestHour: integer("digest_hour").notNull().default(7),
  /** Store day (YYYY-MM-DD) the last scheduled digest covered, so it is sent once a day. */
  lastDigestDay: text("last_digest_day"),
  /** Optional plain-language summary of profit changes. Off by default. */
  llmProvider: text("llm_provider", { enum: ["off", "ollama", "openai", "anthropic"] }).notNull().default("off"),
  llmBaseUrl: text("llm_base_url"),
  llmModel: text("llm_model"),
  /** AES-256-GCM ciphertext of the provider API key (OpenAI/Anthropic-compatible endpoints). */
  llmEncryptedKey: text("llm_encrypted_key"),
  /** AES-256-GCM ciphertext of the random key that turns Shopify customer IDs into pseudonyms (src/lib/pseudonym.ts). */
  pseudonymKey: text("pseudonym_key"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const connections = pgTable("connections", {
  storeId: storeId(),
  provider: text("provider", { enum: ["shopify", "meta"] }).notNull(),
  /** Shop domain for Shopify, ad account id (act_…) for Meta. */
  account: text("account").notNull(),
  /** AES-256-GCM ciphertext of the access token. Never stored in plain text. */
  encryptedToken: text("encrypted_token").notNull(),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  /** Provider-specific incremental cursor, e.g. the last `updated_at` seen. Saved after every page. */
  cursor: text("cursor"),
  /** Account currency and timezone as reported by the provider (Meta ad account; Shopify shop). */
  currency: text("currency"),
  timezone: text("timezone"),
  /** Set-up problem to show on the Connections page, e.g. missing Shopify scopes. */
  warning: text("warning"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.storeId, t.provider] })]);

export const products = pgTable(
  "products",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    title: text("title").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] })],
);

export const variants = pgTable(
  "variants",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    productId: text("product_id").notNull(),
    title: text("title").notNull(),
    sku: text("sku"),
    price: money("price").notNull().default(0),
    /** inventoryItem.unitCost from Shopify; null means "use the default COGS %". */
    unitCost: money("unit_cost"),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] }), index("variants_product_idx").on(t.storeId, t.productId)],
);

/** `id` is a keyed hash of the Shopify customer ID (src/lib/pseudonym.ts); no name, email or address is fetched or stored. */
export const customers = pgTable(
  "customers",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    firstOrderAt: timestamp("first_order_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] })],
);

export const orders = pgTable(
  "orders",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    currency: text("currency").notNull(),
    customerId: text("customer_id"),
    financialStatus: text("financial_status"),
    gateway: text("gateway"),
    shippingMethod: text("shipping_method"),
    grossSales: money("gross_sales").notNull(),
    discounts: money("discounts").notNull().default(0),
    shippingCharged: money("shipping_charged").notNull().default(0),
    taxes: money("taxes").notNull().default(0),
    /** Prices include tax (EU/UK/CH/AU stores): gross sales, discounts and shipping then contain `taxes`. */
    taxesIncluded: boolean("taxes_included").notNull().default(false),
    totalPrice: money("total_price").notNull(),
    test: boolean("test").notNull().default(false),
    /** Shopify totalWeight in grams; null for orders synced before v0.5 (re-read them from Cost rules). */
    weightGrams: integer("weight_grams"),
    /** Ship-to country code (ISO 3166-1 alpha-2). No other part of the address is stored. */
    shipCountry: text("ship_country"),
    /** Sales channel: the app that created the order ("Online Store", "Point of Sale", "TikTok"), else Shopify's sourceName. */
    salesChannel: text("sales_channel"),
    /** Carrier of the first shipping line (its source or carrier identifier). */
    shippingCarrier: text("shipping_carrier"),
    /** Processing fee Shopify Payments actually charged (transaction fees); null for other gateways. */
    paymentFee: money("payment_fee"),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.id] }),
    index("orders_created_idx").on(t.storeId, t.createdAt),
    index("orders_customer_idx").on(t.storeId, t.customerId),
  ],
);

export const orderLines = pgTable(
  "order_lines",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    orderId: text("order_id").notNull(),
    productId: text("product_id"),
    variantId: text("variant_id"),
    title: text("title").notNull(),
    variantTitle: text("variant_title"),
    sku: text("sku"),
    quantity: integer("quantity").notNull(),
    unitPrice: money("unit_price").notNull(),
    discount: money("discount").notNull().default(0),
    /** Unit cost copied from the variant when the order was first synced, so later cost changes do not rewrite history. */
    unitCost: money("unit_cost"),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.id] }), index("order_lines_order_idx").on(t.storeId, t.orderId)],
);

export const refunds = pgTable(
  "refunds",
  {
    storeId: storeId(),
    id: text("id").notNull(),
    orderId: text("order_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    /** Money returned excluding tax (line items, shipping, manual amounts). */
    amount: money("amount").notNull(),
    /** Tax returned with this refund. */
    tax: money("tax").notNull().default(0),
    /** [{ lineId, quantity }] — used for refund rates and to reverse COGS. */
    lines: jsonb("lines").$type<{ lineId: string; quantity: number; restocked?: boolean }[]>().notNull().default([]),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.id] }),
    index("refunds_order_idx").on(t.storeId, t.orderId),
    index("refunds_created_idx").on(t.storeId, t.createdAt),
  ],
);

export const adInsights = pgTable(
  "ad_insights",
  {
    storeId: storeId(),
    date: date("date").notNull(),
    adId: text("ad_id").notNull(),
    adName: text("ad_name").notNull(),
    adsetId: text("adset_id").notNull(),
    adsetName: text("adset_name").notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    spend: money("spend").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    purchases: numeric("purchases", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    purchaseValue: money("purchase_value").notNull().default(0),
    /** Set when the amounts were converted into the store's currency: the original currency and amounts, the rate used and its date. */
    currency: text("currency"),
    originalSpend: money("original_spend"),
    originalValue: money("original_value"),
    fxRate: numeric("fx_rate", { precision: 20, scale: 10, mode: "number" }),
    fxDate: date("fx_date"),
    fxSource: text("fx_source"),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.adId] }), index("ad_insights_campaign_idx").on(t.storeId, t.campaignId)],
);

export const syncRuns = pgTable("sync_runs", {
  id: serial("id").primaryKey(),
  storeId: storeId(),
  provider: text("provider").notNull(),
  trigger: text("trigger").notNull().default("manual"),
  status: text("status", { enum: ["running", "success", "error"] }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  records: integer("records").notNull().default(0),
  message: text("message"),
});

/** Ad channels whose spend is typed in or imported from CSV (Meta is synced). */
export const MANUAL_CHANNELS = ["google", "tiktok", "bing", "pinterest", "other"] as const;
export type ManualChannel = (typeof MANUAL_CHANNELS)[number];

/** Daily ad spend for channels without a connector, entered by hand or imported from CSV. */
export const manualAdSpend = pgTable(
  "manual_ad_spend",
  {
    storeId: storeId(),
    date: date("date").notNull(),
    channel: text("channel", { enum: MANUAL_CHANNELS }).notNull(),
    spend: money("spend").notNull(),
    conversions: numeric("conversions", { precision: 12, scale: 2, mode: "number" }),
    conversionValue: money("conversion_value"),
    note: text("note"),
    /** Set when the amounts were converted into the store's currency: the original currency and amounts, the rate used and its date. */
    currency: text("currency"),
    originalSpend: money("original_spend"),
    originalValue: money("original_value"),
    fxRate: numeric("fx_rate", { precision: 20, scale: 10, mode: "number" }),
    fxDate: date("fx_date"),
    fxSource: text("fx_source"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.channel] })],
);

/**
 * Dated unit costs per variant. Profit uses the latest entry effective on or before
 * the order day; see docs/cogs-ledger.md for the full precedence and backfill rule.
 */
export const cogsLedger = pgTable(
  "cogs_ledger",
  {
    storeId: storeId(),
    variantId: text("variant_id").notNull(),
    effectiveFrom: date("effective_from").notNull(),
    unitCost: money("unit_cost").notNull(),
    source: text("source", { enum: ["shopify", "manual", "csv"] }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.variantId, t.effectiveFrom] })],
);

export const COST_RULE_KINDS = ["shipping", "packaging", "pick", "gateway", "channel"] as const;

/**
 * Cost rules: shipping by zone, weight and carrier, packaging, pick fees, gateway and channel fees.
 * Precedence and maths: src/lib/metrics/cost-rules.ts and docs/cost-rules.md. Amounts in cents.
 * `importKey` is set on rows imported from a rate table CSV; re-importing the same row updates it.
 */
export const costRules = pgTable(
  "cost_rules",
  {
    id: serial("id").primaryKey(),
    storeId: storeId(),
    kind: text("kind", { enum: COST_RULE_KINDS }).notNull(),
    name: text("name").notNull(),
    priority: integer("priority").notNull().default(100),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    countries: jsonb("countries").$type<string[]>().notNull().default([]),
    methods: jsonb("methods").$type<string[]>().notNull().default([]),
    channels: jsonb("channels").$type<string[]>().notNull().default([]),
    gateways: jsonb("gateways").$type<string[]>().notNull().default([]),
    minGrams: integer("min_grams"),
    maxGrams: integer("max_grams"),
    fixedCents: integer("fixed_cents").notNull().default(0),
    perKgCents: integer("per_kg_cents").notNull().default(0),
    perItemCents: integer("per_item_cents").notNull().default(0),
    percent: numeric("percent", { precision: 7, scale: 4, mode: "number" }).notNull().default(0),
    importKey: text("import_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cost_rules_store_idx").on(t.storeId, t.kind), uniqueIndex("cost_rules_import_uq").on(t.storeId, t.importKey)],
);

export const EXPENSE_KINDS = ["fixed", "ad_spend_pct", "revenue_pct"] as const;
export const EXPENSE_RECURRENCES = ["once", "weekly", "monthly", "yearly"] as const;

/** Dated expenses: one-off or recurring amounts, agency fees as % of ad spend, or % of revenue. Counted with fixed costs. */
export const expenses = pgTable(
  "expenses",
  {
    id: serial("id").primaryKey(),
    storeId: storeId(),
    name: text("name").notNull(),
    kind: text("kind", { enum: EXPENSE_KINDS }).notNull().default("fixed"),
    amount: money("amount").notNull().default(0),
    percent: numeric("percent", { precision: 7, scale: 4, mode: "number" }).notNull().default(0),
    recurrence: text("recurrence", { enum: EXPENSE_RECURRENCES }).notNull().default("monthly"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date"),
    /** For % of ad spend: one channel only (meta, google, …); null for every channel. */
    channel: text("channel"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("expenses_store_idx").on(t.storeId)],
);

/**
 * Carrier cost per order from a CSV (a 3PL or label invoice). One row per order: importing the
 * same file again replaces the amounts, it never adds to them.
 */
export const orderCostOverrides = pgTable(
  "order_cost_overrides",
  {
    storeId: storeId(),
    orderId: text("order_id").notNull(),
    shippingCost: money("shipping_cost").notNull(),
    source: text("source").notNull().default("csv"),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.orderId] })],
);

export const CHANNEL_KINDS = ["email", "slack", "discord", "telegram"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

/** Where the digest and alerts go. The destination (webhook URL, bot token, addresses) is encrypted. */
export const notificationChannels = pgTable("notification_channels", {
  id: serial("id").primaryKey(),
  storeId: storeId(),
  kind: text("kind", { enum: CHANNEL_KINDS }).notNull(),
  /** Masked destination for display, e.g. "hooks.slack.com/…/x9Qa". Never the secret itself. */
  display: text("display").notNull(),
  /** AES-256-GCM ciphertext of the JSON destination config. */
  encryptedConfig: text("encrypted_config").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ALERT_KINDS = ["profit_below", "roas_below_breakeven", "spend_spike", "sync_failing", "missing_cogs"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

/** One row per alert kind. `threshold` means: money (profit_below), percent (spend_spike), hours (sync_failing). */
export const alertRules = pgTable(
  "alert_rules",
  {
    storeId: storeId(),
    kind: text("kind", { enum: ALERT_KINDS }).notNull(),
    enabled: boolean("enabled").notNull().default(false),
    threshold: numeric("threshold", { precision: 14, scale: 2, mode: "number" }),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.kind] })],
);

/** What was sent where, for the digest page and to send each alert once per day. */
export const notificationLog = pgTable(
  "notification_log",
  {
    id: serial("id").primaryKey(),
    storeId: storeId(),
    kind: text("kind", { enum: ["digest", "alert", "test"] }).notNull(),
    /** Store day the message covers. */
    day: text("day").notNull(),
    alertKind: text("alert_kind"),
    channelId: integer("channel_id"),
    status: text("status", { enum: ["sent", "error"] }).notNull(),
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notification_log_day_idx").on(t.storeId, t.day)],
);

/**
 * Read-only API tokens. Only a SHA-256 hash is stored; the token is shown once.
 * `storeId` null means every store its creator can see (checked again on every request).
 */
export const apiTokens = pgTable("api_tokens", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id"),
  createdBy: integer("created_by"),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** First characters of the token, to tell tokens apart. */
  prefix: text("prefix").notNull(),
  scope: text("scope", { enum: ["read"] }).notNull().default("read"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

/**
 * Pixel attribution: one row per store. The ingest key is public by design (it sits in the
 * storefront script) and can only write events for this store, from the allowed origins.
 */
export const pixelSettings = pgTable("pixel_settings", {
  storeId: integer("store_id").primaryKey(),
  /** "omp_" + 32 random base64url characters. Rotating it stops the old snippet at once. */
  ingestKey: text("ingest_key").notNull().unique(),
  /** Shop origins allowed to send events, e.g. ["https://coffee.example", "https://coffee.myshopify.com"]. */
  allowedOrigins: jsonb("allowed_origins").$type<string[]>().notNull().default([]),
  /** Attribution lookback window in days (1–90). */
  lookbackDays: integer("lookback_days").notNull().default(30),
  lastEventAt: timestamp("last_event_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }),
});

export const PIXEL_EVENTS = ["page_viewed", "product_viewed", "product_added_to_cart", "checkout_started", "checkout_completed"] as const;
export type PixelEventName = (typeof PIXEL_EVENTS)[number];

/**
 * On-site behavioural events from the Shopify custom pixel. No email, phone, name, address
 * or IP address is ever stored: visitors are keyed by a hash of a random first-party id,
 * pages by path only (no query string), referrers by host only, and the user agent is cut short.
 */
export const pixelEvents = pgTable(
  "pixel_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    storeId: storeId(),
    /** Shopify's event id, so a retried delivery is stored once. */
    eventId: text("event_id").notNull(),
    name: text("name", { enum: PIXEL_EVENTS }).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    /** Hash of the first-party anonymous visitor id the script keeps in the shop's local storage. */
    visitor: text("visitor").notNull(),
    /** Hash of Shopify's own client id, to join storefront and checkout when storage differs. */
    client: text("client"),
    host: text("host"),
    path: text("path"),
    referrerHost: text("referrer_host"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    /** Which ad click id the landing URL carried (fbclid, gclid, ttclid, msclkid), not its value. */
    clickId: text("click_id"),
    /** Shopify order id (gid://shopify/Order/…), checkout_completed only. */
    orderId: text("order_id"),
    checkoutToken: text("checkout_token"),
    value: money("value"),
    currency: text("currency"),
    userAgent: text("user_agent"),
  },
  (t) => [
    uniqueIndex("pixel_events_event_uq").on(t.storeId, t.eventId),
    index("pixel_events_at_idx").on(t.storeId, t.at),
    index("pixel_events_visitor_idx").on(t.storeId, t.visitor),
    index("pixel_events_order_idx").on(t.storeId, t.orderId),
  ],
);

export type Settings = typeof settings.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type User = typeof users.$inferSelect;
export type SyncRun = typeof syncRuns.$inferSelect;
export type PixelSettings = typeof pixelSettings.$inferSelect;
export type PixelEvent = typeof pixelEvents.$inferSelect;
export type CostRuleRow = typeof costRules.$inferSelect;
export type ExpenseRow = typeof expenses.$inferSelect;

/* ---------------------------------------------------------------- v0.5: setup, Today, switch kit, ad ingest */

export const HOME_PAGES = ["overview", "today"] as const;
export type HomePage = (typeof HOME_PAGES)[number];

/** What the guided setup remembers between visits: steps skipped on purpose and when it was finished. */
export interface SetupState {
  skipped?: string[];
  startedAt?: string;
  finishedAt?: string;
}

/** Per-store preferences of the owner: the monthly profit goal, the start page and the setup progress. One row per store. */
export const storePrefs = pgTable("store_prefs", {
  storeId: integer("store_id").primaryKey(),
  /** Net profit the owner wants per calendar month, in the store currency. Null: no goal (Today shows no pacing). */
  monthlyProfitGoal: money("monthly_profit_goal"),
  /** Where "/" lands: the Overview or the Today screen. */
  homePage: text("home_page", { enum: HOME_PAGES }).notNull().default("overview"),
  setup: jsonb("setup").$type<SetupState>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Write-only ingest key for ad spend pushed from outside (the generated Google Ads Script). Only a
 * SHA-256 hash is used for the lookup; the key itself is kept encrypted so the script can be shown again.
 */
export const adIngest = pgTable("ad_ingest", {
  storeId: integer("store_id").primaryKey(),
  keyHash: text("key_hash").notNull().unique(),
  /** AES-256-GCM ciphertext of the key. */
  encryptedKey: text("encrypted_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }),
  lastPushAt: timestamp("last_push_at", { withTimezone: true }),
  lastPushRows: integer("last_push_rows"),
  /** Ad account the last push named (as sent by the script), for display only. */
  lastPushAccount: text("last_push_account"),
  lastError: text("last_error"),
});

/**
 * Daily spend per campaign for channels without a synced connector: pushed by the Google Ads Script
 * or imported from a platform's report file. The day totals are written to manual_ad_spend too, so
 * every report that reads ad spend sees them; the Ads page shows the campaigns.
 */
export const adCampaignSpend = pgTable(
  "ad_campaign_spend",
  {
    storeId: storeId(),
    date: date("date").notNull(),
    channel: text("channel", { enum: MANUAL_CHANNELS }).notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    spend: money("spend").notNull(),
    impressions: integer("impressions").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
    conversions: numeric("conversions", { precision: 12, scale: 2, mode: "number" }).notNull().default(0),
    conversionValue: money("conversion_value").notNull().default(0),
    currency: text("currency"),
    originalSpend: money("original_spend"),
    originalValue: money("original_value"),
    fxRate: numeric("fx_rate", { precision: 20, scale: 10, mode: "number" }),
    fxDate: date("fx_date"),
    fxSource: text("fx_source"),
    /** "script" (Google Ads Script push) or "file" (imported report). */
    source: text("source", { enum: ["script", "file"] }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.date, t.channel, t.campaignId] })],
);

export const IMPORT_TARGETS = ["cogs", "ad_spend", "expenses"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

/** One import from the Import page, with what it replaced, so the last import can be undone exactly. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: serial("id").primaryKey(),
    storeId: storeId(),
    target: text("target", { enum: IMPORT_TARGETS }).notNull(),
    preset: text("preset"),
    fileName: text("file_name"),
    /** SHA-256 of the file and the mapping: the same file imported the same way is recognised. */
    fileHash: text("file_hash").notNull(),
    added: integer("added").notNull().default(0),
    changed: integer("changed").notNull().default(0),
    unchanged: integer("unchanged").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    /** Rows as they were before this import (null = did not exist), to undo it. */
    undo: jsonb("undo").$type<{ before: unknown[] }>().notNull().default({ before: [] }),
    createdBy: integer("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [index("import_batches_store_idx").on(t.storeId, t.createdAt)],
);

export type StorePrefs = typeof storePrefs.$inferSelect;
export type AdIngest = typeof adIngest.$inferSelect;
