ALTER TABLE "copies"."lake_copy" ADD COLUMN "full_read" text DEFAULT 'WEEKLY' NOT NULL;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "full_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD CONSTRAINT "lake_copy_full_read" CHECK ("full_read" IN ('WEEKLY', 'OFF'));