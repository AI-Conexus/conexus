-- Custom SQL: Drizzle cannot generate a grant (data D5, D11). A company's routes list the lake's
-- folders and make one. No route renames or removes a folder; a company's deletion takes them by
-- the foreign key's cascade.
GRANT SELECT, INSERT ON TABLE copies.lake_folder TO hub_company;
