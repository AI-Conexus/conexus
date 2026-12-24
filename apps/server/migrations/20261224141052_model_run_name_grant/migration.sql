-- Custom SQL: Drizzle cannot generate a grant (data D5). The M2 finishing block of Dados, item A5,
-- with the founder's word of 2026-12-24 ("2. Sim"), in a pull request of its own (data D11). A move
-- renames the moved table's treatment runs, which are kept by name, so its history goes with it. A
-- company's routes rename them; no route changes anything else in a run's record.
GRANT UPDATE (name) ON TABLE treatment.model_run TO hub_company;
