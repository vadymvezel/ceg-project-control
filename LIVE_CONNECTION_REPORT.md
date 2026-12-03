# Live Zoho connection · 18 November 2026

The local application now uses its own Zoho OAuth client, authorized by the user for read-only access. Both client credentials and OAuth tokens are encrypted with Windows DPAPI. No connector credentials were reused and no Zoho project records were changed.

## Verified live behavior

- Portal: cegukraine, EU, 20091957350.
- Eleven projects have completed full and incremental updates successfully (11/11). Access-token renewal was exercised against Zoho and the renewed access was verified. The connection survived application restart using its encrypted credentials.
- Updates run on startup and every 15 minutes while the local application is running; a full reconciliation runs daily. Invalid/revoked authorization stops repeated refresh attempts and keeps cached records.
- Direct OAuth returns a bare array for portals; pagination now accepts bare arrays, named arrays and connector result wrappers. Task deltas use the verified last_updated_time date filter with an overlap; source time logs use explicit date windows of at most 180 days and a modified-date overlap.
- The user's existing 11 real/DEMO manual records and their notes were compared with the pre-OAuth backup and remained identical. New project workspaces start with unknown manual statuses rather than DEMO figures.

## Current synchronized projects

| Project | Team | Erection h | Production h | Total task h | Tickets | Drawn | Checked | Job use | Tasks | Time Logs |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25562 TGK Garage | Tekla | 1512:29 | 2876:38 | 4389:07 | 323 | 253 | 262 | 253 | 1653 | 1846 |
| 25566 Sangamon Co. Transportation Ctr. PG | Revit | 1314:24 | 1554:44 | 2869:08 | 342 | 342 | 340 | 342 | 1790 | 1677 |
| 26520 Live Casino PG | Revit | 991:31 | 1657:39 | 2649:10 | 384 | 249 | 228 | 196 | 1964 | 1693 |
| 26535 Pearl Landing Parking Garage | Tekla | 1325:37 | 414:00 | 1739:37 | 261 | 1 | 12 | 0 | 1342 | 577 |
| 26516 Lifetime Fitness PG | Revit | 1143:36 | 353:48 | 1497:24 | 331 | 21 | 7 | 0 | 1731 | 472 |
| 24576 Lake Walk B7 PG | Revit | 503:00 | 535:47 | 1038:47 | 109 | 101 | 90 | 30 | 584 | 623 |
| 25599 Valicy HQ | Revit | 161:52 | 489:52 | 651:44 | 47 | 47 | 47 | 44 | 272 | 334 |
| 26501 Apex DC 1 & 2 | Tekla | 191:05 | 233:20 | 424:25 | 325 | 12 | 6 | 5 | 1662 | 125 |
| 25597 Lake CI | Revit | 180:16 | 49:00 | 229:16 | — | — | — | — | 49 | 78 |
| 25541 Waterloo HS | Revit | 23:12 | 1:30 | 24:42 | — | — | — | — | 37 | 12 |
| 26575 Jefferson City P/G | Tekla | 12:09 | 0:00 | 12:09 | — | — | — | — | 40 | 4 |

The main table contains 14 workspaces: these 11 synchronized projects plus the three earlier placeholders (26545, 25596 and 26537). MDC02 (26505) and MDC03 (26507) are excluded as requested. The user's additional full-portfolio screenshot is reference material; the agreed eight additions were imported, not every other project in that screenshot.

## Hours and source scope

Hours cover each project's full available history, not only 2026. For example, Lake Walk contains 157:50 in 2024, 138:30 in 2025 and 742:27 in 2026; its full total is 1,038:47. Sangamon's full total is 2,869:08 versus 1,510:24 in 2026. TGK's 2026 total is now 2,386:12, including 8:00 logged on 17 November after the supplied reference's 16 November cutoff.

All synchronized projects' Erection/Production totals and per-person totals were reconciled to cached task Time Logs; unclassified and unattributed minutes were zero in this verification. General/issue logs are outside this task-log scope. Unique contributors describe log authors across the project period, not currently assigned staffing.

## Explicit local list rules

All eight additions use the verified Standard Layout. Task-list and milestone IDs are mapped to Erection/Production. Three local list overrides address missing phase assignments: Apex Plates, TGK Ramp walls and Lake Walk Stairs are classified as Production based on their inspected Drawing/Check structure. The source Zoho phases remain unchanged. Generic Plates are excluded from element quantities; their hours remain classified. Sangamon Plates retain their explicit Erection phase.

Every included element root has linked Drawing and Check tasks. Counts use their current configured status IDs. Sangamon has 342 root Job use elements and 340 currently Checked elements; its two other Check tasks have JOB USE status, so approval history is not inferred. Waterloo, Lake CI and Jefferson have no individual Production element lists and show — for ticket counts.

## Table controls

All 20 main-table columns, and all 14 columns in each compact view, have sort and filter controls. Numeric sorting uses stored minutes/counts, preserves real zero and puts missing values last. Filters support text, multi-value choices, ranges, Kyiv calendar dates and empty values. Columns combine with AND; selected values within a column combine with OR. Active chips and Clear column filters remain visible in expanded mode. Changing workspace resets filters; changing table view resets horizontal scroll.

Verification included descending and ascending hours, combined 500–2000 Production hours plus at least 12 modelers, Tekla plus Foundation status, genuine zero Job use values, update dates, text, empty clients and Drawn percentage in the compact view. No final browser console errors were recorded. The desktop viewport check was reset afterward.

## Cost and artifacts

OAuth tokens are authorization credentials, not AI usage tokens. The local program has no AI calls or paid hosting. It uses the existing Zoho account's API access and is subject to Zoho's API permissions and request limits. No subscription or paid add-on was purchased. Official references: https://projects.zoho.eu/api-docs and https://www.zoho.com/developer/oauth/.

The source ZIP excludes config.local.json and all of data/, including encrypted credentials, tokens, snapshots and backups. Current previews are preview-live-projects.jpg, preview-columns.jpg and preview-connection.jpg.
