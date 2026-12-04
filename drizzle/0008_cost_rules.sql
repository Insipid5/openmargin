CREATE TABLE "cost_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"effective_from" date,
	"effective_to" date,
	"countries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"methods" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gateways" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"min_grams" integer,
	"max_grams" integer,
	"fixed_cents" integer DEFAULT 0 NOT NULL,
	"per_kg_cents" integer DEFAULT 0 NOT NULL,
	"per_item_cents" integer DEFAULT 0 NOT NULL,
	"percent" numeric(7, 4) DEFAULT 0 NOT NULL,
	"import_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'fixed' NOT NULL,
	"amount" numeric(14, 2) DEFAULT 0 NOT NULL,
	"percent" numeric(7, 4) DEFAULT 0 NOT NULL,
	"recurrence" text DEFAULT 'monthly' NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"channel" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_cost_overrides" (
	"store_id" integer NOT NULL,
	"order_id" text NOT NULL,
	"shipping_cost" numeric(14, 2) NOT NULL,
	"source" text DEFAULT 'csv' NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_cost_overrides_store_id_order_id_pk" PRIMARY KEY("store_id","order_id")
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "weight_grams" integer;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "ship_country" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "sales_channel" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "shipping_carrier" text;--> statement-breakpoint
CREATE INDEX "cost_rules_store_idx" ON "cost_rules" USING btree ("store_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "cost_rules_import_uq" ON "cost_rules" USING btree ("store_id","import_key");--> statement-breakpoint
CREATE INDEX "expenses_store_idx" ON "expenses" USING btree ("store_id");