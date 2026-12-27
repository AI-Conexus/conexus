CREATE POLICY "companies_select" ON "treatment"."run" AS PERMISSIVE FOR SELECT TO "hub_treatment_companies" USING (ended_at is null);
