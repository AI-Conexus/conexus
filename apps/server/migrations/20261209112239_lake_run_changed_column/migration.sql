-- contract: lake_run_code only widens, taking COPY_COLUMN_TYPE_CHANGED; the three new columns start null and every row passes lake_run_changed (data D6).
ALTER TABLE "copies"."lake_run" ADD COLUMN "changed_column" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "changed_from" jsonb;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD COLUMN "changed_to" jsonb;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD CONSTRAINT "lake_run_changed" CHECK (("code" IS DISTINCT FROM 'COPY_COLUMN_TYPE_CHANGED' AND "changed_column" IS NULL AND "changed_from" IS NULL AND "changed_to" IS NULL) OR ("code" = 'COPY_COLUMN_TYPE_CHANGED' AND "changed_column" IS NOT NULL AND "changed_from" IS NOT NULL AND "changed_to" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "copies"."lake_run" DROP CONSTRAINT "lake_run_code", ADD CONSTRAINT "lake_run_code" CHECK ("code" IS NULL OR ("outcome" = 'ERROR' AND "code" IN ('COPY_SOURCE_NEEDS_REAUTH', 'COPY_SOURCE_REFUSED', 'COPY_SOURCE_UNREACHABLE', 'COPY_SOURCE_UNREADABLE', 'COPY_LAKE_UNAVAILABLE', 'COPY_TASK_LOST', 'COPY_LAKE_WRITE_FAILED', 'COPY_PUBLISH_FAILED', 'COPY_SOURCE_EMPTIED', 'COPY_COLUMN_TYPE_CHANGED')));
