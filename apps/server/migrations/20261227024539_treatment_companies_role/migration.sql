-- Custom SQL: Drizzle cannot generate a role (data D5). Founder 2026-12-26 (data D11): the role
-- that owns treatment.companies_with_open_runs, for the sweep of the runs at start. It cannot log
-- in, owns nothing else and reads two columns of the open runs.
DO $$
BEGIN
  BEGIN
    CREATE ROLE hub_treatment_companies NOLOGIN NOSUPERUSER NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  EXCEPTION WHEN duplicate_object OR unique_violation THEN
    NULL;
  END;
  ALTER ROLE hub_treatment_companies NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
END
$$;
