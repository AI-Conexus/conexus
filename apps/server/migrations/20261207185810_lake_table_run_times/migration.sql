ALTER TABLE "copies"."lake_table_run" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "ended_at" timestamp with time zone;