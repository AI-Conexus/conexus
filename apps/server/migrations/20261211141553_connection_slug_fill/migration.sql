-- Names each connection linked before slugs, oldest first, by the rule of `connectionSlugOf`
-- (packages/hub-api/src/address.ts): its name, then the connector and its name, then that with
-- `-2`, `-3`. The column's default had filled each row with a random value. It also names a
-- connection the previous image linked, if run again.
CREATE FUNCTION pg_temp.slug_part(name text, length integer) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT btrim(left(regexp_replace(
    lower(regexp_replace(normalize(name, NFD), '[̀-ͯ᪰-᫿᷀-᷿⃐-⃿︠-︯]', '', 'g') COLLATE "und-x-icu"),
    '[^a-z0-9]+', '-', 'g'), length), '-')
$$;--> statement-breakpoint
DO $$
DECLARE
  linked record;
  part text;
  prefixed text;
  candidate text;
  number integer;
BEGIN
  FOR linked IN
    SELECT id, company_id, connector_id, name FROM connectors.connection ORDER BY company_id, linked_at, id
  LOOP
    part := pg_temp.slug_part(linked.name, 40);
    prefixed := pg_temp.slug_part(linked.connector_id || ' ' || part, 40);
    candidate := part;
    number := 1;
    WHILE candidate = '' OR EXISTS (
      SELECT FROM connectors.connection other
      WHERE other.company_id = linked.company_id AND other.slug = candidate AND other.id <> linked.id
    ) LOOP
      IF candidate <> prefixed AND number = 1 THEN
        candidate := prefixed;
      ELSE
        number := number + 1;
        candidate := pg_temp.slug_part(prefixed, 40 - length('-' || number)) || '-' || number;
      END IF;
    END LOOP;
    UPDATE connectors.connection SET slug = candidate WHERE id = linked.id;
  END LOOP;
END
$$;
