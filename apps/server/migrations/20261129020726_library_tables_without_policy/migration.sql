-- contract: the nine library tables lose their row policies on purpose; the library's own checks and the Hub's admission decide who reads them (card auth-do-zero U2, founder 2026-11-29, data D6).
DROP POLICY "runtime_all" ON "auth"."account";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."account";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."company";--> statement-breakpoint
DROP POLICY "app_people_select" ON "auth"."company";--> statement-breakpoint
DROP POLICY "person_select" ON "auth"."company";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."company";--> statement-breakpoint
DROP POLICY "operator_select" ON "auth"."company";--> statement-breakpoint
DROP POLICY "operator_insert" ON "auth"."company";--> statement-breakpoint
DROP POLICY "operator_update" ON "auth"."company";--> statement-breakpoint
DROP POLICY "operator_delete" ON "auth"."company";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "person_select" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "operator_select" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "operator_insert" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "operator_update" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "operator_delete" ON "auth"."invitation";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."member";--> statement-breakpoint
DROP POLICY "person_select" ON "auth"."member";--> statement-breakpoint
DROP POLICY "invitation_select" ON "auth"."member";--> statement-breakpoint
DROP POLICY "invitation_insert" ON "auth"."member";--> statement-breakpoint
DROP POLICY "operator_select" ON "auth"."member";--> statement-breakpoint
DROP POLICY "operator_delete" ON "auth"."member";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."organization_role";--> statement-breakpoint
DROP POLICY "operator_insert" ON "auth"."organization_role";--> statement-breakpoint
DROP POLICY "runtime_all" ON "auth"."rate_limit";--> statement-breakpoint
DROP POLICY "runtime_all" ON "auth"."session";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."session";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."session";--> statement-breakpoint
DROP POLICY "runtime_sign_in" ON "auth"."user";--> statement-breakpoint
DROP POLICY "company_all" ON "auth"."user";--> statement-breakpoint
DROP POLICY "person_all" ON "auth"."user";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."user";--> statement-breakpoint
DROP POLICY "administrators_select" ON "auth"."user";--> statement-breakpoint
DROP POLICY "operator_all" ON "auth"."user";--> statement-breakpoint
DROP POLICY "runtime_all" ON "auth"."verification";--> statement-breakpoint
DROP POLICY "invitation_all" ON "auth"."verification";--> statement-breakpoint
ALTER TABLE "auth"."account" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."company" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."invitation" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."member" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."organization_role" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."rate_limit" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."session" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."user" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."verification" DISABLE ROW LEVEL SECURITY;

-- Custom SQL: Drizzle cannot generate a grant (data D5). The library's handler runs on the login's pool and checks
-- membership in every endpoint; the nine tables lose their row policies, so the login reaches what the
-- library reads and writes there (card auth-do-zero, U2; founder 2026-11-29).
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auth."user", auth.session, auth.account, auth.verification, auth.rate_limit, auth.company, auth.member, auth.organization_role, auth.invitation TO hub_runtime;
