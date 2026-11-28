-- Custom SQL: Drizzle cannot generate a grant (data D5). The harness conversations in the Hub (U4),
-- with the founder's word of 2026-11-29 on its four open points (data D11): a company's login reads,
-- writes and deletes the owners of its conversations, and nothing changes in a row. A row also
-- leaves by its foreign keys' cascade, after its thread's release.
GRANT SELECT, INSERT, DELETE ON TABLE projects.conversation TO hub_company;
