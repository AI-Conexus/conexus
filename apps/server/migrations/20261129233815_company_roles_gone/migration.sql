-- contract: the company's own roles leave (founder, 2026-11-30, "Aprovado ii então"): four fixed roles in the code, and no running code reads auth.organization_role after this release. Its connector lists go with it.
-- Custom SQL: Drizzle moves no rows (data D5). Whoever held or was offered a role of a company's own holds the member's, which is that role without its connectors.
UPDATE auth.member SET role = 'member' WHERE role NOT IN ('owner', 'admin', 'developer', 'member');--> statement-breakpoint
UPDATE auth.invitation SET role = 'member' WHERE role NOT IN ('owner', 'admin', 'developer', 'member');--> statement-breakpoint
DROP TABLE "auth"."organization_role";
