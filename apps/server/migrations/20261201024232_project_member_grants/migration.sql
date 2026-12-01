-- Custom SQL: Drizzle cannot generate a grant (data D5). Acesso, parte 2, U1, with the founder's
-- word of 2026-12-01 ~12h45 on the card ("2. Cartao sia suas recomendacoes"), in a pull request of
-- its own (data D11). A company's routes read, write and delete who is in a Projeto. A row lock
-- needs UPDATE on one column, so the login gets it on one column no command writes (data D12).
GRANT SELECT, INSERT, DELETE ON TABLE projects.project_member TO hub_company;
--> statement-breakpoint
GRANT UPDATE (granted_at) ON TABLE projects.project_member TO hub_company;
