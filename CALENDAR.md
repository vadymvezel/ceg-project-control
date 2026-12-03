# Calendar schedule

Open http://127.0.0.1:8765/?tab=schedule in the running local application.

The default All projects view contains Erection and Production for every project in the application catalog. It currently covers 23 projects / 46 stage rows. Detailed mode preserves the ordered Erection packages and all available Production task lists, with Masters first. Other recorded work is retained separately in detailed mode when the source cannot assign it to either phase.

## Dates and hours

- Actual start / latest work are the first and last positive task time logs in each section. A continuous bar includes gaps and does not establish completion. Missing dates stay unavailable.
- Actual hours sum recorded minutes. Overall rows combine their children without counting hours twice.
- Forecasts are manual calendar dates. Draft defaults are suggestions only and are not saved until the user adjusts or saves them.
- Overall Erection / Production forecasts roll up their section forecasts until an explicit overall period is saved. The overall period can be adjusted independently; Use section dates restores the rollup.
- Submission diamonds use the existing manually planned submission dates.
- Calendar dates use whole UTC day arithmetic; today's marker uses Europe/Kyiv. Day, week, month, quarter and Fit views share the same real date scale.

## Editing and persistence

Move blue bars to shift a forecast; drag either edge to resize. Move forecast and Duration sliders save when released; precise date fields are also available. Keyboard arrows move or resize a focused bar, and Shift changes a week at a time. Escape cancels an active drag.

Dates are stored in the existing local SQLite database, in calendar_forecasts, keyed by project and section. They survive automatic Zoho updates and application restarts. Version checks reject conflicting edits from another window and reload the current saved dates. Activity log records successful forecast changes. Erection / Production / Masters statuses use the protected manual project fields, including gray Not in scope.

## Table changes

Project lists default to descending five-digit project number, with unnumbered projects following. The project status filter sits beside the Project heading; health editing remains below the project name. The trailing duplicate Risk column is removed in all table views.

## Verification on 18 November 2026

- Full automated suite: 46 passed. After final interface refinements, all 9 calendar and table checks passed again.
- Isolated browser checks covered forecast bar dragging, both sliders, persistence after reload, ordered sections, overall/section independence, gray status rendering, first-column status filtering and newest-first sorting.
- Live application verified against 23 real projects, 46 overall calendar rows and 21,763 Erection / Production logs. No test forecasts were copied into the live database.
- Live database backup made before restart in data/backups/before-calendar-2026-11-18T17-04-14-652Z.sqlite.
- Isolated browser test data is retained separately in ../tmp/calendar-ui/qa.sqlite.
