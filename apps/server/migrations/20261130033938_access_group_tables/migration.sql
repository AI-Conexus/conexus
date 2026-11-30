CREATE SCHEMA "access";
--> statement-breakpoint
CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE TABLE "access"."data_grant" (
	"id" uuid PRIMARY KEY,
	"company_id" text NOT NULL,
	"to_kind" text NOT NULL,
	"person_id" text,
	"team_id" text,
	"on_kind" text NOT NULL,
	"connection_id" uuid,
	"operation_id" text,
	"level" text,
	"layer" text,
	"lake_table_id" uuid,
	"treatment_model_id" text,
	"granted_by" text NOT NULL,
	"granted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "data_grant_one_key" UNIQUE NULLS NOT DISTINCT("company_id","to_kind","person_id","team_id","on_kind","connection_id","operation_id","layer","lake_table_id","treatment_model_id"),
	CONSTRAINT "data_grant_to_kind" CHECK ("to_kind" in ('COMPANY', 'TEAM', 'PERSON')),
	CONSTRAINT "data_grant_on_kind" CHECK ("on_kind" in ('CONNECTION', 'TOOL', 'LAYER', 'LAKE_TABLE', 'TREATMENT_MODEL')),
	CONSTRAINT "data_grant_level" CHECK ("level" in ('READ', 'WRITE')),
	CONSTRAINT "data_grant_layer" CHECK ("layer" in ('current', 'tratado', 'negocio')),
	CONSTRAINT "data_grant_to" CHECK (("to_kind" = 'PERSON') = ("person_id" is not null) and ("to_kind" = 'TEAM') = ("team_id" is not null)),
	CONSTRAINT "data_grant_on" CHECK (("connection_id" is not null) = ("on_kind" in ('CONNECTION', 'TOOL'))
        and ("operation_id" is not null) = ("on_kind" = 'TOOL')
        and ("level" is not null) = ("on_kind" = 'CONNECTION')
        and ("layer" is not null) = ("on_kind" in ('LAYER', 'LAKE_TABLE'))
        and ("lake_table_id" is not null) = ("on_kind" = 'LAKE_TABLE')
        and ("treatment_model_id" is not null) = ("on_kind" = 'TREATMENT_MODEL')
        and ("on_kind" <> 'LAKE_TABLE' or "layer" in ('current', 'tratado')))
);
--> statement-breakpoint
ALTER TABLE "access"."data_grant" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "audit"."admin_entry" (
	"id" uuid PRIMARY KEY,
	"company_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text NOT NULL,
	"actor_kind" text NOT NULL,
	"kind" text NOT NULL,
	"subject_person_id" text,
	"detail" jsonb NOT NULL,
	CONSTRAINT "admin_entry_actor_kind" CHECK ("actor_kind" in ('MEMBER', 'OPERATOR', 'SELF')),
	CONSTRAINT "admin_entry_kind" CHECK ("kind" in ('MEMBER_ROLE_CHANGED', 'MEMBER_REMOVED', 'MEMBER_LEFT', 'INVITATION_CREATED', 'INVITATION_CANCELED', 'INVITATION_RENEWED', 'INVITATION_ACCEPTED', 'APP_ACCESS_CHANGED', 'APP_ACCESS_REVOKED', 'CONNECTION_LINKED', 'CONNECTION_REMOVED', 'PROJECT_CONNECTION_GRANTED', 'PROJECT_CONNECTION_REVOKED', 'PUBLISH_REQUEST_DECIDED', 'APP_VERSION_PUBLISHED', 'TEAM_CREATED', 'TEAM_RENAMED', 'TEAM_REMOVED', 'TEAM_MEMBER_ADDED', 'TEAM_MEMBER_REMOVED', 'DATA_GRANT_SET', 'APP_REASSIGNED', 'APP_PUBLISHER_LEFT'))
);
--> statement-breakpoint
ALTER TABLE "audit"."admin_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "auth"."team" (
	"id" text PRIMARY KEY,
	"company_id" text NOT NULL,
	"name" text NOT NULL,
	"member_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "team_company_id_id_key" UNIQUE("company_id","id")
);
--> statement-breakpoint
CREATE TABLE "auth"."team_member" (
	"id" text PRIMARY KEY,
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"membership_key" text CONSTRAINT "team_member_membership_key_key" UNIQUE,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "apps"."app" ADD COLUMN "published_by" text;--> statement-breakpoint
ALTER TABLE "auth"."invitation" ADD COLUMN "team_id" text;--> statement-breakpoint
ALTER TABLE "auth"."session" ADD COLUMN "active_team_id" text;--> statement-breakpoint
ALTER TABLE "connectors"."connection" ADD CONSTRAINT "connection_company_id_id_key" UNIQUE("company_id","id");--> statement-breakpoint
CREATE INDEX "data_grant_team_idx" ON "access"."data_grant" ("company_id","team_id");--> statement-breakpoint
CREATE INDEX "data_grant_person_idx" ON "access"."data_grant" ("company_id","person_id");--> statement-breakpoint
CREATE INDEX "admin_entry_company_newest_idx" ON "audit"."admin_entry" ("company_id","at" DESC,"id" DESC);--> statement-breakpoint
CREATE INDEX "team_member_team_id_idx" ON "auth"."team_member" ("team_id");--> statement-breakpoint
CREATE INDEX "team_member_user_id_idx" ON "auth"."team_member" ("user_id");--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_member_fkey" FOREIGN KEY ("company_id","person_id") REFERENCES "auth"."member"("company_id","user_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_team_fkey" FOREIGN KEY ("company_id","team_id") REFERENCES "auth"."team"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_connection_fkey" FOREIGN KEY ("company_id","connection_id") REFERENCES "connectors"."connection"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_lake_table_fkey" FOREIGN KEY ("company_id","lake_table_id") REFERENCES "copies"."lake_table"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_treatment_model_fkey" FOREIGN KEY ("company_id","treatment_model_id") REFERENCES "treatment"."model"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "audit"."admin_entry" ADD CONSTRAINT "admin_entry_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "auth"."team" ADD CONSTRAINT "team_company_id_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "auth"."company"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "auth"."team_member" ADD CONSTRAINT "team_member_team_id_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "auth"."team"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "auth"."team_member" ADD CONSTRAINT "team_member_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE RESTRICT;--> statement-breakpoint
CREATE POLICY "company_all" ON "access"."data_grant" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "company_all" ON "audit"."admin_entry" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));--> statement-breakpoint
CREATE POLICY "operator_insert" ON "audit"."admin_entry" AS PERMISSIVE FOR INSERT TO "hub_operator" WITH CHECK (auth.is_installation_administrator(nullif(current_setting('conexus.person_id', true), '')) and company_id = nullif(current_setting('conexus.company_id', true), ''));