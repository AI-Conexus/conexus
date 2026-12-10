-- contract: the lake's areas are renamed with every stored value that names them (#1983); the
-- previous image cannot read the new values, and the test lake is recreated after this deploy.
ALTER TABLE "access"."data_grant" DROP CONSTRAINT "data_grant_layer";
--> statement-breakpoint
ALTER TABLE "access"."data_grant" DROP CONSTRAINT "data_grant_on";
--> statement-breakpoint
ALTER TABLE "copies"."lake_table" DROP CONSTRAINT "lake_table_name";
--> statement-breakpoint
ALTER TABLE "notifications"."notification" DROP CONSTRAINT "notification_treatment";
--> statement-breakpoint
ALTER TABLE "treatment"."model" DROP CONSTRAINT "treatment_model_name";--> statement-breakpoint
-- Each copied table moves into its connector's folder: `sankhya_notas` becomes `sankhya__notas`.
CREATE TEMPORARY TABLE medallion_table ON COMMIT DROP AS
SELECT t.id, t.company_id, t.name AS old_name,
       f.folder || '__' || substr(t.name, length(f.folder) + 2) AS new_name
FROM copies.lake_table t
JOIN connectors.connection c ON c.company_id = t.company_id AND c.id = t.connection_id
CROSS JOIN LATERAL (SELECT replace(c.connector_id, '-', '_') AS folder) f
WHERE starts_with(t.name, f.folder || '_') AND NOT starts_with(t.name, f.folder || '__');--> statement-breakpoint
CREATE FUNCTION pg_temp.medallion_layer(layer text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE layer WHEN 'current' THEN 'bronze' WHEN 'tratado' THEN 'silver' WHEN 'negocio' THEN 'gold' ELSE layer END
$$;--> statement-breakpoint
-- A gold table is a business model, which keeps its name.
CREATE FUNCTION pg_temp.medallion_name(company text, layer text, name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN layer IN ('negocio', 'gold') THEN name ELSE coalesce(
    (SELECT m.new_name FROM medallion_table m WHERE m.company_id = company AND m.old_name = name), name) END
$$;--> statement-breakpoint
CREATE FUNCTION pg_temp.medallion_ref(company text, ref jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT ref || jsonb_build_object(
    'layer', pg_temp.medallion_layer(ref ->> 'layer'),
    'table', pg_temp.medallion_name(company, ref ->> 'layer', ref ->> 'table'))
$$;--> statement-breakpoint
CREATE FUNCTION pg_temp.medallion_model(company text, model text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT pg_temp.medallion_layer(m[1]) || '__' || pg_temp.medallion_name(company, m[1], m[2])
  FROM (SELECT regexp_match(model, '^(tratado|negocio)__(.+)$') AS m) named
$$;--> statement-breakpoint
-- Rewrites one table the SQL reads, only where the SQL writes it: `<layer>.<table>`, quoted or not
-- and in any case, then the columns qualified by the table's bare name, unless the SQL gives that
-- name to an alias or a CTE. Accepted limit: a string literal holding exactly `<layer>.<table>` is
-- rewritten too; it changes no table the SQL reads.
CREATE FUNCTION pg_temp.medallion_read(statement text, company text, layer text, name text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  renamed text := pg_temp.medallion_name(company, layer, name);
BEGIN
  statement := regexp_replace(statement,
    '(?<![\w."])"?' || layer || '"?\s*\.\s*("?)' || name || '("?)(?![\w"])',
    pg_temp.medallion_layer(layer) || '.\1' || renamed || '\2', 'gi');
  IF renamed <> name
     AND statement !~* ('\mas\s+"?' || name || '(?![\w"])')
     AND statement !~* ('(?<![\w."])"?' || name || '"?\s+as\s*\(') THEN
    statement := regexp_replace(statement,
      '(?<![\w."])("?)' || name || '("?)(?=\s*\.)', '\1' || renamed || '\2', 'gi');
  END IF;
  RETURN statement;
END
$$;--> statement-breakpoint
-- A control reads only the copied tables and stores no list of them, so they are read off its SQL.
CREATE FUNCTION pg_temp.medallion_control(control text, company text) RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
  name text;
BEGIN
  FOR name IN
    SELECT DISTINCT lower(m[1])
    FROM regexp_matches(control, '(?<![\w."])"?current"?\s*\.\s*"?(\w+)', 'gi') AS m
  LOOP
    control := pg_temp.medallion_read(control, company, 'current', name);
  END LOOP;
  RETURN control;
END
$$;--> statement-breakpoint
CREATE FUNCTION pg_temp.medallion_test(company text, test jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT CASE test ->> 'kind'
    WHEN 'RELATIONSHIP' THEN jsonb_set(test, '{to}', pg_temp.medallion_ref(company, test -> 'to'))
    WHEN 'MATCH' THEN jsonb_set(test, '{control}', to_jsonb(pg_temp.medallion_control(test ->> 'control', company)))
    ELSE test
  END
$$;--> statement-breakpoint
DO $$
DECLARE
  stored record;
  input jsonb;
  statement text;
BEGIN
  FOR stored IN SELECT id, company_id, sql, inputs FROM treatment.version LOOP
    statement := stored.sql;
    FOR input IN SELECT value FROM jsonb_array_elements(stored.inputs) LOOP
      statement := pg_temp.medallion_read(statement, stored.company_id, input ->> 'layer', input ->> 'table');
    END LOOP;
    UPDATE treatment.version SET sql = statement WHERE id = stored.id;
  END LOOP;
END
$$;--> statement-breakpoint
-- `hash` stays: it is the token an approval compares with what the screen read.
UPDATE treatment.version v SET
  inputs = coalesce((SELECT jsonb_agg(pg_temp.medallion_ref(v.company_id, e.value) ORDER BY e.ordinality)
    FROM jsonb_array_elements(v.inputs) WITH ORDINALITY e), '[]'),
  tests = coalesce((SELECT jsonb_agg(pg_temp.medallion_test(v.company_id, e.value) ORDER BY e.ordinality)
    FROM jsonb_array_elements(v.tests) WITH ORDINALITY e), '[]');--> statement-breakpoint
UPDATE treatment.run r SET
  "select" = coalesce((SELECT jsonb_agg(coalesce(pg_temp.medallion_model(r.company_id, e.value), e.value) ORDER BY e.ordinality)
    FROM jsonb_array_elements_text(r."select") WITH ORDINALITY e), '[]'),
  pending = coalesce((SELECT jsonb_agg(pg_temp.medallion_ref(r.company_id, e.value) ORDER BY e.ordinality)
    FROM jsonb_array_elements(r.pending) WITH ORDINALITY e), '[]');--> statement-breakpoint
UPDATE treatment.model_run SET name = pg_temp.medallion_model(company_id, name)
WHERE name ~ '^(tratado|negocio)__';--> statement-breakpoint
UPDATE notifications.notification SET model_name = pg_temp.medallion_model(company_id, model_name)
WHERE model_name ~ '^(tratado|negocio)__';--> statement-breakpoint
UPDATE access.data_grant SET layer = pg_temp.medallion_layer(layer)
WHERE layer IN ('current', 'tratado', 'negocio');--> statement-breakpoint
UPDATE copies.lake_table t SET name = m.new_name FROM medallion_table m
WHERE t.company_id = m.company_id AND t.id = m.id;--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_layer" CHECK ("layer" in ('bronze', 'silver', 'gold'));--> statement-breakpoint
ALTER TABLE "access"."data_grant" ADD CONSTRAINT "data_grant_on" CHECK (("connection_id" is not null) = ("on_kind" in ('CONNECTION', 'TOOL'))
        and ("operation_id" is not null) = ("on_kind" = 'TOOL')
        and ("level" is not null) = ("on_kind" = 'CONNECTION')
        and ("layer" is not null) = ("on_kind" in ('LAYER', 'LAKE_TABLE'))
        and ("lake_table_id" is not null) = ("on_kind" = 'LAKE_TABLE')
        and ("treatment_model_id" is not null) = ("on_kind" = 'TREATMENT_MODEL')
        and ("on_kind" <> 'LAKE_TABLE' or "layer" in ('bronze', 'silver')));--> statement-breakpoint
ALTER TABLE "copies"."lake_table" ADD CONSTRAINT "lake_table_name" CHECK ("name" ~ '^(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$');--> statement-breakpoint
ALTER TABLE "notifications"."notification" ADD CONSTRAINT "notification_treatment" CHECK ((kind like 'TREATMENT_%') = ("model_name" is not null and "model_name" ~ '^(silver|gold)__(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$')
        and (kind like 'AUTOMATION_%' or ("project_id" is null and "conversation_id" is null and "failure_code" is null)));--> statement-breakpoint
ALTER TABLE "treatment"."model" ADD CONSTRAINT "treatment_model_name" CHECK ("name" ~ '^(?=.{1,60}$)[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:__[a-z][a-z0-9]*(?:_[a-z0-9]+)*){0,2}$');
