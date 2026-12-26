CREATE TABLE "treatment"."table_move" (
	"company_id" text PRIMARY KEY,
	"layer" text NOT NULL,
	"table_id" text NOT NULL,
	"from_name" text NOT NULL,
	"folder" text,
	"to_name" text NOT NULL,
	"moved_by" text NOT NULL,
	CONSTRAINT "treatment_table_move_layer" CHECK ("layer" IN ('silver', 'gold'))
);
--> statement-breakpoint
ALTER TABLE "treatment"."table_move" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "company_all" ON "treatment"."table_move" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_select" ON "treatment"."table_move" AS PERMISSIVE FOR SELECT TO "hub_operator" USING (auth.is_installation_administrator(nullif(current_setting('conexus.person_id', true), '')) and company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_delete" ON "treatment"."table_move" AS PERMISSIVE FOR DELETE TO "hub_operator" USING (auth.is_installation_administrator(nullif(current_setting('conexus.person_id', true), '')) and company_id = nullif(current_setting('conexus.company_id', true), ''));