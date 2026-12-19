# Provenance: ap_2024_ac_master.csv

| Field | Value |
|---|---|
| File | ap_2024_ac_master.csv (175 rows) |
| SHA-256 of this CSV | f1ed91d24fe3a57b84adb09975b7dbe8e2adf118b3ccc5311dc1922e54abc574 |
| Created | 2026-12-20 (assistant-built; see "How it was made") |
| Columns from ECI | ac_no, ac_name_eci, reservation, winner_party_2024 |
| Columns from DataMeet | boundary_name_datameet, boundary_old_district |
| Boundary status | EXPLORATORY / COMMUNITY. This CSV does not make the boundary polygons official or 2024-dated. |

## ECI source (seat number, name, reservation, winner party)
- Publisher: Election Commission of India
- Document: "2 - List of Successful Candidates", State Election 2024 to the Legislative Assembly of Andhra Pradesh (report series ST7237)
- URL: https://www.eci.gov.in/eci-backend/public/all_files/AE-2024-statistical-report-AP/2-List-of-Successful-Candidates.pdf
- Index page for the series: ECI "Election Results - Full Statistical Reports" (AE-2024-statistical-report-AP)
- Retrieval by assistant: read through a web-fetch tool (text extracted from the PDF); no file was downloaded or hashed by the assistant.
- Retrieval by user/project tool: the ECI PDF was downloaded successfully. PDF SHA-256 independently checked by the assistant: 659280bd1574e9552ab5f8c3524dd77751f08cda48b522ce974a95e425e0578a
- Download date: 2026-12-20
- Download URL: https://www.eci.gov.in/eci-backend/public/all_files/AE-2024-statistical-report-AP/2-List-of-Successful-Candidates.pdf
- Licence/terms: the report carries an ECI disclaimer that it is prepared for academic and research purposes from secondary data in Index Cards, and that the statutory forms held by Returning Officers are final. No open-data licence text is embedded in the PDF. Redistribution terms are NOT confirmed. Check with ECI before publishing.

## How it was made (important)
The 175 rows were transcribed by the assistant from the extracted PDF text, not parsed by a program from a downloaded file. Typing errors are possible, so treat as unverified until the check below is done.

## Verification status
**UNVERIFIED pending manual approval.** Layout-preserving extraction of the downloaded ECI PDF produced 175 seat rows and an automated diff found **0 mismatches** for `ac_no`, constituency name (including wrapped names), reservation, and winner party against this CSV. A layout-parser result is not manual approval; approver sign-off is still required before the CSV is labeled verified ECI data. Allowed use: enrich the exploratory DataMeet view only. It gives no official/2024 boundary geometry and no redistribution clearance.

## Checks already run
- 175 rows, ac_no 1..175 unique and contiguous, no missing names.
- Reservation counts: GEN 139, SC 29, ST 7 (match the ECI Highlights report).
- Winner counts: TDP 135, JnP 21, YSRCP 11, BJP 8 (match ECI party-wise results: results.eci.gov.in/AcResultGenJune2024/partywiseresult-S01.htm).
- Spot checks against ECI result pages: Etcherla (7) BJP, Araku Valley (28) YSRCP, Gudivada (72) TDP, Tirupati (167) JnP.
- Join to DataMeet layer: 175 of 175 matched by name and reservation; ECI seat order forms 13 contiguous old-district blocks.

## DataMeet source (boundary names/districts only)
- Publisher: DataMeet India community; data scraped from ECI's polling-station locations site
- URL: https://github.com/datameet/maps/tree/master/assembly-constituencies
- Licence: CC BY 2.5 India (per the folder README). Attribution required.
- Known issues per README: some shift in the data, some names incorrect or missing, pre-2014 vintage.

## To make this verifiable (recommended)
1. Downloaded PDF hash and download date are recorded above.
2. Layout-preserving PDF extraction and automated diff of seat number, name, category, and party produced 0 mismatches.
3. Retain the approver sign-off below after independent/manual review.

Approver: ______  Date: ______
