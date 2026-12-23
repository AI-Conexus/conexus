ALTER TABLE "copies"."lake_run" ADD COLUMN "requested_by" text;--> statement-breakpoint
ALTER TABLE "treatment"."run" ADD COLUMN "requested_by" text;--> statement-breakpoint
ALTER TABLE "treatment"."run" ADD COLUMN "data_read_bytes" bigint;--> statement-breakpoint
ALTER TABLE "treatment"."run" ADD COLUMN "engine_ms" bigint;