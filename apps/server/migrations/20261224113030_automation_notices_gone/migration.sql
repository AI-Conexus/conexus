-- contract: the automations left with the old harness (PR 1523) and nothing writes their notices; the founder asked for them to be deleted (2026-12-23, rebuilt in M8). The old notices go with their columns.
DELETE FROM "notifications"."notification" WHERE "kind" LIKE 'AUTOMATION_%';--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_treatment";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_automation";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_done";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_failed";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_paused";--> statement-breakpoint
DROP INDEX "notifications"."notification_automation_run_key";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP COLUMN "automation_id";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP COLUMN "automation_name";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP COLUMN "project_id";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP COLUMN "conversation_id";--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP COLUMN "failure_code";--> statement-breakpoint
ALTER TABLE "notifications"."notification" ALTER COLUMN "model_name" SET NOT NULL;--> statement-breakpoint
DROP INDEX "notifications"."notification_treatment_key";--> statement-breakpoint
CREATE UNIQUE INDEX "notification_treatment_key" ON "notifications"."notification" ("company_id","run_id","person_id","model_name");--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_kind", ADD CONSTRAINT "notification_kind" CHECK ("kind" in ('TREATMENT_HELD', 'TREATMENT_BACK'));--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD CONSTRAINT "notification_treatment" CHECK ("model_name" ~ '^(silver|gold)__(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$');