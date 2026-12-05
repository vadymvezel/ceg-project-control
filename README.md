# CEG One 1.1

Local project control for the director of CEG-UKRAINE. Windows, Node.js 24+, SQLite, English interface. No AI calls, hosting fees or external application server.

## Open the application

Double-click **START.cmd**, or open **http://127.0.0.1:8765/** when it is already running. Refresh an older browser tab to load the updated interface. The application opens real projects directly; DEMO mode has been removed. Old DEMO URLs also open the real workspace.

## Project rows

The main view keeps all project columns in one sortable, filterable table. Projects default to descending project number, with the newest numbered projects first; unnumbered projects follow. Each project occupies a distinct row, with subtle section colors for Erection, Production tickets, Production hours, and Timeline. The project column and headers remain visible while scrolling. **Expand table** gives the portfolio almost the whole browser window.

Project health is editable directly below each project name. The **Status** filter is in that first Project column; there is no duplicate Risk column at the end. Its palette also colors the project icon and the subtle row outline: On track soft blue, Complete green, At risk amber, On hold orange, Blocked muted red, and Unknown neutral. Client and Team use narrower columns while retaining their sorting and filters.

Search by number, name or client. Select Revit/Tekla, combine several project statuses, or use the funnel beside any column. Click a column heading to sort; hours and quantities start with largest first. Zero and unavailable values remain distinct. Drawn, Checked UKR, Checked and Job use show **completed (remaining)**, where remaining is Total minus completed.

## Calendar schedule

Open **Calendar schedule** beside Activity log. **All projects** shows just Erection and Production for each project, newest first, with project search and Revit/Tekla filters. **Project details** shows Erection packages in order, followed by Masters and the project's actual Production sections.

Actual bars use the first and latest positive Zoho time logs. They include gaps and do not claim that the latest log is a completion date. Forecasts are independent saved dates: drag a blue bar or either edge, adjust the Move forecast / Duration sliders, or enter dates. Slider changes save when released. Unsaved defaults are explicitly marked Draft.

Overall stage forecasts use section dates until an explicit overall forecast is saved. Changing an overall period keeps individual section dates. **Use section dates** removes that override. Erection, Production and Masters include the gray **Not in scope** status. See [CALENDAR.md](CALENDAR.md) for date sources, storage and verification.

## Open a project

Click its name to open the large information window. Click elsewhere in its row, or the small pencil, for full editing. Erection and Masters statuses are independent dropdowns directly in the table; choosing a status saves just that field. Click a planned date for a small date editor. These controls do not open the full project window.

The large project workspace includes:

- Erection and total Production hours, both contributor counts, Total tickets, Drawn, Checked and Job use.
- Four Erection packages with editable statuses and independent planned submission dates.
- Masters, Production submission date, client override, project dates and project health.
- Production totals by the actual Zoho categories, including Checked UKR/USA where the source provides them. Click a category to inspect its elements.
- All contributors with their Erection, Production and total recorded hours.
- A wide Notes & next steps panel at the bottom. Send saves one dated message; Enter sends, Shift+Enter starts a new line. Existing authored notes keep their language.

**Save changes** saves the manual fields. Sending a note does not discard unsaved manual fields. Client, package statuses, dates, forecasts, health and notes stay local and are protected from synchronization.

## Zoho and portfolio coverage

This installation uses its own authorized Zoho OAuth connection to **cegukraine · EU**. It is separate from the ChatGPT connector. The selected scope contains **23 projects** from the director's supplied list. Crossed-out MDC02, MDC03 and JFK are excluded; MDC01 is included.

Updates start automatically when the application starts, then every 15 minutes. Projects without cached data are loaded first. Full reads cover the available project history in date windows of at most 180 days, with all result pages. Task and Time Log changes use incremental reads; at least daily, full reconciliation removes deleted source records.

Zoho enforces rolling request limits. Requests to the same API family are paced at least 750 ms apart. A throttling response, including Zoho's HTTP 400 rolling-limit response, stops further requests and schedules an automatic retry after at least five minutes. The retry time survives restarting the application. Saved projects, manual fields and messages remain available during that pause. OAuth tokens do not need to be purchased or replaced because of this limit.

Hours follow Time Log → Task → Task list → milestone ID. An explicit task-list rule takes priority. Existing verified mappings are retained. For added projects, phase names are checked against their real Zoho structure and saved as IDs. Element quantities require actual linked Drawing/Check tasks; Masters and Plates are excluded from new element mappings. Missing definitions show unavailable values rather than invented totals.

Hours cover full history, which can be greater than a report filtered to the current year. Modelers are unique people with recorded task time, rather than current staffing. No roles are inferred. Production hours include checking in a single total.

## Connection settings

The current computer is already authorized. Open **Zoho connection** to inspect the status, scheduled update or errors. **Check access** verifies the portal; **Update all project data** reconciles the selected projects. Disconnect keeps local project data.

For a new installation:

1. Create a server-based application at https://api-console.zoho.eu/. Homepage: `http://127.0.0.1:8765`. Redirect: `http://127.0.0.1:8765/oauth/callback`.
2. Enter the Client ID and Client Secret in the local **Zoho connection** screen, save securely, then select **Connect Zoho** and approve read-only access.

Credentials and tokens use Windows DPAPI and are never returned by the status API. Keep secrets out of chat and source code. Access tokens refresh automatically. A new Windows account or computer needs its own authorization.

## Local data and backup

Private data is in **data/**. Back up this folder privately; never include it in a shared source ZIP. Configuration is in **config.local.json**. The portfolio expansion created a consistent SQLite backup and configuration copy in **data/backups/portfolio-…/** before changes. Earlier reports and screenshots describe previous versions.

`node scripts/refresh-portfolio.mjs` rechecks the agreed portfolio against the existing local OAuth, backs up the database, and updates mappings without changing manual fields or notes. It is a maintenance command; ordinary use only needs START.cmd.

## Verification

Run `node --test "tests/*.test.mjs"` (or `npm test`). No npm installation is required. The checks cover preservation of manual fields and notes, OAuth, pagination, time and element aggregation, column sorting/filtering, real-only HTTP behavior, portfolio mapping and rolling throttling.

## Version 1.1 — technical changes (no new features)

Version 1.1 is a copy of 1.0 with maintenance changes and a few interface fixes. No new features.

- **Automatic backups.** A consistent SQLite snapshot is written to `data/backups/auto/` at most once per 24 hours (4 seconds after start, then checked every 10 minutes). The newest 14 snapshots and the newest one of each of the last 6 months are kept. Set `CEG_BACKUP_MIRROR` to a folder on another drive or cloud-synced folder to also copy each snapshot there, and `CEG_BACKUP_DIR` to change the primary location. Backups are listed in Activity log as `backup`.
- **Faster portfolio calendar.** The All-projects calendar is cached until a sync, note, manual change, forecast or configuration change occurs, instead of being rebuilt from every task and time log on each request.
- **Fewer disk reads.** `config.local.json` is re-read only when the file changes, not for every project on every state request.
- **Activity log.** In 1.0 about 96 of the latest 100 entries were routine Zoho sync lines, so your own changes scrolled out within about an hour. The Activity log now opens on **Your changes** (manual edits, notes, forecasts, backups, errors), with **Zoho updates** and **Everything** views and a **Load older** button. `/api/events` accepts `code`, `kind` (comma-separated), `limit` (max 500) and `before` (event id). Forecast entries are shown as readable date changes.
- **CSV export.** Only text that looks like a spreadsheet formula is prefixed with `'`; genuine negative numbers are kept as numbers.
- **Request size limit** is now measured in bytes and returns HTTP 413.
- **Static placeholders removed** (hard-coded "5" and "05" portfolio counters); counters come from the real project list.
- **Autostart:** `install-autostart.ps1` registers a Windows Task Scheduler task that starts the application at sign-in (`-Remove` removes it).
- **Git:** `init-git.ps1` puts the code under git; `data/`, `config.local.json`, `*.dpapi` and logs are excluded.
- **Data migration:** `node scripts/migrate-from-previous.mjs <path to the 1.0 folder>` (for example `..` when this folder sits inside the 1.0 folder, or `..\CEG_Project_Control_1_0` when it sits next to it) copies the database (consistent snapshot), OAuth files and configuration from 1.0. The source is only read. Use `--force` to replace existing data. Do not run 1.0 and 1.1 at the same time: they share port 8765, the Zoho redirect address and Zoho request limits.
- **Tests:** `tests/maintenance.test.mjs` covers backups, rotation, settings cache, cache invalidation, event filters, request limit and migration. The one Windows-only DPAPI check in `http.test.mjs` needs Windows.

### Interface changes in 1.1

- **Compact top of the page.** The Zoho banner is shown only when something needs attention (not connected, updating, error); a healthy connection is already shown by the badge in the header. The four summary figures are one slim row (details in the tooltip) and the title is smaller, so the table starts about 90 px higher.
- **Needs attention.** The status badge (On hold / At risk / Blocked) is no longer squeezed into the small icon box and no longer overlaps the text; text size is larger.
- **Project health from packages.** When a save closes the last open package (Foundation, Horizontal, Vertical, Stairs and Masters are all Done, Submitted or Not in scope, with at least one Done/Submitted), project health becomes **Complete** automatically and the change is recorded in Activity log. It happens once, at the moment of closing; health stays fully editable by hand and an explicit choice made in the same save is never overridden. Existing projects are not changed retroactively.
- **One date format and language.** Every date is shown as `21 Nov 2026` and every date field displays that format with an English "Select date" prompt, instead of the browser's own placeholder (`дд.мм.рррр`, `mm/dd/yyyy`). The native date picker is still used to choose a date. Times in the Activity log use `21 Nov 2026, 13:28`. CSV exports keep ISO dates (`2026-11-21`).

Deliberately not changed in 1.1: the internal `demo` mode and the five `pilots` catalog entries (existing tests and stored rows depend on them), and code formatting (no formatter could be installed offline).

## Interface changes in 1.1 (second pass)
- **Overview** is now the default view: status chips F H V S with a popover (status + submittal date), Masters/Production in their own column, next submission, hours and people per team, ticket bars. "All columns", "Portfolio" and "Production & hours" are unchanged. Clicking a row opens the project information page; ✎ opens editing.
- Status **Done** is yellow; **N · Not in scope** is available for every package. "On hold" is shown as **HOLD (CEG)** (the stored value is unchanged).
- Project page: larger header, a combined Erection + Production hours chart, a people × days chart (bar height = hours, colour = section) and contributors split into Erection and Production.
- Calendar: **Details** shows every section of every project, **Year** zoom, actual work is drawn only on days with logged hours, and days under On hold / Blocked change colour. Hold/block history is known only for edits made in this application (the audit log); earlier periods are not reconstructed.
