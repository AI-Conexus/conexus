ALTER TABLE "connectors"."connection" ADD COLUMN "slug" text DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "connectors"."connection" ADD CONSTRAINT "connection_slug_key" UNIQUE("company_id","slug");--> statement-breakpoint
ALTER TABLE "connectors"."connection" ADD CONSTRAINT "connection_slug" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 40);