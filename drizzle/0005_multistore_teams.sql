-- v0.3: several stores per install, and team accounts.
-- Existing data moves into store 1. Store data columns get store_id = 1 for every
-- existing row, then lose their default so new rows must name their store.
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" integer,
	"actor" text,
	"action" text NOT NULL,
	"store_id" integer,
	"detail" text,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE "instance" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"theme" text,
	"reporting_currency" text DEFAULT 'USD' NOT NULL,
	"fx_rates" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fx_base" text,
	"fx_source" text,
	"fx_date" text,
	"fx_auto" boolean DEFAULT false NOT NULL,
	"fx_fetched_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"email" text,
	"role" text NOT NULL,
	"all_stores" boolean DEFAULT false NOT NULL,
	"store_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip" text,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "stores" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_stores" (
	"user_id" integer NOT NULL,
	"store_id" integer NOT NULL,
	CONSTRAINT "user_stores_user_id_store_id_pk" PRIMARY KEY("user_id","store_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text NOT NULL,
	"all_stores" boolean DEFAULT false NOT NULL,
	"totp_secret" text,
	"totp_enabled" boolean DEFAULT false NOT NULL,
	"totp_last_step" integer,
	"recovery_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_sign_in_at" timestamp with time zone,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
INSERT INTO "stores" ("id", "name") VALUES (1, coalesce((SELECT initcap(replace(regexp_replace("account", '\.myshopify\.com$', '', 'i'), '-', ' ')) FROM "connections" WHERE "provider" = 'shopify' LIMIT 1), 'My store'));--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('stores', 'id'), 1, true);--> statement-breakpoint
INSERT INTO "instance" ("id", "theme", "reporting_currency") VALUES (1, (SELECT "theme" FROM "settings" WHERE "id" = 1), coalesce((SELECT "currency" FROM "settings" WHERE "id" = 1), 'USD'));--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "ad_insights" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "alert_rules" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "cogs_ledger" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "cogs_ledger" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "connections" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_channels" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "notification_log" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "notification_log" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "order_lines" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_runs" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "store_id" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ALTER COLUMN "store_id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN "store_id" integer;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD COLUMN "created_by" integer;--> statement-breakpoint
UPDATE "api_tokens" SET "store_id" = 1;--> statement-breakpoint
DROP INDEX IF EXISTS "ad_insights_campaign_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "notification_log_day_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "order_lines_order_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "orders_created_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "orders_customer_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "refunds_order_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "refunds_created_idx";--> statement-breakpoint
DROP INDEX IF EXISTS "variants_product_idx";--> statement-breakpoint
ALTER TABLE "ad_insights" DROP CONSTRAINT "ad_insights_date_ad_id_pk";--> statement-breakpoint
ALTER TABLE "cogs_ledger" DROP CONSTRAINT "cogs_ledger_variant_id_effective_from_pk";--> statement-breakpoint
ALTER TABLE "manual_ad_spend" DROP CONSTRAINT "manual_ad_spend_date_channel_pk";--> statement-breakpoint
ALTER TABLE "alert_rules" DROP CONSTRAINT "alert_rules_pkey";--> statement-breakpoint
ALTER TABLE "connections" DROP CONSTRAINT "connections_pkey";--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_pkey";--> statement-breakpoint
ALTER TABLE "order_lines" DROP CONSTRAINT "order_lines_pkey";--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_pkey";--> statement-breakpoint
ALTER TABLE "products" DROP CONSTRAINT "products_pkey";--> statement-breakpoint
ALTER TABLE "refunds" DROP CONSTRAINT "refunds_pkey";--> statement-breakpoint
ALTER TABLE "variants" DROP CONSTRAINT "variants_pkey";--> statement-breakpoint
ALTER TABLE "settings" ALTER COLUMN "id" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "ad_insights" ADD CONSTRAINT "ad_insights_store_id_date_ad_id_pk" PRIMARY KEY("store_id","date","ad_id");--> statement-breakpoint
ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_store_id_kind_pk" PRIMARY KEY("store_id","kind");--> statement-breakpoint
ALTER TABLE "cogs_ledger" ADD CONSTRAINT "cogs_ledger_store_id_variant_id_effective_from_pk" PRIMARY KEY("store_id","variant_id","effective_from");--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_store_id_provider_pk" PRIMARY KEY("store_id","provider");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD CONSTRAINT "manual_ad_spend_store_id_date_channel_pk" PRIMARY KEY("store_id","date","channel");--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "variants" ADD CONSTRAINT "variants_store_id_id_pk" PRIMARY KEY("store_id","id");--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_stores" ADD CONSTRAINT "user_stores_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_stores" ADD CONSTRAINT "user_stores_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_at_idx" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "ad_insights_campaign_idx" ON "ad_insights" USING btree ("store_id","campaign_id");--> statement-breakpoint
CREATE INDEX "notification_log_day_idx" ON "notification_log" USING btree ("store_id","day");--> statement-breakpoint
CREATE INDEX "order_lines_order_idx" ON "order_lines" USING btree ("store_id","order_id");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" USING btree ("store_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("store_id","customer_id");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("store_id","order_id");--> statement-breakpoint
CREATE INDEX "refunds_created_idx" ON "refunds" USING btree ("store_id","created_at");--> statement-breakpoint
CREATE INDEX "variants_product_idx" ON "variants" USING btree ("store_id","product_id");--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "theme";--> statement-breakpoint
ALTER TABLE "settings" DROP COLUMN "session_epoch";
