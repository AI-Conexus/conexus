-- The database connections of card #2277 (data D11): a company's routes write and read the reach and
-- the discovered tables of its own connections; the Central removes a deleted client's bridge rows.
-- A reach is never updated (the destination is fixed): no UPDATE.
GRANT SELECT, INSERT, DELETE ON TABLE connectors.database_reach TO hub_company;
GRANT USAGE ON SCHEMA connectors TO hub_operator;
GRANT SELECT, DELETE ON TABLE connectors.database_reach TO hub_operator;
GRANT SELECT, INSERT, DELETE ON TABLE connectors.discovered_table TO hub_company;
