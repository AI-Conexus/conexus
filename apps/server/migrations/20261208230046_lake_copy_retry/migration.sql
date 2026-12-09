ALTER TABLE "copies"."lake_copy" ADD COLUMN "retry_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "retryable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD CONSTRAINT "lake_run_retry" CHECK ("retry_at" IS NULL OR "outcome" = 'ERROR');