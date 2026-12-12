-- A company's routes record the name a move left and read it back; the Central deletes a company's
-- rows (data D11). Insert-only for the company: no UPDATE, no DELETE.
GRANT SELECT, INSERT ON TABLE treatment.moved_table TO hub_company;
GRANT SELECT, DELETE ON TABLE treatment.moved_table TO hub_operator;
