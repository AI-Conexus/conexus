-- The company reads its connections' slugs (data D11). Founder, 2026-12-11: "2. Sim", to this one
-- read. Nothing writes it after the insert, so there is no UPDATE.
GRANT SELECT (slug) ON TABLE connectors.connection TO hub_company;
