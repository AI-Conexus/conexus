CREATE SCHEMA "saved_queries";
--> statement-breakpoint
CREATE TABLE "saved_queries"."saved_query" (
	"id" uuid PRIMARY KEY,
	"company_id" text NOT NULL,
	"person_id" text NOT NULL,
	"name" text NOT NULL,
	"sql" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "saved_query_name" CHECK (char_length("name") between 1 and 80 and "name" = btrim("name")),
	CONSTRAINT "saved_query_sql" CHECK (char_length("sql") between 1 and 4000)
);
--> statement-breakpoint
ALTER TABLE "saved_queries"."saved_query" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "saved_query_person_newest" ON "saved_queries"."saved_query" ("company_id","person_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "saved_queries"."saved_query" ADD CONSTRAINT "saved_query_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "saved_queries"."saved_query" ADD CONSTRAINT "saved_query_member_fkey" FOREIGN KEY ("company_id","person_id") REFERENCES "auth"."member"("company_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "company_all" ON "saved_queries"."saved_query" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '') and person_id = nullif(current_setting('conexus.person_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), '') and person_id = nullif(current_setting('conexus.person_id', true), ''));