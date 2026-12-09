ALTER TABLE "copies"."lake_table_run" ADD COLUMN "source_before" bigint;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "source_after" bigint;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "source_lake" bigint;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD CONSTRAINT "lake_table_run_totals" CHECK (num_nulls("source_before", "source_after", "source_lake") IN (0, 3));