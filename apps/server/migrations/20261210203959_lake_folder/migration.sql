CREATE TABLE "copies"."lake_folder" (
	"company_id" text,
	"layer" text,
	"path" text,
	CONSTRAINT "lake_folder_pkey" PRIMARY KEY("company_id","layer","path"),
	CONSTRAINT "lake_folder_layer" CHECK ("layer" IN ('bronze', 'silver', 'gold')),
	CONSTRAINT "lake_folder_path" CHECK ("path" ~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*(__[a-z][a-z0-9]*(_[a-z0-9]+)*)?$'),
	CONSTRAINT "lake_folder_path_length" CHECK (char_length("path") <= 57)
);
--> statement-breakpoint
ALTER TABLE "copies"."lake_folder" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "copies"."lake_folder" ADD CONSTRAINT "lake_folder_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "company_all" ON "copies"."lake_folder" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));