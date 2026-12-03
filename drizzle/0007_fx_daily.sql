CREATE TABLE "fx_daily" (
	"day" date NOT NULL,
	"currency" text NOT NULL,
	"per_eur" numeric(20, 10) NOT NULL,
	"source" text DEFAULT 'ecb' NOT NULL,
	CONSTRAINT "fx_daily_day_currency_pk" PRIMARY KEY("day","currency")
);
--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "original_spend" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "original_value" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "fx_rate" numeric(20, 10);--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "fx_date" date;--> statement-breakpoint
ALTER TABLE "ad_insights" ADD COLUMN "fx_source" text;--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "original_spend" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "original_value" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "fx_rate" numeric(20, 10);--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "fx_date" date;--> statement-breakpoint
ALTER TABLE "manual_ad_spend" ADD COLUMN "fx_source" text;