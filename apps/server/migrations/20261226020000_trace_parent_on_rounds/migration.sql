ALTER TABLE "copies"."lake_run" ADD COLUMN "trace_parent" text;--> statement-breakpoint
ALTER TABLE "treatment"."run" ADD COLUMN "trace_parent" text;
