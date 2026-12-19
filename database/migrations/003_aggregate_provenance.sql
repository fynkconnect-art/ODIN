BEGIN;

ALTER TABLE research.survey_aggregate
  ADD COLUMN IF NOT EXISTS source_id text REFERENCES core.source_register(source_id);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM research.survey_aggregate
    WHERE source_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Register and backfill a source for every existing survey aggregate before applying this migration';
  END IF;
END;
$$;

ALTER TABLE research.survey_aggregate
  ALTER COLUMN source_id SET NOT NULL;

COMMIT;
