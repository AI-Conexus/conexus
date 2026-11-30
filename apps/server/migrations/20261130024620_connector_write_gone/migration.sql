-- contract: the record written before a send, with its key against repetition, leaves with the lock on the next write (founder, 2026-11-30: "vAMOS REMOVER e refatorar igual fizemos com o repo apra ficar nativo e correto"); no agent tool has written since D0 (PR 1523), so nothing reads this table.
DROP POLICY "company_all" ON "connectors"."connector_write";--> statement-breakpoint
DROP TABLE "connectors"."connector_write";
