-- AP Assembly 2029 – Migration 002 (apply after the foundation schema)
-- Fixes, missing tables from the blueprint, and real row-level security.
-- Privacy rule kept: no voter names, phone numbers, voter IDs or person-level profiles.
BEGIN;

-- 1. FIX: NULL booth_id/candidate_id let duplicate rows through the old UNIQUE constraint.
ALTER TABLE core.election_result DROP CONSTRAINT IF EXISTS election_result_election_year_election_type_booth_id_candid_key;
ALTER TABLE core.election_result
  ADD COLUMN IF NOT EXISTS result_level text NOT NULL DEFAULT 'booth'
  CHECK (result_level IN ('booth','constituency'));
CREATE UNIQUE INDEX IF NOT EXISTS election_result_uniq
  ON core.election_result (election_year, election_type, constituency_id,
                           COALESCE(booth_id,''), COALESCE(candidate_id,''), COALESCE(party_id,''));

-- 2. Workbook has Village_Booth_Link; SQL did not.
CREATE TABLE IF NOT EXISTS core.village_booth_link (
  village_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  booth_id   text NOT NULL REFERENCES core.polling_station(booth_id),
  coverage_type text NOT NULL DEFAULT 'partial',
  valid_from date NOT NULL, valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  PRIMARY KEY (village_id, booth_id, valid_from)
);

-- 3. Alliances (party level, per election, optionally per constituency).
CREATE TABLE IF NOT EXISTS core.alliance (
  alliance_id text PRIMARY KEY,
  election_year integer NOT NULL,
  election_type text NOT NULL,
  name_en text NOT NULL,
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);
CREATE TABLE IF NOT EXISTS core.alliance_member (
  alliance_id text NOT NULL REFERENCES core.alliance(alliance_id),
  party_id text NOT NULL REFERENCES core.party(party_id),
  constituency_id text REFERENCES core.constituency(constituency_id), -- NULL = statewide
  contested boolean NOT NULL DEFAULT true,                              -- false = supported ally, no candidate
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS alliance_member_uniq
  ON core.alliance_member (alliance_id, party_id, COALESCE(constituency_id,''));

-- 4. Local body results (MPTC/ZPTC/municipal) – grassroots strength indicator.
CREATE TABLE IF NOT EXISTS core.local_body_result (
  lb_result_id bigserial PRIMARY KEY,
  election_year integer NOT NULL,
  body_type text NOT NULL CHECK (body_type IN ('MPTC','ZPTC','municipality','corporation','sarpanch','other')),
  admin_unit_id text REFERENCES core.admin_unit(admin_unit_id),
  party_id text REFERENCES core.party(party_id),
  seats_won integer CHECK (seats_won >= 0),
  votes integer CHECK (votes >= 0),
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);

-- 5. Aggregated research layers (all area-level, all sourced).
CREATE TABLE IF NOT EXISTS research.local_issue_aggregate (
  issue_id bigserial PRIMARY KEY,
  geography_level text NOT NULL CHECK (geography_level IN ('district','constituency','mandal','village')),
  geography_id text NOT NULL,
  issue_category text NOT NULL,
  wave_id text REFERENCES research.survey_wave(wave_id),
  share_pct numeric(5,2) CHECK (share_pct BETWEEN 0 AND 100),
  unweighted_count integer CHECK (unweighted_count >= 0),
  source_id text REFERENCES core.source_register(source_id),
  period_start date, period_end date
);
CREATE TABLE IF NOT EXISTS research.scheme_coverage (
  coverage_id bigserial PRIMARY KEY,
  village_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  scheme_name text NOT NULL,
  beneficiary_count integer CHECK (beneficiary_count >= 0),
  as_of_date date NOT NULL,
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);
CREATE TABLE IF NOT EXISTS research.community_estimate (   -- aggregate only, never per person
  estimate_id bigserial PRIMARY KEY,
  geography_level text NOT NULL CHECK (geography_level IN ('constituency','mandal','village')),
  geography_id text NOT NULL,
  community_group text NOT NULL,
  share_pct numeric(5,2) CHECK (share_pct BETWEEN 0 AND 100),
  method text NOT NULL,
  as_of_date date NOT NULL,
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);
-- Analyst assessment at PARTY x CONSTITUENCY level (strengths, weaknesses, allies).
-- No private individuals; every note needs a source and an author.
CREATE TABLE IF NOT EXISTS research.area_assessment (
  assessment_id bigserial PRIMARY KEY,
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  party_id text NOT NULL REFERENCES core.party(party_id),
  strengths text, weaknesses text, allied_party_ids text[],
  evidence_source_id text NOT NULL REFERENCES core.source_register(source_id),
  author_id text NOT NULL,
  assessed_on date NOT NULL DEFAULT current_date
);

-- 6. Survey: weighting targets, fieldwork and fraud-control without storing contact data.
CREATE TABLE IF NOT EXISTS research.weight_target (
  wave_id text NOT NULL REFERENCES research.survey_wave(wave_id),
  geography_id text NOT NULL,
  age_band text NOT NULL, gender_band text NOT NULL,
  population_share numeric(7,6) NOT NULL CHECK (population_share BETWEEN 0 AND 1),
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  PRIMARY KEY (wave_id, geography_id, age_band, gender_band)
);
CREATE TABLE IF NOT EXISTS research.enumerator (
  enumerator_id text PRIMARY KEY,
  district_id text REFERENCES core.admin_unit(admin_unit_id),
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE research.survey_response_restricted
  ADD COLUMN IF NOT EXISTS enumerator_id text REFERENCES research.enumerator(enumerator_id),
  ADD COLUMN IF NOT EXISTS dedup_token text,           -- wave-salted hash; cannot be reversed to a phone number
  ADD COLUMN IF NOT EXISTS location_verified boolean,  -- GPS check result only, coordinates not stored
  ADD COLUMN IF NOT EXISTS duration_seconds integer;
CREATE UNIQUE INDEX IF NOT EXISTS survey_dedup_uniq
  ON research.survey_response_restricted (wave_id, question_code, dedup_token)
  WHERE dedup_token IS NOT NULL;

-- 7. Users and real row-level security (the original only had a comment).
CREATE TABLE IF NOT EXISTS audit.app_user (
  user_id text PRIMARY KEY,
  role text NOT NULL CHECK (role IN ('platform_admin','state_analyst','district_manager','mandal_coordinator','enumerator')),
  scope_level text CHECK (scope_level IN ('state','district','constituency','mandal')),
  scope_id text,
  active boolean NOT NULL DEFAULT true
);
ALTER TABLE research.survey_response_restricted ENABLE ROW LEVEL SECURITY;
ALTER TABLE research.survey_response_restricted FORCE ROW LEVEL SECURITY;
ALTER TABLE research.area_assessment ENABLE ROW LEVEL SECURITY;
ALTER TABLE research.area_assessment FORCE ROW LEVEL SECURITY;

-- The app sets: SET LOCAL app.role = '...'; SET LOCAL app.user_id = '...';
DROP POLICY IF EXISTS raw_survey_enumerator_insert ON research.survey_response_restricted;
CREATE POLICY raw_survey_enumerator_insert ON research.survey_response_restricted
  FOR INSERT WITH CHECK (current_setting('app.role', true) = 'enumerator'
                         AND enumerator_id = current_setting('app.user_id', true));
DROP POLICY IF EXISTS raw_survey_admin_read ON research.survey_response_restricted;
CREATE POLICY raw_survey_admin_read ON research.survey_response_restricted
  FOR SELECT USING (current_setting('app.role', true) = 'platform_admin');
DROP POLICY IF EXISTS assessment_read ON research.area_assessment;
CREATE POLICY assessment_read ON research.area_assessment
  FOR SELECT USING (current_setting('app.role', true) IN ('platform_admin','state_analyst'));
DROP POLICY IF EXISTS assessment_write ON research.area_assessment;
CREATE POLICY assessment_write ON research.area_assessment
  FOR ALL USING (current_setting('app.role', true) IN ('platform_admin','state_analyst'))
  WITH CHECK (current_setting('app.role', true) IN ('platform_admin','state_analyst'));

COMMIT;
