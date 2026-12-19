BEGIN;

CREATE TABLE IF NOT EXISTS research.party_config (
  party_id text PRIMARY KEY REFERENCES core.party(party_id),
  configuration_version text NOT NULL,
  display_name text NOT NULL,
  abbreviation text NOT NULL,
  sort_order integer NOT NULL,
  active boolean NOT NULL DEFAULT true
);

INSERT INTO research.party_config (
  party_id, configuration_version, display_name, abbreviation, sort_order, active
)
SELECT
  party.party_id,
  'P-1.0',
  party.name_en,
  party.abbreviation,
  CASE party.party_id
    WHEN 'AP-PARTY-TDP' THEN 1
    WHEN 'AP-PARTY-YSRCP' THEN 2
    WHEN 'AP-PARTY-JP' THEN 3
    WHEN 'AP-PARTY-BJP' THEN 4
    WHEN 'AP-PARTY-INC' THEN 5
    WHEN 'AP-PARTY-CPI-M' THEN 6
    WHEN 'AP-PARTY-CPI' THEN 7
  END,
  true
FROM core.party AS party
WHERE party.party_id IN (
  'AP-PARTY-TDP',
  'AP-PARTY-YSRCP',
  'AP-PARTY-JP',
  'AP-PARTY-BJP',
  'AP-PARTY-INC',
  'AP-PARTY-CPI-M',
  'AP-PARTY-CPI'
)
ON CONFLICT (party_id)
DO UPDATE SET
  configuration_version = EXCLUDED.configuration_version,
  display_name = EXCLUDED.display_name,
  abbreviation = EXCLUDED.abbreviation,
  sort_order = EXCLUDED.sort_order,
  active = EXCLUDED.active;

ALTER TABLE research.survey_response_restricted
  ADD COLUMN IF NOT EXISTS consent_language text,
  ADD COLUMN IF NOT EXISTS consent_version text,
  ADD COLUMN IF NOT EXISTS organisation_name text,
  ADD COLUMN IF NOT EXISTS sponsor_disclosure text,
  ADD COLUMN IF NOT EXISTS contact_line text,
  ADD COLUMN IF NOT EXISTS language_used text;

COMMIT;
