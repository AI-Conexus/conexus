CREATE TABLE "treatment"."moved_table" (
	"id" text PRIMARY KEY,
	"company_id" text NOT NULL,
	"layer" text NOT NULL,
	"old_name" text NOT NULL,
	"table_id" text NOT NULL,
	"moved_at" timestamp with time zone NOT NULL,
	CONSTRAINT "treatment_moved_table_layer" CHECK ("layer" IN ('silver', 'gold')),
	CONSTRAINT "treatment_moved_table_old_name" CHECK ("old_name" ~ '^(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$')
);
--> statement-breakpoint
ALTER TABLE "treatment"."moved_table" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "treatment_moved_table_old_name_idx" ON "treatment"."moved_table" ("company_id","layer","old_name","moved_at" DESC NULLS LAST);--> statement-breakpoint
CREATE POLICY "company_all" ON "treatment"."moved_table" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_select" ON "treatment"."moved_table" AS PERMISSIVE FOR SELECT TO "hub_operator" USING (auth.is_installation_administrator(nullif(current_setting('conexus.person_id', true), '')) and company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_delete" ON "treatment"."moved_table" AS PERMISSIVE FOR DELETE TO "hub_operator" USING (auth.is_installation_administrator(nullif(current_setting('conexus.person_id', true), '')) and company_id = nullif(current_setting('conexus.company_id', true), ''));