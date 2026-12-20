# AP 2029 Statewide Platform

Statewide research workspace for Andhra Pradesh geography, election records and public-opinion research.

## Release status

This repository is a release candidate and is **not yet a source-of-record or officially verified
constituency-boundary system**. The community constituency view is exploratory; do not
present it as official 2024 ECI/Gazette GIS. Production release additionally requires
approved data sources, Supabase staging/production verification, legal and privacy review,
operations procedures, and monitored deployment approvals.

The repository includes CI for syntax checks, tests, and production builds. Vercel
deployment metadata includes baseline browser security headers and immutable asset caching.

## Run locally

Requires Node.js 26.x (the same major version declared in `package.json`, `.nvmrc`, and the Vercel project setting). No package installation is needed.

```powershell
npm run dev
```

Open <http://127.0.0.1:4173>. The app is an installable static PWA shell; its service worker caches only the interface files. `/health` reports the local server status.

`npm start` serves the built `dist` directory (or `public` if no build exists). Set `HOST` and
`PORT` when binding through a process manager; the default remains loopback-only. This Node
server is intended for local/container hosting and health checks, while Vercel remains the
documented static deployment target.

## Included in this build

- Responsive workspace dashboard with explicit empty states; it does not invent district, polling, election or survey data.
- In-browser GeoJSON polygon preview and feature-property inspection.
- Local source register and survey-wave planning fallback for the current browser session.
- Supabase sign-in, role-aware account status and authenticated production API access when environment variables are configured.
- Production-backed sources, survey waves, survey aggregates, election results and paginated administrative/constituency boundary loading.
- Survey-wave fieldwork is gated by a non-empty legal review reference; restricted response synchronization requires an approved fieldwork wave.
- Survey-wave fieldwork also requires AP 2029 Terms & Conditions v1 acceptance, recorded with the accepting user and timestamp.
- Q-1.0 questionnaire capture uses a database-backed P-1.0 party configuration, consent metadata, per-question offline queue rows, and wave-salted deduplication tokens.
- CSV structure checks that require non-empty `source_id` values and reject common direct-identifier and individual-response columns. File contents are read locally and discarded after validation.
- Privacy, provenance and production-readiness guidance.
- Supplied PostGIS foundation and migration scripts in `database/migrations/`, plus the workbook template in `database/templates/`.

Without Supabase configuration, imported map geometry, source entries, wave plans and import-log entries remain browser-memory only. With Supabase configured, authenticated users can read and write records allowed by their assigned platform role. Production database access requires reviewed database migrations and edge-function configuration.

## Database setup

The SQL scripts target PostgreSQL 16+ with PostGIS 3+. Apply `001_foundation.sql`, then `002_workbook_alignment_and_rls.sql`, followed by `003_aggregate_provenance.sql`, `006_api_access.sql`, `007_constituency_boundary_api.sql`, `008_constituency_boundary_repair.sql`, `009_survey_terms_acceptance.sql`, `010_questionnaire_v1.sql`, and `011_postgis_extensions_compatibility.sql` using a database migration tool. The migrations assume the preceding files have been applied. Migration 011 prepares boundary functions for PostGIS in the `extensions` schema without moving or dropping the extension. If PostGIS is currently in `public`, preserve geometry data and ask Supabase Support to move the extension; do not drop PostGIS or run a drop/recreate migration on a database with geometry columns. Review and test the supplied RLS policies, `service_role` grants, PostgREST schema exposure and application role/session-variable setup before connecting any application. Do not use this static prototype to process restricted research data.

## Edge-function deployment

Set `AP2029_ALLOWED_ORIGIN` in the Supabase edge-function environment to the exact production
frontend origin (for example, `https://your-domain.example`). The `ap2029-api` function fails closed
and does not allow browser CORS requests when this setting is absent or empty.

## Before production

Do not claim production readiness until all items below are complete and evidenced:

Review and test district/mandal scope enforcement, role-based access, MFA, audit events, encrypted backups and restore procedures; establish source and boundary validation pipelines; implement bounded retention and small-cell suppression; and obtain current privacy, election-law and fieldwork approvals. The architecture and workbook provide data-model direction, not verified or populated statewide records.
