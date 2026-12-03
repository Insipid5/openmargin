-- v0.4: pixel attribution. One row of settings (public write-only ingest key, allowed shop
-- origins, lookback) per store, and the on-site events the Shopify custom pixel sends.
CREATE TABLE "pixel_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"store_id" integer NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"visitor" text NOT NULL,
	"client" text,
	"host" text,
	"path" text,
	"referrer_host" text,
	"utm_source" text,
	"utm_medium" text,
	"utm_campaign" text,
	"utm_content" text,
	"utm_term" text,
	"click_id" text,
	"order_id" text,
	"checkout_token" text,
	"value" numeric(14, 2),
	"currency" text,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "pixel_settings" (
	"store_id" integer PRIMARY KEY NOT NULL,
	"ingest_key" text NOT NULL,
	"allowed_origins" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lookback_days" integer DEFAULT 30 NOT NULL,
	"last_event_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone,
	CONSTRAINT "pixel_settings_ingest_key_unique" UNIQUE("ingest_key")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "pixel_events_event_uq" ON "pixel_events" USING btree ("store_id","event_id");--> statement-breakpoint
CREATE INDEX "pixel_events_at_idx" ON "pixel_events" USING btree ("store_id","at");--> statement-breakpoint
CREATE INDEX "pixel_events_visitor_idx" ON "pixel_events" USING btree ("store_id","visitor");--> statement-breakpoint
CREATE INDEX "pixel_events_order_idx" ON "pixel_events" USING btree ("store_id","order_id");