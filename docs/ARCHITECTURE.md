# Architecture

## Overview

```
Browser (public/*.html, *.js, *.css)
   │  HTTP JSON, CSRF token header X-CEG-Token
   ▼
server.mjs  ── Node.js http server, routes, caching, static files
   ├─ auth.mjs         sign-in: off (single PC), Microsoft 365 (CEG_AUTH=entra), roles per route
   │   └─ windows-auth.mjs  Windows domain sign-in behind IIS (CEG_AUTH=windows), entry by one AD group
   │       └─ access.mjs   per-person role, closed and view-only tabs, set by the administrator (Users & access)
   ├─ store.mjs        projects, manual fields, notes, events (audit log)   ┐
   ├─ schedule.mjs     calendar rows, forecasts, portfolio                  │
   ├─ team.mjs         Team tab: assignments, time off, holidays, people    │  db.mjs → SQLite file data/ceg.sqlite
   ├─ assign-notify.mjs Team assignment → direct message in Chat to the person planned
   ├─ project-status.mjs project window: comments under statuses, status and note per Production category
   ├─ activity.mjs     Activity tab: drawing PDFs new / updated / checked, found by comparing the folders every 10 min
   ├─ mark-audit.mjs   audit remarks on marks: employee tick and audit tick (rules in public/mark-audit.js)
   ├─ mark-plates.mjs  plates of each structure from Revit (PLATES VERSION\<mark>.csv) against the plates list; read only, nothing stored
   ├─ revit-tasks.mjs  tasks for a person's own Revit (CEG plugin): update the plates of a structure (docs/REVIT_PLUGIN.md)
   ├─ dialogs.mjs      project dialogs                                      │        or PostgreSQL (server, Supabase)
   ├─ chat.mjs         chat                                                 │
   ├─ cliq.mjs         Admin import of old Zoho Cliq conversations (read-only GET, bundle in data/cliq)
   ├─ notify.mjs       pop-up notifications: issues, direct messages, @mentions, notices │  schema.mjs: numbered migrations
   ├─ backup.mjs       daily consistent snapshots (SQLite only)             ┘
   └─ connection.mjs   Zoho OAuth (read-only) and scheduled sync
         └─ zoho.mjs   Zoho Projects REST client, paging, throttling
```

Node.js built-in modules, plus two packages for PostgreSQL: `pg` (the client) and `@electric-sql/pglite` (PostgreSQL inside Node for tests and local trials); reasons in [SECURITY.md](SECURITY.md). Node 24+ (currently run on Node 26).

## Database

`db.mjs` gives one asynchronous interface over SQLite, PostgreSQL and PGlite: `all`, `get`, `run`, `insert` (returns the new id), `exec` and `tx`. Every store function is `async`. The address comes from `CEG_DATABASE_URL`, then `<dataDir>/database-url.dpapi`, then the SQLite file (`secrets.mjs` → `databaseTarget`).

SQL is written once, in the subset both databases understand:
- `?` placeholders (converted to `…` for PostgreSQL);
- `INSERT … ON CONFLICT … DO UPDATE / DO NOTHING`, never `INSERT OR REPLACE / OR IGNORE`;
- `LOWER(x) LIKE LOWER(?)` for search; no SQLite-only functions such as `julianday`;
- the column `user` always in double quotes;
- no reliance on row order without `ORDER BY`.

`tx(fn)` runs `fn` in one transaction; every database call inside it, however deep, joins it. Write transactions take turns (SQLite `BEGIN IMMEDIATE` and a queue; PostgreSQL an advisory lock), so the `version` checks behave the same on both.

`schema.mjs` holds the structure as numbered migrations recorded in `schema_migrations`; each runs once. A change is a new migration, never an edit of one that ran. Migration 1 creates today's structure and, on an older SQLite file, adds the columns it lacks. A new table is also added to `tables` there (and to `identityTables` if its id is generated), or the copy to PostgreSQL would leave it out; a test checks this.

The same tests run on both databases: `npm test` (SQLite) and `npm run test:pg` (PGlite); `npm run check` runs both.

## Shared rules

The look of the whole application (narrow icon menu, dark header, Light / Dark / Hybrid themes, the Chat page) is in `public/studio.css`, loaded after the other style sheets. `public/theme.js` is a small classic script in `<head>`: it applies the chosen theme before the page is drawn (no flicker) and keeps the choice in the browser (localStorage `ceg.theme`). The other pages keep their own content styles.

Files in `public/` named `*-data.js` (`project-data.js`, `project-info-data.js`, `schedule-data.js`, `team-data.js`) are ES modules imported both by the server and by the browser. Validation, status lists, date and load calculations live there so both sides apply exactly the same rules.

## Project window

The project information window (layout B+) is `public/project-view.js`: a dark header (team, client, dates, health, Production files ↗, Edit) and the tabs Overview, Erection, Production, People, Chat, Tasks and Issues. Each part loads on its own from existing routes: `/api/elements` and `/api/element-files/register` (Production table; JU = drawings whose PDF is in a JU folder), `/api/schedule?daily=1` (actual hours per day, holds), `/api/project-plan` (the project's Team assignments and holidays → planned hours), `/api/project-status` (comments and category statuses), `/api/members`, `/api/chat/*` and `/api/dialogs`. The plan, the cumulative lines and the forecast at the last 8 weeks' pace are computed in `public/project-info-data.js` (`plannedDays`, `hoursTimeline`); the chart is SVG with attributes only. Edit mode keeps the form in `app.js`.

Comments are kept per section (`erection:<stage>`, `phase:<id>`, `masters`, `production`) in `project_status_comments`, the newest shown; category status and note in `project_category_status` with a `version` (409 on conflict). Both are written to the events log (`status-comment`, `category-status`).

## Activity tab

`activity.mjs` looks at the ~Production folder of every project with an Active Production Excel every 10 minutes (and when the tab is opened after 2 minutes without a look), through `element-files.mjs` → `drawings.mjs`, read only. `drawing_seen` keeps each PDF last seen (path, mark, status, size, time); the difference with the new look is written to `drawing_events`: **new** (a mark of the Excel whose PDF appears for the first time), **updated** (a PDF in Drawn or UKR Redmarks replaced, or another file added for a known mark), **checked** (a new PDF of the mark in UKR Redmarks, a second check too; the checker is the "_OOM" at the end of the name). The first look at a project only records a baseline (meta `activity.baseline.<code>`). Who saved a new or updated drawing is the Windows owner of that file (`elementFiles.savers`, `drawing_events.saved_by`, migration 36; events without it are asked again at each look for 90 days while the same file, by its time, is there). A file replaced in place keeps its first owner. Only when the owner is not known: Zoho time logs (most minutes on the element's root task and subtasks, checking subtasks left out). `GET /api/activity?days=&code=`; the page is `public/news.js` (tab key `news`, closable in Users & access).

The same look keeps the counts for Project overview: `register` writes the project's total, Drawn, Checked and Submitted by PDF (`pdfTickets`) into `meta` as `overview.pdf.<code>`, and `GET /api/state` puts them over Zoho's in `auto.tickets` (`source: 'pdf'`). Without an Active Production Excel the entry is emptied and Zoho's numbers show; while the share is away the last ones stay.

The watched folders below are looked at for every project of the app (the drawings only where there is a Production Excel). `REVIT MODEL\REVIT_Assemblies` of the project folder is watched the same way (`assemblyFolder()`, `drawing_seen` rows `assemblies:<path>`, meta `activity.assemblies.<code>`): a new or saved file gives whoever saved it a Revit support row on Erection · Details. The plates folder of ~Production (`~Plates`, the same in every project) is watched too, every file in it (not only PDFs; not Void, not `~$` temporary files): `element-files.mjs` `plateFolder()` lists them with their Windows owner, and `activity.mjs` keeps them in `drawing_seen` as `plates:<path>` (status `plate`), apart from the drawings. Its first look is the baseline of its own (meta `activity.plates.<code>`), so the plates already there are no news. A new or changed file is an event (category Plates, the file name as mark) and gives whoever saved it a Drawing / Update row on Plates (no mark) in the timesheet.

**Who drew a mark by its PDF.** `pdf-owners.mjs` reads the Windows owner of each mark's drawn PDF (`drawnFile` in `drawings.mjs`: not a checker copy; Drawn, Ready, In USA, Job use, then Sent to Tindall and a folder without a stage; the oldest) through one PowerShell process, remembered by path and time. `register` puts it on the mark's PDF as `drawnBy {login, id, name}` (the person whose sign-in account is `windows:<domain\login>`). The list shows it in Modeller only where nobody was assigned, as a dashed chip marked PDF; it is never stored as an assignment, so it is never in Tickets and nobody gets a message.

## Data

| Table | Content | Source |
|---|---|---|
| `catalog`, `auto` | Zoho projects, tasks, time logs, derived totals | Zoho sync (overwritten) |
| `records` code `OFFICE`, `meta` `office.sync` | Time logs of the internal Zoho project CEG-UKRAINE (config `officeProject`; '' switches it off), from 1 January of last year (`officeLogStartDate`): id, date, hours, person, task name only. Not a catalog project; used by Calendar › Office hours (`public/office-hours.js`, `GET /api/schedule/office-hours?year=`) | Zoho sync, read only (`Zoho.syncOffice`; full once a day, otherwise by modified time) |
| `records` code `OTHER`, `meta` `other.sync` | Time logs of every other Zoho project (those not followed, archived too), from the same day: id, date, hours, person, project id and name only. Used only by Calendar › Office hours (`otherProjects`) | Zoho sync, read only (`Zoho.syncOther`: the portal's time logs without the followed projects; full once a week or when that list changes, otherwise the last 45 days) |
| `timesheet_rows` | Timesheet (`timesheet.mjs`, migration 29): a person's row of a week (`week` = Monday) — project `code`, `category`, `work`, `mark` ('' = the whole category), `source`/`reason` for Update and Revision — with `minutes_json` (7 days, Monday first), `position` (order added) and `version`. `code` VACATION / OTHERS are the two fixed rows. Hours are kept only in CEG One. |
| `timesheet_rows.origin` | Migration 31: '' typed by the person, 'auto' added from a drawing PDF event (activity.mjs `onEvents` → `timesheet.autoFromDrawings`). |
| `timesheet_timers` | The timer of a person (migrations 30, 33): `person` (one at most), `row_id`, `started_at` (first start), `run_at` (last went on), `paused_at` (NULL while running), `banked_ms` (time run before a pause). Stopping it adds the counted minutes to the row's day it was first started on. At midnight the server stops every timer not used since (`stopNight`). |
| `timesheet_timers_aside` | The paused timers behind the current one (migration 39), as many as the person has: starting or going on with another moves the one before here. Kept apart so an older version still finds one timer per person |
| `manual_projects` | Projects added by hand, not in Zoho (`manual-projects.mjs`, migration 28): number, name, client, team, who added it, `archived_at`, `version`. `store.catalog()` lists them with the Zoho projects (a Zoho project with the same number wins); the Zoho sync walks only Zoho's (`catalog(mode,{withManual:false})`) and never touches this table. | Planners (＋ Project) |
| `manual` | Statuses, dates, client override, health (`version` for conflicts) | Users |
| `comments` | Project notes | Users |
| `calendar_forecasts` | Forecast periods per section | Users |
| `pdf_numbers` | Control numbers read out of the drawing PDFs of the projects in `numberProjects` (26545), by path, size and time (`pdf-numbers.mjs`); a cache, read again from the share when a file changes | App (overwritten) |
| `team_assignments`, `team_timeoff`, `team_holidays`, `team_people` | Team planning (`team_people` also keeps a birthday as day and month only and `start_date`, the day the person started with CEG, for Team → Month; `people.own_email` is the e-mail a person typed themself; `team_timeoff.origin` is `timesheet` for periods written from Vacation, Sick and Time off hours, '' for hand entries) | Users |
| dialogs / chat tables | Messages, chat tasks, reactions, pinned messages | Users |
| `chat_files` | Files attached in Chat (base64, up to 10 MB each) | Users |
| `chat_pinned` | Chats each person pinned to their own Pins list (`channel:<id>` or `dm:<user>`) | Users |
| `chat_members` | Members of a project chat or the workspace chat (root channel id, person). A chat with members is seen only by them and the administrator; none = a project chat is seen only by the administrator, the workspace chat by everyone with the Chat tab. For a group conversation (`chat_channels.kind='group'`) the people in it, who alone see it and change the list | Users |
| `user_prefs` | Settings each person keeps for themself (`prefs.mjs`, migration 17): Project overview's view, team, status filter, column filters and sort (`overview`); the order of the Chat Channels tab (`chatOrder`); the tabs of the element window pinned to the left bar (`pins`, `public/pins.js`); the submittals chosen in each project's element window (`elementList.submittals`); the project last open in Project overview › Production tables (`productionTab`); hidden and moved columns and the filters of each category of the element window (`elementList`). Saved by `POST /api/prefs`, read by `GET /api/prefs` and sent back in `/api/state` as `prefs`. Not project data, so not in `events`. |
| `person_notices` | Notices for one person that are not chat messages, shown as a pop-up only (`notify.mjs`, migration 25): a modeller assigned to control numbers or taken off them (kind `ticket`). |
| `people` (photo and status) | Migration 18 adds `avatar` (the photo, "type;base64", PNG/JPEG/WebP ≤ 256 KB, checked by its bytes) and `avatar_at` (its version, also in the photo's address `/api/avatar?id=…&v=…`); migration 19 adds `status` (away, busy, dnd, invisible; null = available), `status_text` (≤ 80 characters) and `last_seen`. The browser reports every 30 s that the app is open (`POST /api/profile/presence`, active = input in the last 5 minutes, else Idle); `people.mjs` keeps the latest report in memory and writes `last_seen` at most once a minute. Chat gets everyone's presence (`presenceOf`) with each `/api/chat/live` poll; Invisible is reported as offline. |
| `element_files` | Excel files of a project's element register (`production` from Revit, `plates`): the original file (base64), its rows read out (JSON), Active / Outdated / Inactive, `version`. Read by `xlsx.mjs` with the shared rules in `public/element-files.js` | Users |
| `plan_notes` | Comments kept on a floor plan (Plan tab): project, plan file (path inside the project folder), point (x, y in the plan's units), element (mark) if on one, text, the chat message it was sent as, a markup's shapes (`shapes`, JSON in plan units, migration 27), who and when; taken off with `removed_by` / `removed_at` (kept for the record), `version` guards it | Users |
| `drawing_moves` | Drawing PDFs moved between folders of a project's `~Production` by an Admin: from / to path, who and when, the batch, and who moved it back. A replaced PDF (moved to `Void` first) is a second row of the same batch. Lets a batch be moved back. Moves are done by `drawings.mjs` (`planMoves`, `moveDrawing`, `replaceDrawing`) | Users |
| `element_flags` | Manual ticks of a project's element list: `ovv` = OVV checked and `hold` = On hold (element = the control number, or `mark:<mark>` without one; an older `ovv` tick on the mark name counts for its control numbers without their own; several at once through `POST /api/element-files/flags`): value, who and when, `version` guards edits. Drawing PDFs are not stored: `drawings.mjs` reads them from the project's `~Production` folder (read only) | Users |
| `element_assignments` | The modeller of each control number of a project's element list (`item` = the control number, or `mark:<mark>` for a row without one): who, who assigned and when; `version` guards edits. A person's Tickets are their marks not drawn yet (no PDF in a stage folder and not Drawn in Zoho), worked out when asked | Users
| `project_sheets` | Sheets (Excel-like tabs) of a project's element window: name, position, column widths (`cols_json`), `rev` raised by every change of its cells; `version` guards rename and delete. |
| `sheet_cells` | One filled cell of a sheet (`sheet_id`, `r`, `c`): text, style (fill, align, bold), an optional pasted picture (data URL), the sheet `rev` of its last change and `version` (409 when two people change the same cell). |
| `chat_messages.element`, `.image` | A markup sent from the PDF viewer (`public/pdf-overlay.js`) is a chat message on the mark with a picture of the marked area; the PDF is not changed | Users |
| `chat_messages.source` | Migration 20: where an imported message came from (`cliq:<Cliq message id>`), unique, so an import never adds a message twice; the notification feed skips messages with a source | System |
| `element_notes` | A note on an element mark of a project (element specification); stays on the mark, not sent to the chat. Only the last one; all of them, with the reasons of On hold, are in `element_note_log` (migration 38, `element-notes.mjs`), where nothing is written over and a deleted note is only marked. Comments on marks are chat messages with `chat_messages.element` set | Users |
| `mark_audit_checks`, `mark_audit_items` | Audit of marks (`mark-audit.mjs`): each check of a mark (number, PDF, when, who recorded it) and its remarks with the employee's tick (`done`) and the audit's (`ok`); closed = both. `version` guards the ticks, the number of the last check guards a new audit. Recorded with `scripts/audit.mjs` | Users |
| `revit_tasks` | Tasks for a person's own Revit (`revit-tasks.mjs`): whose (`person`), kind, mark, what Revit needs (`payload_json`), state waiting → taken → done / failed / cancelled, Revit's message. Only the owner reads and closes them | Users |
| `events` | Audit log of every change and sync | System |

Rule: Zoho data can always be re-read; user data cannot. User data is never overwritten by sync, every change goes to `events`, and the daily backup plus the pre-update copy protect it.

Schema changes are additive only, so an older version of the code still runs on a newer database (needed for rollback).

## Concurrency

Every editable record has a `version`. The browser sends the version it edited; if another window saved first, the server answers HTTP 409 and the browser reloads the latest data.

## Caching

Heavy views (portfolio calendar, Team fact) are cached by `store.rev` (changes on every write or sync) plus the Zoho settings key, and for Team also by the current day.

## Security boundaries

- Listens on `127.0.0.1` only and rejects requests whose `Host` is not `127.0.0.1:<port>`.
- State-changing requests need the per-start CSRF token and a matching `Origin`.
- Strict Content Security Policy: no inline scripts or styles.
- Zoho credentials are encrypted with Windows DPAPI in `data/*.dpapi` and are never returned by the API.

These boundaries change when the app moves to the server: see [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md).

## Tests

`tests/*.test.mjs`, run with `npm test` on SQLite and `npm run test:pg` on PostgreSQL (built-in `node:test`). The HTTP tests start a real server on a temporary database. `tests/database.test.mjs` covers migrations of old files and the SQLite → PostgreSQL copy. `npm run check` adds the syntax check, the private-file and secret scan, and the dependency audit.

## Floor plans (Plan tab)
**Status of the plates.** `plate-status.mjs` reads the newest CSV in `X_COUNT\PLATES` of the project folder (exported from Revit: MARK, Checked, Job use, Version), read only. `activeRows(code,'plates')` puts these three columns over those of the Active Plates Excel, by mark, and adds the marks only the CSV has (category *Only in Revit CSV*); `register` names the file in `plates.status`. Nothing is stored: the file is looked at each time the list is read, and every minute by an open Plates list (`GET /api/element-files/plate-status`), and parsed again when its time or size changed.

The element window's **Plan** tab shows the DXF exports of Revit plan views found in the project folder (`<project folders>\<code> <name>`, up to 5 folders deep, folders starting with `~` or `.` skipped; the list is kept 5 minutes, the last 8 plans read are kept by file and time). `dxf-plan.mjs` turns a DXF into lines by kind of layer (grid, grid bubbles, tags, structure, the rest), elements (a block that draws structure and holds no other block, or a small closed outline of loose structure lines) and texts. In the browser `public/plan-match.js` gives each element the row of the control number written next to it (else its mark), nearest first and one to one, and the sector from the control number (ZONE-LEVEL-SECTOR-NUMBER); `public/plan-view.js` draws an SVG coloured with the same status as the list rows (`rowTint`). Comments go to the chat through `/api/chat/element-comment` (or a direct chat per person tagged) and, if kept, to `plan_notes`. A closed outline is one that still has a loop when its loose ends are taken off (the pockets of a girder make three lines meet in a point); outlines Revit exported twice on one spot are one element. An outline inside a column (its section above, a corbel) shares the row of the column (`matchPlan().part`).

On the plan: the Mark list's toolbar filters (search, category, status, submittal, column filters) dim what they leave out; sector chips choose one sector or several (Ctrl / Shift + click). Tags that lie over an element or over each other are moved up or down to the nearest free line (`spreadTags`), and marks sit in a framed box with a background (`tagBox`). Clicking an element opens a card with the full control number, status, modeller (Assign… uses `/api/element-files/assign`), the mark's note (`/api/chat/element-note`, version checked) and a comment to the chat. 🏷 Labels show chosen lines (modeller, schedule date, status, submittal, note) next to the elements in view, as HTML boxes (up to 300; kept in the browser). ✎ Markup draws pen, line, arrow, box and text in plan units; sending makes a JPEG of the view (SVG → canvas, under the chat's 1 MB image limit) for the project chat or personal chats, and can keep the shapes on the plan; `cleanShapes` in `public/plan-match.js` checks them the same way in the browser and on the server.
