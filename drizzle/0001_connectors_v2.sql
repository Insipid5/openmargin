ALTER TABLE "connections" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "connections" ADD COLUMN "warning" text;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "unit_cost" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "taxes_included" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "tax" numeric(14, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Date existing order lines with the current variant cost; new lines get theirs at sync time.
UPDATE "order_lines" SET "unit_cost" = "variants"."unit_cost" FROM "variants" WHERE "order_lines"."variant_id" = "variants"."id" AND "order_lines"."unit_cost" IS NULL;
