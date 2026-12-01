CREATE TABLE "projects"."project_member" (
	"company_id" text NOT NULL,
	"project_id" text,
	"person_id" text,
	"creator" boolean DEFAULT false NOT NULL,
	"granted_at" timestamp with time zone DEFAULT statement_timestamp() NOT NULL,
	CONSTRAINT "project_member_pkey" PRIMARY KEY("project_id","person_id")
);
--> statement-breakpoint
ALTER TABLE "projects"."project_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "project_member_creator_key" ON "projects"."project_member" ("project_id") WHERE "creator";--> statement-breakpoint
ALTER TABLE "projects"."project_member" ADD CONSTRAINT "project_member_company_id_project_id_fkey" FOREIGN KEY ("company_id","project_id") REFERENCES "projects"."project"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "projects"."project_member" ADD CONSTRAINT "project_member_company_id_person_id_fkey" FOREIGN KEY ("company_id","person_id") REFERENCES "auth"."member"("company_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "company_all" ON "projects"."project_member" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));