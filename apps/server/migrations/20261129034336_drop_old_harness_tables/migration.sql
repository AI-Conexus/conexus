-- contract: the old harness's tools and agents leave with the rebuilt Builder (founder, 2026-11-29, D1); their code left at D0 (PR 1523), so nothing reads these nine tables, and the policy, the function and the role that served them go with them.
-- Custom SQL: Drizzle generates no function and no role (data D5); the function reads builder.agent and the role owned it, so both go before the tables lose their rows. The schema builder stays: the Builder's network tables live in it.
DROP FUNCTION builder.companies_with_agents();--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."agent";--> statement-breakpoint
DROP POLICY "agent_companies_select" ON "builder"."agent";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."agent_conversation";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."agent_tool";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."agent_version";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."agent_version_tool";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."assistant_conversation";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."conversation";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."tool";--> statement-breakpoint
DROP POLICY "company_all" ON "builder"."tool_version";--> statement-breakpoint
ALTER TABLE "builder"."agent" DROP CONSTRAINT "agent_active_version_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_conversation" DROP CONSTRAINT "agent_conversation_agent_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_tool" DROP CONSTRAINT "agent_tool_agent_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_tool" DROP CONSTRAINT "agent_tool_tool_version_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_tool" DROP CONSTRAINT "agent_tool_company_tool_version_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_version" DROP CONSTRAINT "agent_version_agent_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_version_tool" DROP CONSTRAINT "agent_version_tool_agent_version_fkey";--> statement-breakpoint
ALTER TABLE "builder"."agent_version_tool" DROP CONSTRAINT "agent_version_tool_tool_version_fkey";--> statement-breakpoint
ALTER TABLE "builder"."tool_version" DROP CONSTRAINT "tool_version_tool_fkey";--> statement-breakpoint
DROP TABLE "builder"."agent";--> statement-breakpoint
DROP TABLE "builder"."agent_conversation";--> statement-breakpoint
DROP TABLE "builder"."agent_tool";--> statement-breakpoint
DROP TABLE "builder"."agent_version";--> statement-breakpoint
DROP TABLE "builder"."agent_version_tool";--> statement-breakpoint
DROP TABLE "builder"."assistant_conversation";--> statement-breakpoint
DROP TABLE "builder"."conversation";--> statement-breakpoint
DROP TABLE "builder"."tool";--> statement-breakpoint
DROP TABLE "builder"."tool_version";--> statement-breakpoint
REVOKE ALL ON SCHEMA builder FROM hub_agent_companies;--> statement-breakpoint
DO $$ BEGIN
  DROP ROLE hub_agent_companies;
EXCEPTION WHEN dependent_objects_still_exist THEN NULL;
END $$;
