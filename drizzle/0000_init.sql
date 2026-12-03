CREATE TABLE "ad_insights" (
	"date" date NOT NULL,
	"ad_id" text NOT NULL,
	"ad_name" text NOT NULL,
	"adset_id" text NOT NULL,
	"adset_name" text NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"spend" numeric(14, 2) DEFAULT 0 NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"purchases" numeric(12, 2) DEFAULT 0 NOT NULL,
	"purchase_value" numeric(14, 2) DEFAULT 0 NOT NULL,
	CONSTRAINT "ad_insights_date_ad_id_pk" PRIMARY KEY("date","ad_id")
);
--> statement-breakpoint
CREATE TABLE "connections" (
	"provider" text PRIMARY KEY NOT NULL,
	"account" text NOT NULL,
	"encrypted_token" text NOT NULL,
	"last_synced_at" timestamp with time zone,
	"cursor" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" text PRIMARY KEY NOT NULL,
	"first_order_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"product_id" text,
	"variant_id" text,
	"title" text NOT NULL,
	"variant_title" text,
	"sku" text,
	"quantity" integer NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	"currency" text NOT NULL,
	"customer_id" text,
	"financial_status" text,
	"gateway" text,
	"shipping_method" text,
	"gross_sales" numeric(14, 2) NOT NULL,
	"discounts" numeric(14, 2) DEFAULT 0 NOT NULL,
	"shipping_charged" numeric(14, 2) DEFAULT 0 NOT NULL,
	"taxes" numeric(14, 2) DEFAULT 0 NOT NULL,
	"total_price" numeric(14, 2) NOT NULL,
	"test" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"lines" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"payment_fee_percent" numeric(6, 3) DEFAULT 2.9 NOT NULL,
	"payment_fee_fixed" numeric(14, 2) DEFAULT 0.3 NOT NULL,
	"gateway_fees" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"fulfilment_cost_per_order" numeric(14, 2) DEFAULT 0 NOT NULL,
	"shipping_rates" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"shipping_cost_from_charged" boolean DEFAULT true NOT NULL,
	"monthly_fixed_costs" numeric(14, 2) DEFAULT 0 NOT NULL,
	"default_cogs_percent" numeric(6, 3) DEFAULT 30 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"trigger" text DEFAULT 'manual' NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"records" integer DEFAULT 0 NOT NULL,
	"message" text
);
--> statement-breakpoint
CREATE TABLE "variants" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"title" text NOT NULL,
	"sku" text,
	"price" numeric(14, 2) DEFAULT 0 NOT NULL,
	"unit_cost" numeric(14, 2)
);
--> statement-breakpoint
CREATE INDEX "ad_insights_campaign_idx" ON "ad_insights" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "order_lines_order_idx" ON "order_lines" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "refunds_created_idx" ON "refunds" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "variants_product_idx" ON "variants" USING btree ("product_id");