-- Who answers for each app published before step C: who approved the request of its published
-- version. An app published with no approved request keeps no one (founder, 2026-11-30, decision 2a).
UPDATE "apps"."app" SET "published_by" = (
  SELECT "request"."decided_by" FROM "requests"."request"
    JOIN "apps"."app_version" ON "app_version"."project_id" = "request"."project_id" AND "app_version"."number" = "request"."number"
    WHERE "app_version"."id" = "app"."published_version_id" AND "request"."state" = 'APPROVED'
    ORDER BY "request"."created_at" DESC LIMIT 1
) WHERE "published_by" IS NULL AND "published_version_id" IS NOT NULL;
