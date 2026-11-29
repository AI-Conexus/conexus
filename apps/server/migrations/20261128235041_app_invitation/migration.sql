-- contract: as colunas project_id e app_role e o check saem de auth.invitation; o código de antes lê convites de app ali, e os abertos foram copiados para projects.app_invitation acima
CREATE TABLE "projects"."app_invitation" (
	"id" text PRIMARY KEY,
	"company_id" text NOT NULL,
	"project_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"inviter_id" text NOT NULL,
	"attempt_key" text NOT NULL,
	"mailed_at" timestamp with time zone,
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_invitation_company_id_attempt_key_key" UNIQUE("company_id","attempt_key"),
	CONSTRAINT "app_invitation_status" CHECK ("status" in ('pending', 'accepted', 'rejected', 'canceled'))
);
--> statement-breakpoint
ALTER TABLE "projects"."app_invitation" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "projects"."app_invitation" ADD CONSTRAINT "app_invitation_company_id_project_id_fkey" FOREIGN KEY ("company_id","project_id") REFERENCES "projects"."project"("company_id","id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE UNIQUE INDEX "app_invitation_pending_key" ON "projects"."app_invitation" ("company_id",lower("email"),"project_id") WHERE "status" = 'pending';
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE projects.app_invitation TO hub_company;
--> statement-breakpoint
GRANT SELECT, UPDATE ON TABLE projects.app_invitation TO hub_invitation;
--> statement-breakpoint
CREATE POLICY "company_all" ON "projects"."app_invitation" AS PERMISSIVE FOR ALL TO "hub_company" USING (company_id = nullif(current_setting('conexus.company_id', true), '')) WITH CHECK (company_id = nullif(current_setting('conexus.company_id', true), ''));
--> statement-breakpoint
CREATE POLICY "invitation_all" ON "projects"."app_invitation" AS PERMISSIVE FOR ALL TO "hub_invitation" USING (id = nullif(current_setting('conexus.invitation_id', true), '')) WITH CHECK (id = nullif(current_setting('conexus.invitation_id', true), ''));
--> statement-breakpoint
ALTER POLICY "invitation_all" ON "auth"."company" TO "hub_invitation" USING (exists (select 1 from auth.invitation i where i.id = nullif(current_setting('conexus.invitation_id', true), '') and i.company_id = company.id)
        or exists (select 1 from projects.app_invitation a where a.id = nullif(current_setting('conexus.invitation_id', true), '') and a.company_id = company.id)) WITH CHECK (exists (select 1 from auth.invitation i where i.id = nullif(current_setting('conexus.invitation_id', true), '') and i.company_id = company.id)
        or exists (select 1 from projects.app_invitation a where a.id = nullif(current_setting('conexus.invitation_id', true), '') and a.company_id = company.id));
--> statement-breakpoint
ALTER POLICY "invitation_all" ON "auth"."user" TO "hub_invitation" USING (id = nullif(current_setting('conexus.person_id', true), '')
        or exists (select 1 from auth.invitation i where i.id = nullif(current_setting('conexus.invitation_id', true), '')
          and (i.inviter_id = "user".id or lower(i.email) = "user".email))
        or exists (select 1 from projects.app_invitation a where a.id = nullif(current_setting('conexus.invitation_id', true), '')
          and (a.inviter_id = "user".id or lower(a.email) = "user".email))) WITH CHECK (id = nullif(current_setting('conexus.person_id', true), '')
        or exists (select 1 from auth.invitation i where i.id = nullif(current_setting('conexus.invitation_id', true), '')
          and (i.inviter_id = "user".id or lower(i.email) = "user".email))
        or exists (select 1 from projects.app_invitation a where a.id = nullif(current_setting('conexus.invitation_id', true), '')
          and (a.inviter_id = "user".id or lower(a.email) = "user".email)));
--> statement-breakpoint
ALTER POLICY "invitation_insert" ON "projects"."app_access" TO "hub_invitation" WITH CHECK (exists (select 1 from projects.app_invitation i
        join auth."user" u on lower(u.email) = lower(i.email)
        where i.id = nullif(current_setting('conexus.invitation_id', true), '') and i.company_id = app_access.company_id
          and i.project_id = app_access.project_id and i.role is not distinct from app_access.role
          and u.id = app_access.person_id));
--> statement-breakpoint
ALTER POLICY "invitation_select" ON "projects"."app_access" TO "hub_invitation" USING (exists (select 1 from projects.app_invitation i
        join auth."user" u on lower(u.email) = lower(i.email)
        where i.id = nullif(current_setting('conexus.invitation_id', true), '') and i.project_id = app_access.project_id
          and u.id = app_access.person_id));
--> statement-breakpoint
ALTER POLICY "invitation_select" ON "projects"."project" TO "hub_invitation" USING (exists (select 1 from projects.app_invitation i where i.id = nullif(current_setting('conexus.invitation_id', true), '')
        and i.company_id = project.company_id and i.project_id = project.id));
--> statement-breakpoint
DO $$
DECLARE orphans integer;
BEGIN
  SELECT count(*) INTO orphans FROM auth.invitation i
  WHERE i.project_id IS NOT NULL AND i.status = 'pending'
    AND NOT EXISTS (SELECT 1 FROM projects.project p WHERE p.company_id = i.company_id AND p.id = i.project_id);
  IF orphans > 0 THEN
    RAISE EXCEPTION 'convites de app abertos sem Projeto: %', orphans;
  END IF;
END $$;
--> statement-breakpoint
INSERT INTO projects.app_invitation
  (id, company_id, project_id, email, role, status, expires_at, inviter_id, attempt_key, mailed_at, revision, created_at)
SELECT i.id, i.company_id, i.project_id, i.email, i.app_role, i.status, i.expires_at, i.inviter_id, i.attempt_key, i.mailed_at, i.revision, i.created_at
FROM auth.invitation i
WHERE i.project_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM projects.project p WHERE p.company_id = i.company_id AND p.id = i.project_id);
--> statement-breakpoint
DELETE FROM auth.invitation WHERE project_id IS NOT NULL;
--> statement-breakpoint
DROP INDEX "auth"."invitation_pending_email_key";
--> statement-breakpoint
ALTER TABLE "auth"."invitation" DROP CONSTRAINT "invitation_kind";
--> statement-breakpoint
ALTER TABLE "auth"."invitation" DROP COLUMN "project_id";
--> statement-breakpoint
ALTER TABLE "auth"."invitation" DROP COLUMN "app_role";
--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_pending_email_key" ON "auth"."invitation" ("company_id",lower("email")) WHERE "status" = 'pending';
