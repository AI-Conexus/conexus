-- Custom SQL: Drizzle cannot generate a grant (data D5, D11). A company's routes list the lake's
-- folders and make one. No route renames or removes a folder; a company's deletion takes them by
-- the foreign key's cascade.
GRANT SELECT, INSERT ON TABLE copies.lake_folder TO hub_company;
--> statement-breakpoint
-- Moving a `gold` table into a folder renames its model: the name is the folder and the table. Only
-- that column, beside the description the Hub already updates.
GRANT UPDATE (name) ON TABLE treatment.model TO hub_company;
