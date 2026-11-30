-- contract: the person's scope served only the row policies of the library's tables, which left in 20261129020726; no transaction enters it now (card auth-do-zero U6, criterion 24).
-- Custom SQL: Drizzle generates no role and no grant (data D5). Roles belong to the whole server and tests create many databases on one, so a role still granted in another database stays there until that database goes.
REVOKE ALL ON TABLE auth.company, auth.invitation, auth.member, auth."user" FROM hub_person;--> statement-breakpoint
REVOKE USAGE ON SCHEMA auth FROM hub_person;--> statement-breakpoint
DO $$ BEGIN
  DROP ROLE hub_person;
EXCEPTION WHEN dependent_objects_still_exist THEN NULL;
END $$;
