-- contract: the request to publish leaves with its notices (founder, 2026-12-01 ~12h45, "o pedido de publicação sai"); older images read both tables, so no image from before this release runs on the migrated database (data D6, docs/architecture.md "Roll back").
DROP POLICY "company_select" ON "notifications"."request_notice";--> statement-breakpoint
DROP POLICY "company_update" ON "notifications"."request_notice";--> statement-breakpoint
DROP POLICY "company_insert" ON "notifications"."request_notice";--> statement-breakpoint
DROP POLICY "company_all" ON "requests"."request";--> statement-breakpoint
ALTER TABLE "notifications"."request_notice" DROP CONSTRAINT "request_notice_request_id_fkey";--> statement-breakpoint
DROP TABLE "notifications"."request_notice";--> statement-breakpoint
DROP TABLE "requests"."request";--> statement-breakpoint
DROP SCHEMA "requests";
