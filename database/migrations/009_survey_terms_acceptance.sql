BEGIN;

ALTER TABLE research.survey_wave
  ADD COLUMN IF NOT EXISTS terms_version text,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_accepted_by text REFERENCES audit.app_user(user_id);

ALTER TABLE research.survey_wave
  ADD CONSTRAINT survey_wave_fieldwork_gate_check
  CHECK (
    status <> 'fieldwork'
    OR (
      legal_review_reference IS NOT NULL
      AND terms_version IS NOT NULL
      AND terms_accepted_at IS NOT NULL
      AND terms_accepted_by IS NOT NULL
    )
  );

COMMIT;
