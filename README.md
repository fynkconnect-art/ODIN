# AP 2029 Statewide Platform

Local-first prototype for the supplied Andhra Pradesh statewide research blueprint.

## Run locally

Requires Node.js 20 or later. No package installation is needed.

```powershell
npm run dev
```

Open <http://127.0.0.1:4173>. The app is an installable static PWA shell; its service worker caches only the interface files. `/health` reports the local server status.

## Included in this build

- Responsive workspace dashboard with explicit empty states; it does not invent district, polling, election or survey data.
- In-browser GeoJSON polygon preview and feature-property inspection.
- Source register and survey wave planning for the current browser session.
- CSV structure checks that require non-empty `source_id` values and reject common direct-identifier and individual-response columns. File contents are read locally and discarded after validation.
- Privacy, provenance and production-readiness guidance.
- Supplied PostGIS foundation and migration scripts in `database/migrations/`, plus the workbook template in `database/templates/`.

All imported map geometry, source entries, wave plans and import-log entries are held in browser memory only and disappear when the page is reloaded. There is no API for saving records, user authentication, authorization, production database connection, Telugu content translation, or field-survey response capture.

## Database setup

The SQL scripts target PostgreSQL 16+ with PostGIS 3+. Apply `001_foundation.sql`, then `002_workbook_alignment_and_rls.sql`, followed by `003_aggregate_provenance.sql` using a database migration tool and a reviewed, least-privilege application role. The migrations assume the preceding files have been applied. Review and test the supplied RLS policies and application role/session-variable setup before connecting any application. Do not use this static prototype to process restricted research data.

## Before production

Add a secured API and managed authentication; implement and test district/mandal scope enforcement, role-based access, MFA, audit events, encrypted backups and restore procedures; establish source and boundary validation pipelines; implement bounded retention and small-cell suppression; and obtain current privacy, election-law and fieldwork approvals. The architecture and workbook provide data-model direction, not verified or populated statewide records.
