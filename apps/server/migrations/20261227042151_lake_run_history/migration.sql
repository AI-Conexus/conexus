-- contract: the rounds move from the copy to the connection, and a round's rows stop depending on the table's mark; both drops only remove a cascade that erased history, and the released image writes and reads every row it did (data D6).
ALTER TABLE "copies"."lake_run" DROP CONSTRAINT "lake_run_copy_fkey";--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" DROP CONSTRAINT "lake_table_run_table_fkey";--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD COLUMN "marked_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "table_name" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "source_table" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_table_run" ADD COLUMN "table_label" text;--> statement-breakpoint
ALTER TABLE "copies"."lake_run" ADD CONSTRAINT "lake_run_connection_fkey" FOREIGN KEY ("company_id","connection_id") REFERENCES "connectors"."connection"("company_id","id") ON DELETE CASCADE;--> statement-breakpoint
UPDATE "copies"."lake_table" t SET "marked_at" = coalesce(t."created_at", c."created_at") FROM "copies"."lake_copy" c
  WHERE c."company_id" = t."company_id" AND c."connection_id" = t."connection_id";--> statement-breakpoint
UPDATE "copies"."lake_table_run" r SET "table_name" = t."name", "source_table" = t."source_table", "table_label" = t."label"
  FROM "copies"."lake_table" t WHERE t."company_id" = r."company_id" AND t."id" = r."table_id";--> statement-breakpoint
-- The dropped key also refused a row for a table that is not the company's. A key cannot say that
-- of the insert alone, and the row must outlive its table.
CREATE FUNCTION "copies"."lake_table_run_of_company"() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog
  AS $$
BEGIN
  PERFORM 1 FROM copies.lake_table t WHERE t.company_id = NEW.company_id AND t.id = NEW.table_id;
  IF NOT FOUND THEN
    RAISE foreign_key_violation USING MESSAGE = 'lake_table_run: no such table in the company', CONSTRAINT = 'lake_table_run_table_of_company';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "lake_table_run_of_company" AFTER INSERT OR UPDATE OF "table_id", "company_id" ON "copies"."lake_table_run"
  FOR EACH ROW EXECUTE FUNCTION "copies"."lake_table_run_of_company"();--> statement-breakpoint
-- A round still opens only on a connection with a copy, and the copy's delete waits for the insert,
-- as the dropped key had it. Only the cascade that erased the rounds is gone.
CREATE FUNCTION "copies"."lake_run_needs_copy"() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog
  AS $$
BEGIN
  PERFORM 1 FROM copies.lake_copy c WHERE c.company_id = NEW.company_id AND c.connection_id = NEW.connection_id FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE foreign_key_violation USING MESSAGE = 'lake_run: the connection has no copy', CONSTRAINT = 'lake_run_copy_fkey';
  END IF;
  RETURN NULL;
END
$$;--> statement-breakpoint
CREATE TRIGGER "lake_run_needs_copy" AFTER INSERT ON "copies"."lake_run"
  FOR EACH ROW EXECUTE FUNCTION "copies"."lake_run_needs_copy"();
