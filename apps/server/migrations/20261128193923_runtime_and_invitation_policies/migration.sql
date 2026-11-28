ALTER TABLE "apps"."app_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apps"."check_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apps"."handoff" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."rate_limit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth"."verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hub"."starts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "runtime_all" ON "apps"."app_session" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "runtime_all" ON "apps"."check_session" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "runtime_all" ON "apps"."handoff" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "runtime_all" ON "auth"."account" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "invitation_all" ON "auth"."account" AS PERMISSIVE FOR ALL TO "hub_invitation" USING (account.user_id = nullif(current_setting('conexus.person_id', true), '')
    or exists (select 1 from auth.invitation i join auth."user" u on u.email = lower(i.email)
      where i.id = nullif(current_setting('conexus.invitation_id', true), '') and u.id = account.user_id)) WITH CHECK (account.user_id = nullif(current_setting('conexus.person_id', true), '')
    or exists (select 1 from auth.invitation i join auth."user" u on u.email = lower(i.email)
      where i.id = nullif(current_setting('conexus.invitation_id', true), '') and u.id = account.user_id));--> statement-breakpoint
CREATE POLICY "runtime_all" ON "auth"."rate_limit" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "runtime_all" ON "auth"."verification" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "invitation_all" ON "auth"."verification" AS PERMISSIVE FOR ALL TO "hub_invitation" USING (verification.value = nullif(current_setting('conexus.person_id', true), '')
    or exists (select 1 from auth.invitation i join auth."user" u on u.email = lower(i.email)
      where i.id = nullif(current_setting('conexus.invitation_id', true), '') and u.id = verification.value)) WITH CHECK (verification.value = nullif(current_setting('conexus.person_id', true), '')
    or exists (select 1 from auth.invitation i join auth."user" u on u.email = lower(i.email)
      where i.id = nullif(current_setting('conexus.invitation_id', true), '') and u.id = verification.value));--> statement-breakpoint
CREATE POLICY "runtime_all" ON "hub"."starts" AS PERMISSIVE FOR ALL TO "hub_runtime" USING (true) WITH CHECK (true);