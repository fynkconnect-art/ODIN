BEGIN;

ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public, core, research, audit';

GRANT USAGE ON SCHEMA core, research, audit TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA core, research, audit TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA core, research, audit TO service_role;
GRANT EXECUTE ON FUNCTION core.import_boundary_feature(text, text, date, date, jsonb, text) TO service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA core
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA research
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA audit
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA core
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA research
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA audit
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;

CREATE OR REPLACE FUNCTION public.ap2029_list_admin_boundaries(
  p_limit integer DEFAULT 500,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  admin_unit_id text,
  boundary_version text,
  valid_from date,
  valid_to date,
  source_id text,
  geom jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, core
AS $function$
  SELECT DISTINCT ON (boundary.admin_unit_id)
    boundary.admin_unit_id,
    boundary.boundary_version,
    boundary.valid_from,
    boundary.valid_to,
    boundary.source_id,
    public.ST_AsGeoJSON(boundary.geom)::jsonb
  FROM core.admin_boundary AS boundary
  WHERE boundary.valid_from <= CURRENT_DATE
    AND (boundary.valid_to IS NULL OR boundary.valid_to >= CURRENT_DATE)
  ORDER BY boundary.admin_unit_id, boundary.valid_from DESC, boundary.boundary_version DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 5000)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$function$;

CREATE OR REPLACE FUNCTION public.ap2029_import_admin_boundaries(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, core
AS $function$
DECLARE
  row_data jsonb;
  imported_count integer := 0;
BEGIN
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) < 1 OR jsonb_array_length(p_rows) > 5000 THEN
    RAISE EXCEPTION 'p_rows must contain 1 to 5000 boundary features';
  END IF;

  FOR row_data IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    PERFORM core.import_boundary_feature(
      row_data->>'admin_unit_id',
      row_data->>'boundary_version',
      (row_data->>'valid_from')::date,
      NULLIF(row_data->>'valid_to', '')::date,
      row_data->'geom',
      row_data->>'source_id'
    );
    imported_count := imported_count + 1;
  END LOOP;

  RETURN imported_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.ap2029_list_admin_boundaries(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ap2029_import_admin_boundaries(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ap2029_list_admin_boundaries(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ap2029_import_admin_boundaries(jsonb) TO service_role;

NOTIFY pgrst, 'reload config';

COMMIT;
