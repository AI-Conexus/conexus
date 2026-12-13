ALTER TABLE "copies"."lake_table" ADD COLUMN "bytes" bigint;--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD COLUMN "created_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD CONSTRAINT "lake_table_bytes" CHECK ("bytes" IS NULL OR "bytes" >= 0);--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD CONSTRAINT "lake_table_created" CHECK ("created_by" IS NULL OR "created_at" IS NOT NULL);