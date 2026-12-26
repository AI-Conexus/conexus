ALTER TABLE "copies"."lake_run" ADD COLUMN "system_reference" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD CONSTRAINT "lake_run_system_reference" CHECK ("system_reference" IS NULL OR ("outcome" = 'ERROR' AND char_length("system_reference") <= 128));--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "only_tables" text[];