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
  IF v_geom IS NULL THEN
    RAISE EXCEPTION 'Constituency boundary geometry is invalid';
  END IF;

  IF NOT ST_IsValid(v_geom) THEN
    v_geom := ST_Multi(ST_CollectionExtract(ST_MakeValid(v_geom), 3));
  END IF;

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

GRANT EXECUTE ON FUNCTION core.import_constituency_boundary_feature(text, text, date, date, jsonb, text) TO service_role;

COMMIT;
