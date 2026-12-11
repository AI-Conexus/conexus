ALTER TABLE "copies"."lake_table" ADD COLUMN "silver_name" text;--> statement-breakpoint
ALTER TABLE "treatment"."version" ADD COLUMN "renamed" jsonb;--> statement-breakpoint
CREATE UNIQUE INDEX "lake_table_silver_name_key" ON "copies"."lake_table" ("company_id",lower(coalesce("silver_name", "name")));--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD CONSTRAINT "lake_table_silver_name" CHECK ("silver_name" ~ '^(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$');--> statement-breakpoint
ALTER TABLE "treatment"."version" ADD CONSTRAINT "treatment_version_renamed" CHECK (jsonb_typeof("renamed") = 'object');