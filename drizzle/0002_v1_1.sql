CREATE TABLE "alert_rules" (
	"kind" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"threshold" numeric(14, 2)
);
--> statement-breakpoint
CREATE TABLE "api_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"prefix" text NOT NULL,
	"scope" text DEFAULT 'read' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "cogs_ledger" (
	"variant_id" text NOT NULL,
	"effective_from" date NOT NULL,
	"unit_cost" numeric(14, 2) NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cogs_ledger_variant_id_effective_from_pk" PRIMARY KEY("variant_id","effective_from")
);
--> statement-breakpoint
CREATE TABLE "manual_ad_spend" (
	"date" date NOT NULL,
	"channel" text NOT NULL,
	"spend" numeric(14, 2) NOT NULL,
	"conversions" numeric(12, 2),
	"conversion_value" numeric(14, 2),
	"note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_ad_spend_date_channel_pk" PRIMARY KEY("date","channel")
);
--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"display" text NOT NULL,
	"encrypted_config" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_sent_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"day" text NOT NULL,
	"alert_kind" text,
	"channel_id" integer,
	"status" text NOT NULL,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "digest_hour" integer DEFAULT 7 NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "last_digest_day" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "llm_provider" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "llm_base_url" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "llm_model" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "llm_encrypted_key" text;--> statement-breakpoint
CREATE INDEX "notification_log_day_idx" ON "notification_log" USING btree ("day");--> statement-breakpoint
-- COGS ledger backfill: today's Shopify unit cost becomes each variant's first (latest) entry.
-- Orders placed before it keep the cost snapshot taken when they were first synced (docs/cogs-ledger.md).
INSERT INTO "cogs_ledger" ("variant_id", "effective_from", "unit_cost", "source")
SELECT "id", CURRENT_DATE, "unit_cost", 'shopify' FROM "variants" WHERE "unit_cost" IS NOT NULL
ON CONFLICT DO NOTHING;
