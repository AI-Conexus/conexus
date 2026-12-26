ALTER TABLE "copies"."lake_table" ADD COLUMN "place" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD COLUMN "header_change" jsonb;--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD CONSTRAINT "lake_table_header_change" CHECK (jsonb_typeof("header_change") = 'object');