-- Who is on each published app's list from the day the list decides who opens it (decision F4): a
-- member of today, neither owner, administrator nor already in the Projeto, who read data through
-- the app or still holds a session at its published address, or who was given the app before
-- joining. They keep what they had: no role chosen and, in an app that declares roles, every one.
-- The earlier row of such a member, which admitted nothing while they were a member, is rewritten;
-- the row of a person from outside the company is untouched. Undo: delete the rows whose
-- granted_at is this statement's and that have every_role or no role.
INSERT INTO "projects"."app_access" ("company_id", "project_id", "person_id", "role", "every_role", "granted_at")
SELECT "project"."company_id", "project"."id", "member"."user_id", NULL,
  coalesce(jsonb_array_length("published"."manifest" -> 'roles'), 0) > 0,
  statement_timestamp()
FROM "apps"."app"
JOIN "apps"."app_version" AS "published" ON "published"."project_id" = "app"."project_id"
  AND "published"."id" = "app"."published_version_id"
JOIN "projects"."project" ON "project"."id" = "app"."project_id" AND "project"."deleting_since" IS NULL
JOIN "auth"."member" ON "member"."company_id" = "project"."company_id"
  AND "member"."role" NOT IN ('owner', 'admin')
WHERE NOT EXISTS (
    SELECT 1 FROM "projects"."project_member" AS "inside"
      WHERE "inside"."project_id" = "project"."id" AND "inside"."person_id" = "member"."user_id"
  )
  AND (
    EXISTS (
      SELECT 1 FROM "projects"."app_access" AS "given"
        WHERE "given"."project_id" = "project"."id" AND "given"."person_id" = "member"."user_id"
    )
    OR EXISTS (
      SELECT 1 FROM "data"."data_read" AS "read"
        WHERE "read"."company_id" = "project"."company_id" AND "read"."project_id" = "project"."id"
          AND "read"."person_id" = "member"."user_id" AND "read"."agent" = 'APP'
    )
    OR EXISTS (
      SELECT 1 FROM "apps"."app_session" AS "open"
        WHERE "open"."project_id" = "project"."id" AND "open"."person_id" = "member"."user_id"
          AND "open"."host_label" = "project"."host_label"
    )
  )
ON CONFLICT ("project_id", "person_id") DO UPDATE
  SET "role" = NULL, "every_role" = excluded."every_role", "granted_at" = excluded."granted_at";
