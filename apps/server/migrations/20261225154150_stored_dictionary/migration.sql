ALTER TABLE "connectors"."discovered_table" ADD COLUMN "columns" jsonb;--> statement-breakpoint
ALTER TABLE "connectors"."discovered_table" ADD COLUMN "read_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connectors"."discovered_table" ADD COLUMN "not_served" jsonb;
