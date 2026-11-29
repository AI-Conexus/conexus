CREATE TABLE "projects"."conversation" (
	"id" uuid PRIMARY KEY,
	"company_id" text NOT NULL,
	"project_id" text,
	"person_id" text NOT NULL,
	"agent" text NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"attempt_key" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conversation_attempt_key" UNIQUE("company_id","person_id","attempt_key"),
	CONSTRAINT "conversation_agent" CHECK ("agent" in ('builder')),
	CONSTRAINT "conversation_builder_in_project" CHECK ("agent" <> 'builder' or "project_id" is not null),
	CONSTRAINT "conversation_visibility" CHECK ("visibility" in ('private'))
);
--> statement-breakpoint
ALTER TABLE "projects"."conversation" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "conversation_owner_idx" ON "projects"."conversation" ("company_id","person_id","project_id","created_at");--> statement-breakpoint
ALTER TABLE "projects"."conversation" ADD CONSTRAINT "conversation_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "projects"."conversation" ADD CONSTRAINT "conversation_project_fkey" FOREIGN KEY ("company_id","project_id") REFERENCES "projects"."project"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "projects"."conversation" ADD CONSTRAINT "conversation_member_fkey" FOREIGN KEY ("company_id","person_id") REFERENCES "auth"."member"("company_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "company_all" ON "projects"."conversation" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')
  and (person_id = nullif(current_setting('conexus.person_id', true), '') or nullif(current_setting('conexus.person_id', true), '') is null)) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), '')
  and (person_id = nullif(current_setting('conexus.person_id', true), '') or nullif(current_setting('conexus.person_id', true), '') is null));