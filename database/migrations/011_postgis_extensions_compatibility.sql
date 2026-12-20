BEGIN;

ALTER FUNCTION core.import_boundary_feature(text, text, date, date, jsonb, text)
  SET search_path = pg_catalog, public, core, extensions;

ALTER FUNCTION core.import_constituency_boundary_feature(text, text, date, date, jsonb, text)
  SET search_path = pg_catalog, public, core, extensions;

ALTER FUNCTION public.ap2029_import_admin_boundaries(jsonb)
  SET search_path = pg_catalog, public, core, extensions;

ALTER FUNCTION public.ap2029_import_constituency_boundaries(jsonb)
  SET search_path = pg_catalog, public, core, extensions;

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
SET search_path = pg_catalog, public, core, extensions
AS $function$
  SELECT DISTINCT ON (boundary.admin_unit_id)
    boundary.admin_unit_id,
    boundary.boundary_version,
    boundary.valid_from,
    boundary.valid_to,
    boundary.source_id,
    ST_AsGeoJSON(boundary.geom)::jsonb
  FROM core.admin_boundary AS boundary
  WHERE boundary.valid_from <= CURRENT_DATE
    AND (boundary.valid_to IS NULL OR boundary.valid_to >= CURRENT_DATE)
  ORDER BY boundary.admin_unit_id, boundary.valid_from DESC, boundary.boundary_version DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 5000)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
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
SET search_path = pg_catalog, public, core, extensions
AS $function$
  SELECT DISTINCT ON (boundary.constituency_id)
    boundary.constituency_id,
    boundary.boundary_version,
    boundary.valid_from,
    boundary.valid_to,
    boundary.source_id,
    ST_AsGeoJSON(boundary.geom)::jsonb
  FROM core.constituency_boundary AS boundary
  WHERE boundary.valid_from <= CURRENT_DATE
    AND (boundary.valid_to IS NULL OR boundary.valid_to >= CURRENT_DATE)
  ORDER BY boundary.constituency_id, boundary.valid_from DESC, boundary.boundary_version DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 5000)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$function$;

COMMIT;
