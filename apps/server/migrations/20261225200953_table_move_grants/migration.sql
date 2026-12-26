-- A company notes the move it began, reads it back and deletes it once ended; the Central deletes a
-- company's rows (data D11). No UPDATE: a note is never changed.
GRANT SELECT, INSERT, DELETE ON TABLE treatment.table_move TO hub_company;
GRANT SELECT, DELETE ON TABLE treatment.table_move TO hub_operator;
