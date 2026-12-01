-- Who is in each Projeto made before part 2 of access (decision F3): a developer of today who built
-- in it, by sending or publishing a version, conversing with the Builder or reading data through
-- it. The creator is who sent its oldest version left, if a developer today. A Projeto with no such
-- trace stays with the owners and administrators, who read every one. Undo: delete the rows whose
-- granted_at is this migration's now(), one instant for the whole transaction.
INSERT INTO "projects"."project_member" ("company_id", "project_id", "person_id", "creator", "granted_at")
SELECT "built"."company_id", "built"."project_id", "built"."person_id",
  "built"."person_id" IS NOT DISTINCT FROM (
    SELECT "first"."sent_by" FROM "apps"."app_version" AS "first"
      WHERE "first"."project_id" = "built"."project_id"
      ORDER BY "first"."created_at", "first"."number" LIMIT 1
  ),
  now()
FROM (
  SELECT "company_id", "project_id", "sent_by" AS "person_id" FROM "apps"."app_version"
  UNION SELECT "company_id", "project_id", "published_by" FROM "apps"."app" WHERE "published_by" IS NOT NULL
  UNION SELECT "company_id", "project_id", "person_id" FROM "projects"."conversation"
    WHERE "agent" = 'builder' AND "project_id" IS NOT NULL
  UNION SELECT "company_id", "project_id", "person_id" FROM "data"."data_read"
    WHERE "agent" = 'BUILDER' AND "project_id" IS NOT NULL
) AS "built"
JOIN "projects"."project" ON "project"."company_id" = "built"."company_id"
  AND "project"."id" = "built"."project_id" AND "project"."deleting_since" IS NULL
JOIN "auth"."member" ON "member"."company_id" = "built"."company_id"
  AND "member"."user_id" = "built"."person_id" AND "member"."role" = 'developer'
ON CONFLICT DO NOTHING;
