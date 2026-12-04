CREATE TABLE "ad_campaign_spend" (
	"store_id" integer NOT NULL,
	"date" date NOT NULL,
	"channel" text NOT NULL,
	"campaign_id" text NOT NULL,
	"campaign_name" text NOT NULL,
	"spend" numeric(14, 2) NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"conversions" numeric(12, 2) DEFAULT 0 NOT NULL,
	"conversion_value" numeric(14, 2) DEFAULT 0 NOT NULL,
	"currency" text,
	"original_spend" numeric(14, 2),
	"original_value" numeric(14, 2),
	"fx_rate" numeric(20, 10),
	"fx_date" date,
	"fx_source" text,
	"source" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_campaign_spend_store_id_date_channel_campaign_id_pk" PRIMARY KEY("store_id","date","channel","campaign_id")
);
--> statement-breakpoint
CREATE TABLE "ad_ingest" (
	"store_id" integer PRIMARY KEY NOT NULL,
	"key_hash" text NOT NULL,
	"encrypted_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone,
	"last_push_at" timestamp with time zone,
	"last_push_rows" integer,
	"last_push_account" text,
	"last_error" text,
	CONSTRAINT "ad_ingest_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "import_batches" (
	"id" serial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"target" text NOT NULL,
	"preset" text,
	"file_name" text,
	"file_hash" text NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"changed" integer DEFAULT 0 NOT NULL,
	"unchanged" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"undo" jsonb DEFAULT '{"before":[]}'::jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "store_prefs" (
	"store_id" integer PRIMARY KEY NOT NULL,
	"monthly_profit_goal" numeric(14, 2),
	"home_page" text DEFAULT 'overview' NOT NULL,
	"setup" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "import_batches_store_idx" ON "import_batches" USING btree ("store_id","created_at");