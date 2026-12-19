-- AP Assembly 2029 – Statewide Data Foundation
-- PostgreSQL 16+ / PostGIS 3+
-- Neutral research and public-opinion measurement. No individual voter profiles.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS research;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE core.source_register (
  source_id text PRIMARY KEY,
  publisher text NOT NULL,
  dataset_name text NOT NULL,
  source_url text,
  publication_date date,
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  license_terms text,
  quality_rating text CHECK (quality_rating IN ('primary','official_secondary','secondary','unverified')),
  notes text
);

CREATE TABLE core.admin_unit (
  admin_unit_id text PRIMARY KEY,
  unit_type text NOT NULL CHECK (unit_type IN ('state','district','revenue_division','mandal','village')),
  name_en text NOT NULL,
  name_te text,
  parent_admin_unit_id text REFERENCES core.admin_unit(admin_unit_id),
  official_code text,
  valid_from date NOT NULL,
  valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  verification_status text NOT NULL DEFAULT 'pending',
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE TABLE core.admin_boundary (
  boundary_id bigserial PRIMARY KEY,
  admin_unit_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  boundary_version text NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  geom geometry(MultiPolygon, 4326) NOT NULL,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(admin_unit_id,boundary_version),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX admin_boundary_geom_gix ON core.admin_boundary USING GIST(geom);

CREATE TABLE core.constituency (
  constituency_id text PRIMARY KEY,
  eci_number integer NOT NULL,
  name_en text NOT NULL,
  name_te text,
  reservation_status text,
  valid_from date NOT NULL,
  valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(eci_number, valid_from)
);

CREATE TABLE core.constituency_boundary (
  boundary_id bigserial PRIMARY KEY,
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  boundary_version text NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  geom geometry(MultiPolygon,4326) NOT NULL,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(constituency_id,boundary_version)
);
CREATE INDEX constituency_boundary_geom_gix ON core.constituency_boundary USING GIST(geom);

-- Explicit crosswalks: never force an incorrect one-to-one AC↔mandal assumption.
CREATE TABLE core.constituency_mandal_link (
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  mandal_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  coverage_type text NOT NULL DEFAULT 'partial',
  valid_from date NOT NULL,
  valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  PRIMARY KEY(constituency_id,mandal_id,valid_from)
);

CREATE TABLE core.village_mandal_link (
  village_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  mandal_id text NOT NULL REFERENCES core.admin_unit(admin_unit_id),
  valid_from date NOT NULL,
  valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  PRIMARY KEY(village_id,mandal_id,valid_from)
);

CREATE TABLE core.polling_station (
  booth_id text PRIMARY KEY,
  eci_part_no text NOT NULL,
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  village_id text REFERENCES core.admin_unit(admin_unit_id),
  station_name text NOT NULL,
  public_address text,
  electors_total integer CHECK (electors_total >= 0),
  electors_male integer CHECK (electors_male >= 0),
  electors_female integer CHECK (electors_female >= 0),
  valid_from date NOT NULL,
  valid_to date,
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(constituency_id,eci_part_no,valid_from)
);

CREATE TABLE core.polling_station_boundary (
  boundary_id bigserial PRIMARY KEY,
  booth_id text NOT NULL REFERENCES core.polling_station(booth_id),
  boundary_version text NOT NULL,
  geom geometry(Geometry,4326),
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(booth_id,boundary_version)
);
CREATE INDEX polling_station_boundary_geom_gix ON core.polling_station_boundary USING GIST(geom);

CREATE TABLE core.party (
  party_id text PRIMARY KEY,
  name_en text NOT NULL,
  name_te text,
  abbreviation text,
  eci_reference text,
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);

CREATE TABLE core.candidate (
  candidate_id text PRIMARY KEY,
  name_as_published text NOT NULL,
  party_id text REFERENCES core.party(party_id),
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  election_year integer NOT NULL,
  affidavit_url text,
  education_as_declared text,
  assets_as_declared text,
  case_details_source_url text,
  source_id text NOT NULL REFERENCES core.source_register(source_id)
);

CREATE TABLE core.election_result (
  result_id bigserial PRIMARY KEY,
  election_year integer NOT NULL,
  election_type text NOT NULL,
  constituency_id text NOT NULL REFERENCES core.constituency(constituency_id),
  booth_id text REFERENCES core.polling_station(booth_id),
  candidate_id text REFERENCES core.candidate(candidate_id),
  party_id text REFERENCES core.party(party_id),
  votes integer NOT NULL CHECK (votes >= 0),
  valid_votes integer CHECK (valid_votes >= 0),
  electors integer CHECK (electors >= 0),
  votes_polled integer CHECK (votes_polled >= 0),
  source_id text NOT NULL REFERENCES core.source_register(source_id),
  UNIQUE(election_year,election_type,booth_id,candidate_id)
);

CREATE TABLE research.survey_wave (
  wave_id text PRIMARY KEY,
  wave_name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  sampling_design text NOT NULL,
  questionnaire_version text NOT NULL,
  consent_version text NOT NULL,
  status text NOT NULL CHECK(status IN ('planned','fieldwork','closed','analysed','withdrawn')),
  legal_review_reference text,
  CHECK(end_date >= start_date)
);

-- Restricted, pseudonymous response store. Do not add voter names, phone numbers,
-- voter IDs, exact household coordinates, or person-level political profiles.
CREATE TABLE research.survey_response_restricted (
  response_id uuid PRIMARY KEY,
  wave_id text NOT NULL REFERENCES research.survey_wave(wave_id),
  geography_level text NOT NULL CHECK(geography_level IN ('state','district','constituency','mandal')),
  geography_id text NOT NULL,
  question_code text NOT NULL,
  response_code text NOT NULL,
  age_band text,
  gender_band text,
  collection_channel text NOT NULL,
  consent_recorded boolean NOT NULL CHECK(consent_recorded = true),
  collected_at timestamptz NOT NULL,
  retention_until date NOT NULL,
  quality_flag text NOT NULL DEFAULT 'pending'
);
CREATE INDEX survey_response_wave_geo_idx
  ON research.survey_response_restricted(wave_id,geography_level,geography_id);

CREATE TABLE research.survey_aggregate (
  aggregate_id bigserial PRIMARY KEY,
  wave_id text NOT NULL REFERENCES research.survey_wave(wave_id),
  geography_level text NOT NULL,
  geography_id text NOT NULL,
  question_code text NOT NULL,
  response_code text NOT NULL,
  weighted_estimate_pct numeric(5,2) CHECK(weighted_estimate_pct BETWEEN 0 AND 100),
  unweighted_count integer NOT NULL CHECK(unweighted_count >= 0),
  effective_sample_size numeric(10,2),
  uncertainty_low numeric(5,2),
  uncertainty_high numeric(5,2),
  confidence_label text CHECK(confidence_label IN ('high','medium','low','insufficient_data')),
  suppressed boolean NOT NULL DEFAULT false,
  methodology_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit.event_log (
  event_id bigserial PRIMARY KEY,
  actor_id text NOT NULL,
  action text NOT NULL,
  object_type text NOT NULL,
  object_id text,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  purpose text,
  metadata jsonb
);

-- Production requirements:
-- 1. Enable row-level security for all restricted tables.
-- 2. Separate public/core reference data from restricted research data.
-- 3. Suppress small cells; set minimum publication threshold through privacy review.
-- 4. Encrypt backups; rotate secrets; enforce MFA and least privilege.
-- 5. Store every source URL, retrieval date, license, and verification state.
-- 6. Keep boundary versions immutable; create a new version for every official change.
