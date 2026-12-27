-- Custom SQL: Drizzle cannot generate a function or a grant (data D5). Founder 2026-12-26 (data D11):
-- the companies with an open treatment run, for the sweep at start, before any company is known. A
-- run outlives the disconnection of the company's only connection, so no list of connections finds
-- it. The one answer the Hub's login gets from the runs, and it holds no row of them.
GRANT USAGE ON SCHEMA treatment TO hub_treatment_companies;
--> statement-breakpoint
GRANT SELECT (company_id, ended_at) ON TABLE treatment.run TO hub_treatment_companies;
--> statement-breakpoint
CREATE FUNCTION treatment.companies_with_open_runs() RETURNS TABLE (company_id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
  AS $$ SELECT DISTINCT r.company_id FROM treatment.run r WHERE r.ended_at IS NULL $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION treatment.companies_with_open_runs() FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA treatment TO hub_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION treatment.companies_with_open_runs() TO hub_runtime;
--> statement-breakpoint
-- The function changes hands to the role that cannot log in, as apps.companies_with_apps did.
GRANT CREATE ON SCHEMA treatment TO hub_treatment_companies;
--> statement-breakpoint
GRANT hub_treatment_companies TO current_user WITH INHERIT FALSE, SET TRUE;
--> statement-breakpoint
ALTER FUNCTION treatment.companies_with_open_runs() OWNER TO hub_treatment_companies;
--> statement-breakpoint
REVOKE hub_treatment_companies FROM current_user;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA treatment FROM hub_treatment_companies;
