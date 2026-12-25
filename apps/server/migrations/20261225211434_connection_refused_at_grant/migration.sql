-- Custom SQL: Drizzle cannot generate a grant (data D5). The date of a connection's first refused
-- login, with the founder's word of 2026-12-25 ("1. Sim para data de ligacao"), in a pull request of
-- its own (data D11). A company's routes read it and write it, and nothing else changes.
GRANT SELECT (refused_at), UPDATE (refused_at) ON TABLE connectors.connection TO hub_company;
