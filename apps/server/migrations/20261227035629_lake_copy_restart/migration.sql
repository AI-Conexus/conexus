ALTER TABLE "copies"."lake_copy" ADD COLUMN "copied_account" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "answered_account" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "answered_same" boolean;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "answered_by" uuid;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "copies"."lake_copy" ADD COLUMN "restarted_at" timestamp with time zone;
