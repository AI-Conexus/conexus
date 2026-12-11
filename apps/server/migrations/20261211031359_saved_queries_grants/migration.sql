-- Custom SQL: Drizzle cannot generate a grant (data D5, D11). The saved queries of #1703, decision A,
-- approved by the founder on 2026-12-09 ("Sim"): a company's routes list a person's own saved
-- queries, keep one and delete one. No route changes one; it leaves with its person or its company
-- by the foreign keys' cascade. The row policy keeps each person's rows theirs.
GRANT USAGE ON SCHEMA saved_queries TO hub_company;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE saved_queries.saved_query TO hub_company;
