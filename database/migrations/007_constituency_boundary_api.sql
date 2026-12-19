BEGIN;

CREATE OR REPLACE FUNCTION core.import_constituency_boundary_feature(
  p_constituency_id text,
  p_boundary_version text,
  p_valid_from date,
  p_valid_to date,
  p_geom jsonb,
  p_source_id text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, core, postgis
AS $function$
DECLARE
  v_geom geometry(MultiPolygon, 4326);
  v_boundary_id bigint;
BEGIN
  IF p_constituency_id IS NULL OR p_boundary_version IS NULL OR p_valid_from IS NULL OR p_source_id IS NULL OR p_geom IS NULL THEN
    RAISE EXCEPTION 'Constituency boundary import requires constituency_id, boundary_version, valid_from, source_id and geom';
  END IF;

  v_geom := ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(p_geom::text), 4326));
  IF v_geom IS NULL OR NOT ST_IsValid(v_geom) THEN
    RAISE EXCEPTION 'Constituency boundary geometry is invalid';
  END IF;

  INSERT INTO core.constituency_boundary (
    constituency_id, boundary_version, valid_from, valid_to, geom, source_id
  ) VALUES (
    p_constituency_id, p_boundary_version, p_valid_from, p_valid_to, v_geom, p_source_id
  )
  ON CONFLICT (constituency_id, boundary_version)
  DO UPDATE SET
    valid_from = EXCLUDED.valid_from,
    valid_to = EXCLUDED.valid_to,
    geom = EXCLUDED.geom,
    source_id = EXCLUDED.source_id
  RETURNING boundary_id INTO v_boundary_id;

  RETURN v_boundary_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.ap2029_list_constituency_boundaries(
  p_limit integer DEFAULT 500,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  constituency_id text,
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
  SELECT DISTINCT ON (boundary.constituency_id)
    boundary.constituency_id,
    boundary.boundary_version,
    boundary.valid_from,
    boundary.valid_to,
    boundary.source_id,
    public.ST_AsGeoJSON(boundary.geom)::jsonb
  FROM core.constituency_boundary AS boundary
  WHERE boundary.valid_from <= CURRENT_DATE
    AND (boundary.valid_to IS NULL OR boundary.valid_to >= CURRENT_DATE)
  ORDER BY boundary.constituency_id, boundary.valid_from DESC, boundary.boundary_version DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 5000)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$function$;

CREATE OR REPLACE FUNCTION public.ap2029_import_constituency_boundaries(p_rows jsonb)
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
    RAISE EXCEPTION 'p_rows must contain 1 to 5000 constituency boundary features';
  END IF;

  FOR row_data IN SELECT value FROM jsonb_array_elements(p_rows)
  LOOP
    PERFORM core.import_constituency_boundary_feature(
      row_data->>'constituency_id',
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

GRANT EXECUTE ON FUNCTION core.import_constituency_boundary_feature(text, text, date, date, jsonb, text) TO service_role;
REVOKE ALL ON FUNCTION public.ap2029_list_constituency_boundaries(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ap2029_import_constituency_boundaries(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ap2029_list_constituency_boundaries(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.ap2029_import_constituency_boundaries(jsonb) TO service_role;

NOTIFY pgrst, 'reload config';

COMMIT;
