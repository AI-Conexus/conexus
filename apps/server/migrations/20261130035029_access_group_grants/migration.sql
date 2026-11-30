-- Custom SQL: Drizzle cannot generate a grant (data D5). Etapa C, P2, with the founder's word of
-- 2026-11-30 ("1. Sim": the new tables' grants like the others'), in a pull request of its own
-- (data D11). The library's own routes, on the Hub's login, create, rename and delete a group and
-- put and take its people. A company's routes read the groups, and removing a person through them
-- takes that person out of every group, through the library's adapter. The accesses are given,
-- read and replaced by a company's routes. The administration record only grows: a company's routes
-- add and list its lines, and the Central only adds.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auth.team TO hub_runtime;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE auth.team_member TO hub_runtime;
--> statement-breakpoint
GRANT SELECT ON TABLE auth.team TO hub_company;
--> statement-breakpoint
GRANT UPDATE (member_count) ON TABLE auth.team TO hub_company;
--> statement-breakpoint
GRANT SELECT, DELETE ON TABLE auth.team_member TO hub_company;
--> statement-breakpoint
GRANT USAGE ON SCHEMA access TO hub_company;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE access.data_grant TO hub_company;
--> statement-breakpoint
GRANT USAGE ON SCHEMA audit TO hub_company;
--> statement-breakpoint
GRANT USAGE ON SCHEMA audit TO hub_operator;
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE audit.admin_entry TO hub_company;
--> statement-breakpoint
GRANT INSERT ON TABLE audit.admin_entry TO hub_operator;
