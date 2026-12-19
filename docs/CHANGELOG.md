# Changelog

Newest first. Each entry says what changed for users, then technical notes.

## 2026-12-19 — Production list: marks changed from a CSV by control number
- The Production list can be added as a **CSV** too (*+ Production Excel* now takes `.xlsx` and `.csv`, with commas, semicolons or tabs, saved as UTF-8 or by Excel).
- A file **without a Family column**, such as a CSV with only `CONTROL_NUMBER` and `CONTROL_MARK`, now changes only the marks. Each row finds its control number in the Active list. Family, type, sizes, weight, submittal and the other columns are kept from there. Control numbers missing from the file keep their row as it was, new ones are added at the end, and rows without a control number are left out. The result becomes Active, the file before it Outdated, and the mark history shows the changed marks as before. The events log says how many marks changed.
- A full file with a Family column replaces the list as before. Without an Active Production file, a CSV is read as it is.
- Technical: `isPartialFile` and `mergeRows` in `public/element-files.js`; the upload reads CSV with `parseCsv` (plate-status.mjs), trying UTF-8 and then Windows-1251. CSV is accepted for Production only. The original CSV is stored and can be downloaded; the merged rows are what the list shows.

## 2026-12-18 — PDF viewer: page arrows and readable file lists
- Paging is easier in the PDF viewer (Overlay PDFs and Mark up). The *Page* box at the top now has **‹ ›** arrows. A bar under the drawing has **‹ Previous · Page 2 of 7 · Next ›**. The keys ← → and Page Up / Page Down also turn the page (not while typing, and not while a markup is picked).
- The A and B lists no longer repeat the category folder (e.g. *3-Columns 48x48*). Files are grouped by stage (*Drawn / UPDATED*, *UKR Redmarks*, *In USA*…), each shows its name and date, and the stage of the chosen file is shown beside A and B. The full path is in the tooltip.
- **A** opens on the drawing printed last: the newest PDF that is not in a Redmarks folder (before, it was the oldest). B is still the newest other file, usually the latest redmarks.
- The viewer no longer hangs on *Drawing…* when the page is changed quickly. A drawing still running is stopped when another page is asked for, so drawings no longer pile up. Pages already drawn are kept, so going back to one is instant. The PDFs of the previous mark are let go when the viewer opens another.
- Technical: `fileGroups`, `stepPage` and `startFile` in `public/pdf-overlay.js`; render tasks are cancelled (`RenderingCancelledException` is not shown as an error), the last 12 drawn pages are cached, and old pdf.js documents are destroyed.

## 2026-12-18 — Elements: status and team notes beside the Production table
- The **Production** tab of the element window has two new columns on the right. **Status** is the category's status from Project overview (In progress, Checking, Checked, Hold…). It is dashed when the drawings set it, and whoever may edit the overview can change it here. **Team notes** holds the team's notes on the category as messages, each with its author and time, newest at the bottom. Type in *Add a note…* and press Enter. Only the author deletes a note.
- The status counts the whole category, not only the submittal chosen above. The single *Note* of Project overview is kept unchanged when the status is changed here.
- Technical: `categoryStatusMap` and `categoryNoteKey` in `public/project-info-data.js`. Category notes use the mark notes (`element_note_log`, `/api/chat/element-note`) under the key `category:<name>`, so there is no migration and no new route. The status is saved through `/api/project-status/category` with its version (409 on conflict).

## 2026-12-18 — Audit: Update in Revit
- Under *Plate versions ⚠* in a mark's card there is **Update in Revit**. It sends the plates to update (from the Audit, with the version in the model and the one of the plates list) to **your own Revit**: the CEG plugin takes the task, changes the plates in the open model and says whether it worked. The card follows it (*waiting*, *Revit is updating*, *updated* or *could not*), and you can cancel or send it again. The Audit clears by itself when the model is saved with the right plates.
- Needs the CEG plugin in Revit (made separately); without it the task waits an hour and then says no Revit took it. Nothing is ever written to a model by CEG One itself.
- Technical: `revit-tasks.mjs`, migration 41 (`revit_tasks`), routes `/api/revit/next|task|plates|take|done|cancel` (every role, each person only their own tasks; the plugin uses the person's Windows sign-in and the token given by `/next`). What the plugin talks to: [REVIT_PLUGIN.md](REVIT_PLUGIN.md). Tests in `tests/revit-tasks.test.mjs`.

## 2026-12-18 — PDF: control numbers with a letter in the level are found
- Control numbers such as **SUW-02A-08-01504** or **SUW-02P-08-01716** (a letter after the level) were not recognised in the PDFs, so their rows showed *Not in PDF* although the drawing lists them (in 26545: 143 rows, e.g. all of RB-3518 that are Sent to Tindall). They are found now.
- Every PDF is read once more after the update (a few minutes per project, in the background); until then a mark shows as its file names say.
- Technical: the pattern in `pdf-numbers.mjs` takes an optional letter after the level; a reader version kept in `pdf_numbers.modified` makes the PDFs read by the old pattern be read again (an older version after a rollback reads them again too). Tests in `tests/pdf-numbers.test.mjs`.

## 2026-12-18 — Audit: the plates are named in the heading of the card
- The Audit heading of a mark card now always says how its plates stand: **Plates ✓** (green) when every plate of the model is in the version of the plates list, **Plates ⚠ n** when not, grey **Plates –** when the mark has no `PLATES VERSION` file yet. Hover it for the file, its date and the list. The list of wrong plates below shows only when something is wrong.
- Technical: `platesBadge` in `public/mark-audit.js`; tests in `tests/mark-plates.test.mjs`.

## 2026-12-18 — Audit: filter by open, fixed and closed remarks
- The PDF column filter of the Mark list now has **Audit open** (a remark nobody has fixed yet, or a plate in another version), **Audit fixed** (the employee ticked Fixed, the audit has not confirmed yet) and **Audit closed** (every remark closed by the audit), beside *Plate version*. Before, *Audit open* also held the fixed remarks.
- Technical: `fixed` in `/api/element-files/audits` (`mark-audit.mjs`), `fixedCount` and `auditFilterValues` in `public/mark-audit.js`. Tests in `tests/mark-audit.test.mjs`.

## 2026-12-17 — Audit: versions of the plates in each structure
- When a production file is saved, Revit writes the plates it uses to `PLATES VERSION\<mark>.csv` beside the models (`REVIT MODEL\…PRODUCT…\<element folder>`). CEG One compares their versions with the project's **plates list**; a plate in another version is an **audit error of that structure**: ⚠ Audit in the Mark list, and in the mark's card *SIX550 is V1.1 in the model, the plates list has V1.2*.
- It closes by itself when the model is saved with the right plate (or the list changes); nobody ticks it. An open Mark list looks every minute. The PDF filter has *Plate version* for these marks.
- The `*` of reusable formwork is ignored. A plate the list does not have, or has without a version, is named in the card but is no error. Works in every project that has such files, a Production and a Plates Excel.
- Technical: `mark-plates.mjs` (read only, nothing stored), `platesUsed` in `element-files.mjs`, `plates` in `/api/element-files/audits` and `/mark-history`. Tests in `tests/mark-plates.test.mjs`.

## 2026-12-17 — Chat: the project colours in the channel list
- The **P** of each project in the channel list on the left has the same colour as the folder icon in the header of its chats. The company's **C** stays as it was.
- Technical: `projectHue` set on `.chat-gico` in `public/chat.js`, colour in `public/studio.css`.

## 2026-12-17 — Element list: Sent to Tindall
- PDFs in a **Sent to Tindall** folder of `~Production` count as **In USA** (colour, Project overview, project window, plan) in every project. Before, such a folder gave no status. Only the PDF column and its filter say *Sent to Tindall*; where the plan writes the status of a mark it says the same.
- A PDF in both In USA and Sent to Tindall shows *Sent to Tindall* and is not marked Duplicate. Job use is still further. Moving a PDF with the status switch to In USA goes to the In USA folder, never to Sent to Tindall.
- Technical: `segmentStatus`, `sentFolder` and `labelOf` in `drawings.mjs`. Tests in `tests/drawings.test.mjs`.

## 2026-12-17 — Chat: each project has its own icon colour
- The folder icon in the header of a project chat has the **colour of its project**, the same in every channel of it, so two projects open side by side are not mixed up.
- The tone says the part of the work: **Erection** light, **Production** (and the channels inside it) deep, the project's own channel in between. Works in the light, hybrid and dark themes. Direct messages, groups and the company chat stay as they were.
- Technical: `projectHue` and `chatPart` in `public/chat-colors.js`; the hue is set in code, the tones are in `public/studio.css`. Tests in `tests/chat-colors.test.mjs`.

## 2026-12-17 — Calendar: why a project is on hold
- Under the orange hold line a ⏸ label says **which HOLD it is and why**, from the day it started. Point at it for the full text, who wrote it and when; click it to open the notes.
- The project's own hold is shown once, on its first row; the hold of one package (Foundation, Masters…) on the row of that package. A hold that is over keeps only the ⏸ icon, if a reason was written.
- The reason is the note the app asks for when a status is set to HOLD. Where it was skipped, the label says *No reason written*.
- Technical: `holdReasons` in `schedule.mjs` reads these notes (`⏸ HOLD (Sub) · reason`); `holds` of `GET /api/schedule` have `field`, `label`, `reason`, `reasonBy`, `reasonAt`. Nothing new is stored. Test in `tests/schedule.test.mjs`.

## 2026-12-17 — Drawn, Checked and Submitted by PDF
- **Project overview** counts Drawn, Checked and Submitted by the PDF folders in `~Production`, not by Zoho, for every project with a Production Excel; the total is then the marks of that Excel. Zoho was often behind (26535: Zoho said 7 drawn, the folders 123). The "all projects" card and the CSV export use the same numbers.
- The project window and the element window count the same way, so the numbers agree. Before, they took whichever of Zoho and the PDF was further. The Zoho columns of the Mark list still show Zoho.
- Projects **without** a Production Excel stay on Zoho: finished ones have few PDFs left in their folders (26537 would show 4 of 70). Hover over a number to see where it comes from; add the Production Excel to switch a project to PDF.
- Checked = a PDF in UKR Redmarks or further; Submitted = in Job use. The numbers are refreshed at least every 10 minutes.
- Technical: `pdfTickets` in `public/project-info-data.js`, `pdfCounts` in `element-files.mjs` (meta `overview.pdf.<code>`), `auto.tickets.source` in `GET /api/state`. Tests in `tests/project-info.test.mjs` and `tests/element-files.test.mjs`.

## 2026-12-17 — Plates: status from the Revit CSV
- **Checked**, **Job use** and **Version** of the plates now come by themselves from the newest CSV in `X_COUNT\PLATES` of the project folder (such as `PLATES VERSION EXPORT.csv`). Export it from Revit again and it is there when the Plates tab is opened; an open Plates list shows it by itself within a minute (it waits while you type or have a small window open). Works in every project that has this folder.
- The Plates Excel gives the types; the **Qty** column is gone from the Plates tab (the Mark list keeps it). A plate the CSV does not have keeps what the Excel says. Marks that are only in the CSV are in the list too, in the category **Only in Revit CSV**, without a type.
- **Sources** names the CSV and its time, and says so when a file cannot be read (the last good one stays). The headings of these columns say *Revit CSV*.
- Technical: `plate-status.mjs`, `plates.status` in `GET /api/element-files/register`, `GET /api/element-files/plate-status` for the look every minute; read only, nothing stored. Tests in `tests/plate-status.test.mjs`.

## 2026-12-17 — Timers stop by themselves at midnight
- At midnight every timer left on, running or paused, is stopped and its time goes to the day it was started on. Before, going on with it the next day added the new hours to the old day.
- A timer that was forgotten while running counts up to midnight: put the right hours in the cell the next morning.
- Technical: `stopNight` in `timesheet.mjs`, every 15 s and at the start from `server.mjs` (if the app was off at midnight, it still counts only up to that midnight). Tests in `tests/timesheet.test.mjs`.

## 2026-12-17 — Production and Schedule Excel from Sources
- The administrator also sees **+ Production Excel** (the mark list from Revit) and **+ Schedule Excel** (the customer's dates) in the element window under **Sources**, next to **+ Plates Excel**. As everywhere, the new file becomes Active and the one before is kept as Outdated.
- Nobody else sees these two buttons, BIM Support included. Who edits projects still adds these files in the project window, as before.
- Technical: `addExcel` in `public/elements.js`, `isAdmin` from `public/app.js`; the same `POST /api/element-files/upload` as the project window. Test in `tests/element-files.test.mjs`.

## 2026-12-17 — Copy to PostgreSQL: the tables it left out
- **Fix:** `npm run copy-to-postgres` did not copy timesheets and their timers, comments on plans, projects added by hand or each person's own settings, and still said "All tables copied completely". It now copies and checks them too. Nothing changes on SQLite. A copy made before this fix is incomplete: make it again with `--replace`.
- Comments on plans keep their exact place on PostgreSQL; it rounded them before.
- Technical: `tables` and `identityTables` in `schema.mjs`; migration 40 (`plan_notes.x`, `y` as `DOUBLE PRECISION`, PostgreSQL only). A test in `tests/database.test.mjs` fails when a migration adds a table that the copy does not know.

## 2026-12-17 — BIM Support adds the Plates Excel
- Whoever has the role **BIM Support** (project chat → Members, set by the administrator) in a project sees **+ Plates Excel** in the element window under **Sources** and can add a newer Plates file there. Whoever edits projects sees it too.
- The new file becomes Active at once and the one before is kept as Outdated, as when it is added in the project window. The role gives no right to the Production or Schedule Excel, to older files or to other projects.
- Technical: `POST /api/element-files/plates-upload` (`mayAddPlates` in `server.mjs`), `projectRoles` in `chat.mjs`, `addPlates` in `GET /api/element-files/people`. Tests in `tests/element-files.test.mjs`.

## 2026-12-17 — Timesheet: several timers
- Starting a timer while another runs no longer asks you to stop it: the one before goes **on pause** by itself. You can have as many timers as you need; only one of them runs.
- The paused ones stand at the top beside the running one and on their rows, with **▶** (go on; the running one is paused) and **■** (stop; the others stay as they are).
- Each timer adds its own time, without the pauses, to the day it was first started on, as before.
- Technical: migration 39 (`timesheet_timers_aside`); `id` (the row) in `POST /api/timesheet/timer/resume` and `/timer/stop`; `others` in the timer's answer. Tests in `tests/timesheet.test.mjs`.

## 2026-12-17 — Audit on the group rows
- With the list grouped, **⚠ Audit: 3 open** now stands on the row of the mark, so its control numbers need not be opened to find it. Click it to see the remarks. The audit is of the drawing, so one audit is for all control numbers of the mark.
- A Type (or Group) row adds up its marks: **⚠ Audit: 12 open on 5 marks**. Point at it for the marks; click it to open the group.
- In the card of a mark the column of the first tick is now called **Fixed** (it was Employee).
- The control numbers under a mark no longer repeat the same ⚠. Without grouping each row has it, as before.
- Technical: `auditGroupHtml` in `public/mark-audit.js`. Tests in `tests/mark-audit.test.mjs`.

## 2026-12-17 — Notes as messages; On hold asks why
- **Hold** on a control number, a mark or a type now asks **Why is it on hold?**, as for a package in Project overview. Without a reason nothing is put on hold. The reason is kept as a note on each mark; releasing writes "▶ Off hold" by itself.
- **Notes are messages:** a new note no longer replaces the one before. The list and the plan show the last note, with a box under it for a new one. A click on the mark shows all of them, with author and time, together with its chat messages.
- A note stays on the mark and is not sent to the chat; "Send to chat" in the card does that. You can delete your own note (×); the reasons of On hold stay.
- The notes written before are kept as the first message.
- Technical: `element-notes.mjs`, migration 38 (`element_note_log`; `element_notes` keeps the last note, so an older version still reads it), `note` and `mark` in `POST /api/element-files/hold`, `POST /api/chat/element-note-delete`.

## 2026-12-16 — Audit of marks
- **⚠ Audit: 3 open** beside the PDF status of a mark in the Mark list and Plates: an audit of its drawing left remarks that are not closed. Click it, or the mark, to see them. Filter the PDF column by "Audit open" for all such marks.
- The card of a mark now has three columns: **Status** (as before), **Audit** and **Messages and notes**.
- Each remark has two ticks. The **Employee** ticks what is fixed, or chooses "Not a mistake…" and writes why. The next **Audit** confirms it. Only both ticks close a remark; one that is still there comes back as "Returned" with the employee's tick taken off.
- Messages and notes are the ones the list already has: a message goes to the project chat, the note stays on the mark. Both can be written in the card.
- The audit does not change the status of the mark, the planning or the PDFs. An Admin records it with `scripts/audit.mjs`; everyone who sees the project may tick.
- Technical: `mark-audit.mjs`, `public/mark-audit.js`, migration 37 (`mark_audit_checks`, `mark_audit_items`), `GET /api/element-files/audits`, `POST …/audit-tick`, `POST …/audit-record`. Tests in `tests/mark-audit.test.mjs`.

## 2026-12-16 — Open in a new window
- **⧉** at the top of every page, in the project window and in the element window opens what you see in a window of its own, for example the Plan on one screen and Chat on the other.
- The same with **Ctrl + click** or the middle mouse button on the left bar, your pinned tabs too.
- The project or the tab fills its window and stays there after a reload. Pop-up notifications come only in the first window while it is open.
- If nothing opens, the browser blocked it: allow pop-ups for CEG One.
- Technical: `public/new-window.js`; addresses `?tab=`, `?open=<code>&view=<tab>&cat=<category>`, `w=1`. Tests in `tests/new-window.test.mjs`.

## 2026-12-16 — Activity: the name is who saved the file
- **Fix:** Saved · Drawn showed whoever had the most Zoho hours on the mark, so a drawing updated by OBS (RW-107) stood under another name. It now shows who saved that PDF (the Windows owner of the file). Zoho is used only when the folder does not tell.
- Drawings already in the list are corrected too, where the same file is still in the folders.
- If someone saves over a colleague's PDF without deleting it, Windows keeps the first name, and so does Activity.
- Technical: migration 36 (`drawing_events.saved_by`), `elementFiles.savers`, `nameSavers` in `activity.mjs`. Timesheet rows already went by the file's owner and are unchanged.

## 2026-12-16 — Drawings: Masters folders are left out
- Folders with "Masters" in their name (3-Columns_MASTERS, 2-Beams_MASTERS) are skipped in every project, like Void: their PDFs no longer count for the status, File location, Overlay, Activity or Duplicate.
- Technical: `folderStatus` in `drawings.mjs`.

## 2026-12-16 — Mark list: PDF status by control number (26545 only, for now)
- For 26545 Samsung FAB1 Extension the app reads the control numbers written in each drawing PDF (PIDS in the title block). Before, the file name alone decided, so every control number of C52-5500 showed "In USA" although its PDF covers seven.
- The PDF column, the row colour, File location and the Plan now go by control number. A number its mark's PDFs do not list shows **Not in PDF**; grouped by mark the status says how many have it ("In USA 6 of 18").
- **⚠ In PDF of C52-5500**: the newest PDF of another mark lists this number, while the Excel gives it to this mark. Filter the PDF column by "In PDF of another mark" to see them all.
- A mark whose PDFs list no numbers stays as before, by file name. Categories, Tickets, Timesheet and Activity still count whole marks.
- The PDFs are only read. The first reading takes a few minutes in the background; then only new and changed files are read.
- Technical: `pdf-numbers.mjs` (PDF.js text in a worker thread), `statusByNumber` in `drawings.mjs`, migration 35 `pdf_numbers`, `numberProjects` in `server.mjs`.

## 2026-12-16 — Own e-mail, start date with CEG, anniversaries
- Everyone can add their own e-mail: profile menu under your name → **My e-mail, birthday & time off**. It stays after the next sign-in; the administrator sees it in Users & access.
- The administrator sets the day a person started with CEG: Team → Month → **Birthdays and start dates…** (all people in one list), or a click on a name. Others only see it.
- Team → Month shows the anniversary (🎉 5 years · name) on its day and in "Coming up", from the first full year.
- Technical: migration 34 (`people.own_email`, `team_people.start_date`), `POST /api/profile/email`, `POST /api/team/start` (Admin).

## 2026-12-16 — Office hours: every Zoho project
- The chart now counts the hours of all Zoho projects, also those CEG One does not follow (JFK GTC Airport, MDC02, MDC03, ECU Brody…) and archived ones, from 1 January of last year. Before, about 780 hours of 2026 and 14,000 of 2025 were missing. These projects do not appear anywhere else in the app.
- Point at "Other projects" beside the chart to see which they are, with their hours.
- They are read from Zoho with the next update; the first reading takes a few minutes longer.
- Technical: `Zoho.syncOther`, `store.commitOther`/`otherState`, records code `OTHER`, meta `other.sync`; everything once a week and when the followed projects change, otherwise the last 45 days. Read only.

## 2026-12-16 — Office hours: who counts in Capacity
- The Capacity line counts a person also in a week without any log (not logged yet, or a missed week): between two logs up to 5 weeks apart, and until today when the last log is at most 30 days old. Before, the line dropped in the latest weeks only because some had not logged yet.
- The accountant (accounting tasks and no project hours) is no longer in Capacity. Their hours stay in Others and time off.
- Technical: `staffWeeks()` in `public/office-hours.js`; test in `tests/office-hours.test.mjs`.

## 2026-12-16 — Activity: what yesterday added
- New drawings, Updated and Checked · UKR show next to the total how many were added the day before ("+12 yesterday"), for the chosen project, construction and New / Updated filter. It is the calendar day in Kyiv time, whatever period is shown.
- Technical: `groupActivity({yesterday})` returns `before` in `public/news.js`; the tab asks for at least 2 days.

## 2026-12-15 — Element list: Mix Design from the customer's schedule
- When the Schedule Excel (Samsung "Shop Card Schedule by PID") has a **Mix Design** column, the element list shows it beside Location and Product Code, marked *Customer*: filter, sort and group by it like any column. It can also be chosen in **Fill from Production**. A grouped mark lists its different mixes.
- A schedule without that column looks as before. To see the mixes, add the new Schedule Excel to the project; the dates stay the same.
- Technical: `mixDesign` in `scheduleExtraFields` (`public/element-files.js`); test in `tests/element-files.test.mjs`.

## 2026-12-15 — Plan: beams and girders that could not be chosen
- On the floor plans many elements of the list opened "Not in the list", had no colour or could not be clicked. Four causes, all fixed:
  - Revit exported some outlines twice, one on the other (RB-3020 on LEVEL 04 of 26545): the mark went to the lower one, the click to the empty one on top. They are one element now.
  - Girders with pockets (RG, RLB) were only lines: now they are elements, with their mark, colour and card.
  - Their tags went to column sections nearby, so some columns showed a girder. The sections drawn inside a column now open the column.
  - A mark written with its control number could also give a second, untagged element the number of another sector. It no longer does.
- What has no tag on the plan view itself still opens "Not in the list": it needs a tag in Revit and a new export.
- Technical: `onePerBox()` and the closed-outline rule of `outlines()` in `dxf-plan.mjs`; `matchPlan()` returns `part`; tests in `tests/dxf-plan.test.mjs`.

## 2026-12-14 — Claude Code agent: precast engineer
- For development only, nothing changes in the app: a Claude Code subagent `precast-engineer` answers precast questions (elements, marks and control numbers, the ~Production stages, PCI/ACI references), checks mark lists and drawings, and judges CEG One features as a practitioner. It only reads and advises; it never touches `data/`, the Z: drive or Zoho.
- Technical: `.claude/agents/precast-engineer.md`.

## 2026-12-14 — Element list: the path of a mark
- A click on a mark in the element list opens its card: the path from bottom to top — Drawn, Checked, Updated, In USA, Redmarks USA, Updated, Job use, Revision — each step with who, the date and the file, newest on top; on top the hours, the number of updates and revisions and the days from Drawn to Job use.
- For the administrator each step also shows the hours of the timesheet spent on it (Drawing on Drawn, Check on Checked, each Update or Revision on the nearest step, with who it came through); others see the steps without hours, as in Timesheet › Projects.
- Dates come from the PDF folders and Activity, which watches Drawn and UKR since 11 Dec 2026: earlier steps are dated by the file in the folder.
- Technical: `public/mark-history.js` (`markHistory()`, `markCardHtml()`), `GET /api/element-files/mark-history?code=&mark=`; tests in `tests/mark-history.test.mjs`.

## 2026-12-14 — Timesheet: checks of plates are Check, not Drawing
- In ~Plates a file in a Redmarks folder (UKR Redmarks…) or with the checker's initials at the end of its name (SPP412-ovv.pdf) now gives the checker a **Check** row on Plates; before it gave a Drawing row as if it were a new plate.
- A drawn plate PDF changed within a day of such a check (the checker marked it up in place) is that check too: Windows keeps the first saver as the file's owner, so it no longer gives the drafter an Update row.
- Technical: `plateChecks()` in `activity.mjs`; the event is `checked` with the checker's initials.

## 2026-12-14 — ~Plates and REVIT_Assemblies watched in every project
- The ~Plates and REVIT MODEL\REVIT_Assemblies folders are now looked at in every project of CEG One, also those without a Production Excel (for example a project only in Erection), so their Plates and Revit support rows come everywhere. The drawing PDFs are still followed only where there is a Production Excel. As before, the first look at a project's folder only remembers the files already there.

## 2026-12-14 — Timesheet: Revit support from REVIT_Assemblies
- Any file that appears or is saved again in a project's REVIT MODEL\REVIT_Assemblies folder (the Revit assembly families, their backups too) gives whoever saved it (the Windows owner) a row **Erection · Details · Revit support** in the week it was saved, marked «auto», without hours: they type them. One row per person and week.
- The files already in the folder are not counted: the first look only remembers them. They also appear in Activity (category Revit assemblies).
- Technical: `elementFiles.assemblyFolder()`; Activity's watched folders (`WATCHED` in `activity.mjs`: plates and assemblies), `drawing_seen` rows `assemblies:<path>`, meta `activity.assemblies.<code>`.

## 2026-12-14 — Timesheet: hours on Plates from the plates folder
- Any file that appears in a project's ~Production\~Plates folder (or is saved again there) now gives whoever saved it (the Windows owner of the file) a Drawing row on **Plates** in the week it was saved, marked «auto», without hours: they type them. A changed file gives an Update row. One row per person and week, however many plates.
- The plates already in the folder are not counted: the first look only remembers them. Plate files also appear in Activity (category Plates).
- Technical: `elementFiles.plateFolder()`, `drawing_seen` rows `plates:<path>`, meta `activity.plates.<code>`; events carry `plate` and `savedBy` to `timesheet.autoFromDrawings()`.

## 2026-12-14 — Timesheet: weekends stand apart
- Saturday and Sunday have a soft grey-blue background down the week (heading, day cells, day total) and in Team, so the working days are easy to tell from the weekend.

## 2026-12-14 — Timesheet: Erection categories when the marks do not load
- ＋ Add work offered no category at all when the marks of a project could not be read (for example while CEG One was restarting for an update), so nothing could be added ("Choose a category"). The Erection categories and Plates need no marks and are now always offered, with a note to choose the project again for the marks.

## 2026-12-14 — Timesheet: pause the timer
- The timer has **⏸ Pause** (in the chip at the top and on the row) and **▶ Go on**. The paused time is not counted; Stop adds what ran, all runs together, to the day the timer was first started. A paused timer is amber, without the pulse, also on the Timesheet button of the left bar. Pause and go on are in the events log.
- Technical: migration 33 adds `run_at`, `paused_at` and `banked_ms` to `timesheet_timers`; `POST /api/timesheet/timer/pause` and `/timer/resume`.

## 2026-12-14 — Timesheet: a Drawing row when a mark is assigned
- When someone is chosen as **Modeller** of a mark in the element list, that person gets a Drawing row for the mark in the week it was assigned, marked «assigned», with no hours: they type them. One row per mark, however many control numbers it has. Plates (marks of the Plates Excel) give one Drawing row on **Plates**, without marks, however many plates are assigned; it goes (if it has no hours) only when the person has no plate of the project left.
- When the mark is given to someone else (and the person has none of its control numbers left), their «assigned» rows that still have no hours go away; rows with hours stay. Every addition and removal is in the events log.
- Rows from the drawing PDFs go on as before: a PDF saved in a later week adds a Drawing row in that week; a PDF saved in the week of the assignment turns the «assigned» row into «auto» (hours kept), and such a row is not removed when the mark is given to someone else.
- Technical: `timesheet.autoFromAssignment()` (origin `assigned`), called after `POST /api/element-files/assign`; tests in `tests/timesheet.test.mjs`.

## 2026-12-13 — Calendar: Office hours of the year by week
- A new **Office hours** button in the Calendar header opens the year by week: every project's logged hours stacked (the 12 biggest of the year in their own colours, the rest together), with the internal hours on top in grey — Others · education · admin, then Vacation · sick · time off — and a dashed capacity line (everyone who logged an hour that week × 40 h).
- Beside the chart the projects are listed one under another with their hours of the year; click one to hide or show it. Hover a week for its hours, people and % of capacity. Choose another year at the top.
- The grey hours come from the Zoho project CEG-UKRAINE, which the Zoho update now also reads (read only, from 1 January of last year). Vacation, sick and time off are told apart by the task name. They appear after the first Zoho update of this version.
- Technical: `public/office-hours.js` (`officeHours`, `officeKind`, `yearWeeks`), `public/office-hours-view.js`; `Zoho.syncOffice` and `Zoho.logsBetween` in `zoho.mjs`; `store.commitOffice`/`officeState` keep the logs under records code `OFFICE` (no notes) and `meta` `office.sync`; `GET /api/schedule/office-hours?year=` (Calendar schedule tab), cached until the data changes. Config `officeProject` (default CEG-UKRAINE, '' to switch off) and `officeLogStartDate`. No schema change.

## 2026-12-13 — Element Excel files: the category is the first column
- The category of a row in a Production or Plates Excel is now always the first column, whatever its heading (CODE, FAMILY, NAME…), since each file names it differently. Only when the first column is a known one (MARK, CONTROL NO…) is a FAMILY / NAME / CATEGORY / TYPE / GROUP column used, as before.
- Files already loaded are read again once from their stored originals on the first start of this version, so their categories follow the new rule too (each changed file is logged in Activity). Manual data is not touched.

## 2026-12-13 — Calendar schedule: On hold lines, green hours, compact rows
- When a project or a section goes on hold, the calendar draws an orange vertical line on that day and an orange line along the row until it comes back; while it is still on hold the line is dashed and runs to today. Blocked is red. Hovering shows the dates.
- Logged hours are green and keep that colour during a hold (the hold has its own line). The legend has On hold.
- Rows are about half as tall (name, status and hours on one line; smaller project headers), so about twice as many projects fit in the window.
- The header is one line: view, project, team and status, then zoom, Today, dates and Expand. The totals line and the Zoho connection banner are not shown on the calendar (the Zoho badge in the top bar stays). The orange start line is 1 px.
- The header fits one line from about 1700 px wide: smaller controls, ⤢ alone for Expand, the legend moved into the calendar's corner.
- Projects can be sorted (All projects view), in four groups: Project (newest, number, name, team Revit then Tekla), Status (problems first, longest on hold, Erection status, Production status), Dates (finishing first by the forecast finish else the last work, started first, next submission not yet made, forecast start, latest work) and Hours (most hours, most hours in the last 4 weeks, most Erection hours, most Production hours). ⇅ turns any order round. The choice is remembered in this browser.
- The last note in a project's band shows its date (day, month, year) before the text; the time on hover.
- The filters (project, team, statuses, Details, zoom, the calendar's dates and the sort direction) are remembered in this browser, so they no longer reset after a reload.
- Project details: each section shows its drawings by the PDF folders ("67/68 drawn · PDF": marks of the Zoho list whose PDF is in Drawn or a later folder) instead of the closed Zoho tasks; without a project folder it shows the tasks as before.
- Easier scrolling: drag an empty part of the calendar to move it (up and down through the projects, left and right through the dates); Shift + mouse wheel or a sideways swipe moves the dates a week at a time; Ctrl + wheel zooms in and out.
- A This year button shows 1 January to 31 December of the current year.
- Sections marked Not in scope are not shown in the calendar (change the status in Project overview to bring one back).
- A project's header is dark only over its name; across the dates it is a light band under a dark separator line, so it no longer cuts through the timeline.
- Logged hours are drawn as one green column per day, as tall as that day's hours (8 h is low, 30 h and more is full height), so busy weeks stand out. Hover a column for the date and hours. The legend says "Hours a day".
- Technical: `GET /api/elements?pdf=1` adds each mark's furthest PDF folder (the ~Production scan, cached a minute, read only); `pdfProgress` in `public/schedule-data.js`; `sortProjectCodes` and `calendarSorts` in `public/schedule-data.js`; `holdSpans` in `public/schedule-data.js` turns the hold periods of a row into view-clipped spans, shown once when the project and the section give the same period.

## 2026-12-13 — Vacation, Sick and Time off with the Team calendar
- Hours typed in Vacation, Sick or Time off appear in the Team calendar as Vacation, Sick leave or Day off (note "From the timesheet"); neighbouring days are one period, over weekends and holidays. Clearing the hours takes the day out again.
- Time off entered in the Team calendar fills 8:00 on its working days in the person's timesheet, once: a day cleared afterwards stays cleared.
- Hand entries in the calendar are never rewritten; days they cover get no copy. A period from the timesheet that is edited in the calendar becomes a hand entry.
- The person is found in the Team by the same name, else by code (OPB is Polina Bilous) when only one Team name has it; when the codes differ, the administrator writes the pair in Timesheet › ⚙ Settings › Same person in the Team calendar (for example OTM = OVP); someone with no match gets no calendar link. Technical: migration 32 adds `team_timeoff.origin`.

## 2026-12-13 — Timesheet › Projects: filters
- Timesheet › Projects has the filters of Project overview in its header: search, team (Revit / Tekla), status (one or several) and sort, with Clear filters and the number of projects. They are remembered in this browser.

## 2026-12-13 — Timesheet: Erection as in Zoho
- ＋ Add work › Erection follows Zoho's erection task lists (as in 26520 Live Casino PG): categories Foundation, Horizontal framing, Vertical framing, Stair framing and Details (instead of Plans, Elevations, Plans-details, Foundations-details), and works of its own: Modelling, Annotation, Revit support, Check, Update, Revision and Coordination.
- Names are written as people read them, not in capitals (Horizontal Framing, 52X52 Column, Revit support), in the picker, the week, the month and the project sheet. The picker has a new look: the stage is a two-colour switch (Erection orange, Production blue), works, categories and sources are rounded chips with one clear filled state for the chosen one. Production keeps Drawing, Check, Update, Revision, Create/ settings Revit files and Coordination.
- **Hours on the category itself**: the category line of the week has its own day cells and ▶ timer, for time that belongs to the whole category rather than one mark (a row without a mark); the marks keep their own hours. Nothing is spread over the marks.
- **＋ category** on the Erection and Production lines of a project in the week opens ＋ Add work for that project with the stage already chosen.
- Erection in the week is grouped: each category (Horizontal Framing…) is a line, its works (Modelling, Annotation…) under it, in Zoho's order.
- **Reminder**: when the last working day (holidays skipped) has less than 7:00 (work, vacation, sick, time off and others together), the Timesheet tab shows it with a link to that week, and a pop-up comes once a day. Only for people who keep a timesheet.
- **Timesheet › Projects** (administrator): the project sheet is now also in the Timesheet tab, with a new look — figure cards (marks, drawn and checked with their share, hours, updates and revisions), Erection and Production bands with their hours, a count on each category.
- In the sheet each mark shows everyone who logged hours on it, with the work and hours (two people on one mark: both); the same on category lines without marks — each person with their own hours. A click on a mark (or a category line) opens its history: the hours of each day — who, which work, what it came through — and every change typed, with the time.
- Technical: `GET /api/timesheet/history` (administrator), `remind` in `GET /api/timesheet/timer`; notices of kind `timesheet` open the Timesheet tab.

## 2026-12-12 — Timesheet tab (trial)
- **Timesheet** in the left bar, open for everyone: each person keeps their own week. ＋ Add work: project, category (the categories of the project's Production Excel, plus Erection plans, elevations…), work (Drawing, Check, Update, Revision, Create/ settings Revit files) and marks; then hours are typed straight into the day cells (1:30 or 1.5) and saved at once. ＋ mark next to a category adds more marks to it; Copy last week brings last week's rows without their hours. Vacation and Others are in every week.
- The project list of ＋ Add work shows your projects — those whose chat you are in — by number; All projects shows the rest too (everyone sees all projects while they are in no project chat).
- **Coordination** is a work of its own, in Production and in Erection: it is written on a category (for example 52X52 COLUMN or Erection plans), never on single marks — one row for the category.
- **Update and Revision** ask who the change came through (Client, PM, PE, CEG UKR, A/E/GC) and why, so we can see what causes rework.
- Production and Erection are separate: the picker starts with the stage (Production: the categories of the Production Excel and Plates, with marks; Erection: plans, elevations, details, one row per category), and the week shows them under their own headings.
- The marks of a category stand in a column on the right that scrolls: it opens on your own marks (Mine: where you are Modeller, whose drawn PDF you saved — the Windows owner of the file — or that you checked — your initials in the PDF name; the reason is shown next to the mark), finds a number, several numbers or a range (5570-5575), filters Not finished / No PDF yet / All with counts, and can tick all found marks.
- **Vacation, Sick and Time off** are three separate rows in every week and in the Excel export.
- ＋ Add work opens as a panel on the right of the week, beside the hours, and stays open after adding (× Close folds it); Month shows only the month's table.
- A wrong work can be changed: click the work's tag (Drawing, Update…) and choose another; the hours stay, a row that already has that work takes them, and the events log records the change.
- **Settings** (administrator): the time log period like Zoho's "Log past time" — hours only for today and the N days before (older days are read only); optionally also for changing hours already logged; excluded people are not limited. Kept in `meta` (`timesheet.period`), checked on the server, every change in the events log.
- **Rows from the drawing PDFs** (auto): when Activity finds a new PDF of a mark, the person who saved it (the Windows owner of the file) gets a Drawing row for that mark in the week it was saved; a PDF in UKR Redmarks gives the checker of its name (_OVP) a Check row; a replaced PDF gives an Update row, where the person chooses what it came through (Came through?). No hours are added: the person types them. Such rows carry the mark «auto».
- Project overview: the All columns and Portfolio views are gone (they repeated Overview); the views are Overview, Timesheet and Production tables.
- **Project overview › Timesheet** (administrator) replaces Production & hours: a tab per project of the overview; its summary sheet shows every mark by category with its PDF status, who drew it (the owner of its PDF, else the most Drawing hours), who checked it (the initials in the PDF name, else the most Check hours) and the hours of each work from everyone's timesheet; Erection and Coordination as lines of their own; marks with hours but no PDF yet are «in work»; what updates and revisions came through. Compact: one line per category (marks, a bar of drawn and checked, hours of each work); a click opens all its marks, those without a PDF or hours too; Open all / Fold all.
- The heading line of a category · work in your week has no sums (hours are added up only in the reports); each mark keeps its own total and the day total stays at the bottom.
- Erection comes before Production (week, month and the project sheet). A click on a category · work line folds or opens its marks (kept in the browser); a folded line says how many marks it has and how many have hours.
- **Week and Month**: Month shows the hours of a month by its weeks, every mark under its category · work like the week (Group: one line per category · work with its count of marks) (only the days of that month), for you and, for the administrator, for everyone; a week heading opens that week. Export Excel exports the week or the month that is open.
- **Timer**: ▶ on a row of this week starts it; it runs on the server, so it goes on with the tab or the browser closed, and a red dot on the Timesheet button shows it from any tab. Only one timer at a time. ■ Stop adds the time to the day it was started on.
- Production and Erection have their own colour (blue and orange band and heading); the work stands as a coloured tag next to the construction's name.
- **Team** (administrator): everyone's week with each day's hours (green 7 h and more, amber less, red none), what the hours went on, and a click unfolds a person's projects, categories, work and marks; below, update and revision hours by who they came through, and who has no hours.
- **Export Excel** in the agreed order: people by code (O + first letters of first and last name: OAL, OMB…), projects by number with the `CEG-TX-` prefix, the rows of a project in the order added (marks of one category and work add up), then Vacation, Others and `Total hours for …`.
- Hours are kept in CEG One only; nothing is written to Zoho.
- Technical: migration 29 `timesheet_rows`, migration 30 `timesheet_timers`, migration 31 `timesheet_rows.origin`; `timesheet.mjs`; rules and export order in `public/timesheet.js`; UI `public/timesheet-panel.js`; `/api/timesheet*` (own rows for every role, `/team` and `?all=1` export for the administrator); `writeWorkbook()` in `xlsx.mjs` writes the .xlsx with Node's zlib. Tests in `tests/timesheet.test.mjs`.

## 2026-12-12 — Production tables in Project overview
- **Project overview › Production tables** (a new view next to Production & hours): every project with a Production Excel is a tab in one row; the chosen project's Production table opens right on the page, with its submittals, and the window's own tabs (Plates, Mark list, Plan, sheets) work there too, without opening the project.
- The tabs follow the overview's search, team and status filter. The project you chose last is kept for you and comes back next time.
- Technical: `public/production-tables.js` (`tablesProjects`, `chosenTab`); `createElementDialog({host})` in `public/elements.js` places the same element window in a page (`[data-el-*]` parts, never opens the dialog); `productionCodes()` in `element-files.mjs` and `GET /api/element-files/production-codes`; the `productionTab` setting in `prefs.mjs`. Tests in `tests/production-tables.test.mjs`.

## 2026-12-12 — Add a project that is not in Zoho
- **＋ Project** (Project overview, next to Print / PDF): add a project by its five-digit number, name, client and team when it is not in Zoho Projects yet. It shows in Project overview, Team, Calendar, Chat and the element window (Production Excel, PDFs, Plan) like any other, with a small **MANUAL** badge under its name.
- Click **MANUAL** to change the name, client or team, or to remove the project from the list; its fields, notes, Team planning and files are kept and come back if the number is added again.
- When the same number appears in Zoho later, the Zoho project takes its place (Zoho's name and client, Zoho hours and tickets); what was added by hand is kept but no longer shown. A number already in Zoho cannot be added.
- **From the projects folder:** the window first lists the project folders on the server (the project folders set in Zoho connection › Project folders, by default `Z:\01) Projects in Progress`) that are not in the list yet; choosing one fills in its number and name. They can still be typed by hand.
- **Modeller list = the project chat:** when assigning a modeller in the Mark list or Plates, only the people of that project's chat are listed (set in Chat › members). While a project chat has no members, everyone is listed, with a note.
- Planners and admins only (a change of Project overview: closed for view-only); every addition, change and removal is in the Activity log.
- Technical: table `manual_projects` (migration 28), `manual-projects.mjs`, `public/manual-project.js` (shared check), `public/manual-project-dialog.js`; `store.catalog(mode,{withManual})` and `store.catalogData()` (client, `manualProject`) in `store.mjs`; the Zoho sync in `zoho.mjs` asks for Zoho's projects only; routes `POST /api/projects/manual`, `/update`, `/archive` (version, 409). Folders: `projectFolderList()` in `element-files.mjs` (read only), `GET /api/projects/folders`. Modeller list: `chat.projectMembers(code)`, `GET /api/element-files/people`. Tests in `tests/chat-members.test.mjs` too. Tests in `tests/manual-projects.test.mjs`.

## 2026-12-12 — Chosen submittals are remembered; status buttons stay in Expand table
- **Submittals:** the submittals you choose above the Production table and the Mark list (FAB SUB#1, SUE SUB#3…) are kept for you, per project, and come back when you open the project again, on any computer. A submittal no longer in the Production Excel is dropped; **All submittals** clears the choice.
- **Project overview, Expand table:** the "Projects by status" buttons no longer disappear in Expand table mode; they stay as one low row above the table (the other cards are still hidden). The status filter itself was already kept for each person.
- Technical: `submittals` (`{code: [values]}`) in your `elementList` setting, checked by `cleanElementView` in `public/element-columns.js`; `keepSubmittal` and the restore in `public/elements.js`; `.table-focus #kpis` rules in `public/style.css`. Tests in `tests/prefs.test.mjs`.

## 2026-12-12 — Pinned tabs in the left bar
- **Pin a tab:** in a project's element window, the **Pin** button (right of ＋ Sheet) puts the tab you are looking at — Mark list, Production, Plates, Plan or a sheet — into the left bar as a small button with the project number and the tab's icon (hover shows "26545 · Mark list"). One click opens the project straight on that tab, from any page, Chat included. Click **Pinned** to unpin.
- Pins are your own: nobody else sees them; they follow you to any computer. Drag a pin up or down to change the order; right-click it to unpin. At most 12. A pin of a project you can no longer see is not shown; a pinned sheet that was deleted opens the Mark list.
- Technical: `public/pins.js` (`cleanPins`, `togglePin`, `movePin`, `visiblePins`, `pinLabel`), `public/pin-rail.js` (the buttons under Team, `#navPins`), the `pins` setting in `prefs.mjs` (checked on save), `open(…, {tab})` and `#registerPin` in `public/elements.js`, both modules served by `server.mjs`. No migration (the `user_prefs` table). Tests in `tests/pins.test.mjs`.

## 2026-12-11 — Plan: small sector numbers, labels that stay by their element
- **Sectors:** a sector's number is now small and sits above the top-left corner of its dashed box; a long sector (such as 09) used to get a number as big as the screen, drawn over the elements.
- **Labels** (modeller, date, status…) always touch their element: right of it, else left, below or above, wherever they cover no mark frame or other label. Before, a label that met frames was pushed down step by step and could end up far below the plan. While the plan moves or zooms the labels are hidden and come back when it stops, so they no longer jump behind the drawing.
- Technical: `public/plan-view.js` (`sectorBox`, `labelSpot`, `.plan-labels.moving`), `public/style.css`. Tests in `tests/dxf-plan.test.mjs`.

## 2026-12-11 — Modeller from the PDF when nobody was assigned
- **Modeller column:** where nobody was assigned, the list now shows who saved the mark's drawn PDF, in a dashed chip marked **PDF** (the Windows account that owns the file on the projects share: the modeller who printed it). Checker copies (UKR Redmarks, Redmarks, `_OOZ`) are not used; a folder without a stage such as "Sent to Tindall" only when there is nothing else. It is only shown: nothing is assigned, it is not in Tickets and nobody gets a message. **Assign…** still sets the modeller, and an assigned one always wins. The Modeller filter and the plan labels show it too.
- If a PDF was copied (not moved) into the folder by someone else, that person is shown.
- Technical: new `pdf-owners.mjs` (owners through one PowerShell process, remembered by path and time; a first read waits at most 4 s and finishes in the background), `drawnFile` in `drawings.mjs`, `drawnBy` on each PDF in `element-files.mjs` `register`, `people.byAccount`, `modellersWithPdf` in `public/element-columns.js`, `.modeller-cell.from-pdf`. Tests in `tests/pdf-owners.test.mjs`.

## 2026-12-11 — OVV checked is ticked per control number
- **OVV checked:** a tick in the Mark list now marks only its own row (control number); before, it ticked every row of the same mark. Ticks set earlier on a whole mark still show on its rows until a row is ticked or cleared on its own. In a list grouped by mark, the tick of a mark row sets all of its control numbers.
- Technical: `public/elements.js` (`ovvOf`, `ovvOn`, per-row `tickHtml`, sent through `/api/element-files/flags` with the row's keys, like On hold). Tests in `tests/element-files.test.mjs`.

## 2026-12-11 — Activity log no longer quotes chat messages
- **Privacy:** pinning a message or creating a task with Task@ used to write the first 80 characters of the message to the Activity log, which everyone with the Activity tab can read, so part of a direct message could be seen by others. The log now says only who did it and where ("a direct message", "a private conversation" or the channel name), never the text.
- Technical: `chat.mjs` `logWhere(c)` used by the pin and task log lines. Test in `tests/chat-messenger.test.mjs`.

## 2026-12-11 — Plan: element card, labels, markups, list filters, several sectors
- **Clearer marks:** marks and control numbers on the plan sit in a framed box with a background, control numbers are shown by default, and tags that lay over a column, a beam or each other are moved above or below it (marks above, control numbers below).
- **Element card:** a click on an element shows its full control number, status, modeller with **Assign…**, the mark's **note** (Enter saves it) and **💬 Comment to chat**.
- **🏷 Labels:** a small list of lines to show next to each element when zoomed in, as small chips (the modeller in the list's lavender, On hold red): modeller, the schedule date (e.g. from the factory schedule), status, submittal, note. Your choice is kept in this browser.
- **✎ Markup:** draw on the plan (pen, line, arrow, box, text, colour, thickness, undo). **Send…** posts a picture of the view with your marks to the project chat or personally to the people tagged, and can keep the marks on the plan.
- **Filters:** the Mark list's search, category, status, submittal and column filters now work on the Plan too (what they leave out is dimmed). **Several sectors** at once: Ctrl / Shift + click on the chips.
- **Comments:** @ to tag people now works in the plan's comment box; a comment pin shows its text in the bubble.
- Technical: `public/plan-view.js` (`spreadTags`, `shapeSvg`, labels, card, markup, snapshot), `public/plan-match.js` (`cleanShapes`), `public/elements.js` (toolbar on the Plan, card actions, label fields), `element-files.mjs` (`shapes` on plan notes), `schema.mjs` migration 27 `plan-note-shapes` (additive column), `public/style.css`. Tests in `tests/dxf-plan.test.mjs`.

## 2026-12-11 — no red numbers on a project's Tasks and Issues
- In the chat list a project's **Tasks** and **Issues** no longer show a red number: it is the count of open tasks and issues, not new messages, and looked like a notification. The count is in the hint (hover).
- Technical: `public/chat.js` (project rows). Test in `tests/element-window.test.mjs`.

## 2026-12-11 — Plan tab: floor plans coloured by status, by sector, with comments (prototype)
- The element window has a new **Plan** tab when the project folder has floor plans exported from Revit as **DXF** (one file per level, e.g. "… - PLAN LEVEL 02A.dxf"). Grids with their names, the structure, and every element (column, double tee…) filled with its status in the list: Drawn, UKR checked, In USA, Job use, On hold, no status. Search a mark or control number; click an element for its card and **Show in Mark list**.
- **Sectors:** a row of sector chips (06 SUW … 72 SUE) taken from the control numbers (SUW-01-**06**-0133); each shows a bar of its statuses. Choosing one zooms to it and dims the rest; the sector outlines can be hidden.
- **Zoom in %:** 100% is the whole plan; the wheel zooms by 10%, Shift + wheel by 1%; − / + and a box to type the zoom.
- **Comments on the plan:** 💬 Comment, click a point or an element, write with @people, and send it either to the **project chat** (Tickets → the element's channel, as comments on marks) or **personally** to each person tagged. **Keep on the plan after sending** leaves a 💬 pin there for everyone; anyone can take a pin off (the chat message stays).
- Marks renamed in the Excel need no new export: an element is found by the control number next to it, and its mark is taken from the Excel.
- Technical: `dxf-plan.mjs` reads DXF (blocks with position, rotation, scale; loose closed outlines become elements; read only, nothing outside the project folder; folders starting with ~ are not searched); `public/plan-match.js` pairs tags with elements (nearest first, one to one) and finds the sectors; `public/plan-view.js` draws the SVG. `GET /api/element-files/plans`, `/plan`, `/plan-notes`; `POST /api/element-files/plan-note`, `/plan-note-remove` (every role, like the chat; logged; `version` → 409). Migration 26 adds `plan_notes`. Tests in `tests/dxf-plan.test.mjs`.

## 2026-12-11 — Sources re-reads the PDF folders
- Pressing **ⓘ Sources** in the element window now also reads the project's PDF folders again, so a PDF moved on the share (Drawn → In USA…) shows its new status without closing and reopening the window. The button dims while it reads.
- Technical: `GET /api/element-files/register?fresh=1` skips the one-minute scan cache (a fresh scan at most every 2 s, to spare the share). Still read only. Test in `tests/element-files.test.mjs`.

## 2026-12-11 — USA checked, and the row colour follows the PDF column
- **USA checked:** a PDF in *In USA* whose element Zoho marks Checked USA (not yet Job use) now shows **USA checked** in the PDF column, between In USA and Job use. Its row keeps the In USA colour; only its chip is a deeper green-teal. It can be filtered like the other statuses.
- The row colour now follows the PDF column (the folders are where the status lives), so an *In USA* PDF no longer sits on a yellow Checked UKR row. Zoho's stage colours a row only when it has no PDF. The In USA chip is mint like its row instead of blue.
- Technical: `usaChecked()` in `public/element-columns.js`; `stageTint` in `public/elements.js`. Tests in `tests/element-window.test.mjs`.

## 2026-12-11 — status colours agreed
- The row colours of the element list are settled: Drawn sand #FCF3DF, Checked UKR olive #F1F2C4, **In USA mint #DDF1EC** (the pale blue merged with the app's own blue), **Job use green #DCEFC9**, On hold red #F9DEDB.
- Technical: `public/studio.css`, flat rows and tree group rows. Test in `tests/element-window.test.mjs`.

## 2026-12-11 — the element list keeps its sort
- The sort of the element list (e.g. Shop Card to L/T ▲) is kept when you leave the window or reload the page, for production and Plates separately.
- Technical: saved as `elementList.sort.{production,plates}` in the user's preferences; `cleanElementView` keeps it. Test in `tests/prefs.test.mjs`.

## 2026-12-11 — the + for sub-channels can be clicked again
- **Fix:** in the chat list the 📌 of a sub-channel (Tickets…) lay exactly over its **+** (add element channels: DT's, Walls…), so sub-channels could not be added there; on a project row the Members button lay under its **+**. Each button now has its own place.
- Technical: `.chat-subrow>.chat-add[data-prod]` and `.chat-grow>.chat-add[data-members]` move left in `public/studio.css`. Test in `tests/element-window.test.mjs`.

## 2026-12-11 — a downloaded Cliq bundle opens on another CEG One
- **Fix:** **Download** of a Cliq bundle saved the bundle as one long text instead of the bundle itself, so **Open a bundle** on another CEG One (development) said it was not a Cliq bundle. It now downloads as it was read.
- Technical: `/api/cliq/bundle/download` hands the bundle to `send()`, which writes the JSON once (`server.mjs`). Test in `tests/http.test.mjs`.

## 2026-12-11 — minimised windows side by side; @mentions on the dark theme
- **Fix:** a minimised element window and a minimised project window lay on top of each other, so one was hidden. They now sit side by side in one bar at the bottom; on the dark theme the bar is dark too.
- **Fix:** on the dark theme an @mention in a chat message was light text on a pale yellow mark and could not be read. It is now amber text on a soft amber mark.
- Technical: the bars go into `#windowDocks` (`public/elements.js`, `public/app.js`), styles in `public/studio.css`. Test in `tests/element-window.test.mjs`.

## 2026-12-10 — the grouping of the element list stays after a reload
- **Fix:** the grouping (one row per mark, Mark → control no., Type → Mark → control no.) went back to No grouping when the page was reloaded or the element window opened again. It is now kept for you, like the columns and filters.
- Technical: `group` in your `elementList` preference (`cleanElementView()` in `public/element-columns.js`), read when the list opens and kept as it changes (`public/elements.js`). Test in `tests/prefs.test.mjs`.

## 2026-12-10 — User format in the element list
- Under **All categories** there is **User format**: all categories again, with a view of its own. The columns you show or hide, their order, the filters, the grouping and the sort you set there are kept for you, separately from All categories and the other categories; switching back brings each view back as you left it. A first step towards several saved views.
- Technical: category value `@user` (`USER_FORMAT`) in `public/elements.js` (`setCategory`, `orderOf` / `setOrder`, `keepUserFormat`); kept in your `elementList` preference as `user` (`hidden`, `order`, `group`, `sort`), checked by `cleanElementView()` in `public/element-columns.js`; its filters use the usual per-category key. Test in `tests/prefs.test.mjs`.

## 2026-12-10 — minimise the project window
- The project window (opened from Project overview, Calendar schedule or Team) has a **–** button, like the element window: it goes to a bar at the bottom of the screen as it is (tab, scroll, typed edits), the pages are free to use, and a click on the bar brings it back. Opening another project takes the bar away.
- Technical: `#minimizeDetail` in `public/index.html`, the bar in `public/app.js`, its place above a minimised element window in `public/studio.css`. Test in `tests/element-window.test.mjs`.

## 2026-12-10 — a type or mark is coloured only when all of it has the same status; On hold for everyone
- **Fix:** a grouped row took the colour of its furthest element, so a type looked checked while some of its marks were not drawn. Now a type or mark row is coloured only when all its control numbers have the same status (or are all on hold); otherwise it stays plain.
- **On hold for everyone:** every role, Viewers and view-only Project overview included, may set and release On hold.
- Technical: `groupTint()` in `public/elements.js`. Route `POST /api/element-files/hold` (Viewer in `auth.mjs`; it sets only the `hold` flag), used by the On hold buttons.

## 2026-12-10 — element list: On hold button, colours in our palette, coloured groups
- **On hold** column in the Mark list: a button per control number. On a type or mark row of a grouped list the button holds or releases every control number in it at once (a half-held group shows e.g. ⏸ 6/7). Held rows are red; who and when shows on hover; the change goes to the Activity log.
- **Colours:** red now means only On hold. In USA / Checked USA / red marks are blue, Checked UKR is olive yellow, Drawn stays pale yellow, Job use green.
- **Grouped by type or mark**, a group row takes the colour of its furthest element, so a type with a finished construction shows without opening it. A group is red only when all of it is on hold.
- Technical: flag `hold` in `element_flags` (no schema change), `setFlags()` in `element-files.mjs` (one transaction, `version` per element, 409 if any changed, one events line), route `POST /api/element-files/flags`; `rowTint` / `groupTint` and `holdHtml` in `public/elements.js`; colours in `public/studio.css`. Tests in `tests/element-files.test.mjs`.

## 2026-12-10 — Schedule dates and Location found by PID
- The customer's Schedule Excel and the Production Excel sometimes write a control number differently (Schedule FAB-03A-28-02116, Mark list FAB-03-28-02116; or another grid number, FAB-02A-27-02205 against FAB-02A-26-02205). Such marks had no Shop Card date, Location or Product Code. Now a control number that is not in the Schedule as written gets the line with the same group (FAB, SUE, SUW…) and the same PID, the last number.
- Only when exactly one number on each side has that group and PID; otherwise nothing is guessed. In 26545 Samsung FAB1 Extension this fills 1,408 of 3,122 marks.
- Technical: `pidKey()` and `matchScheduleDates()` in `public/element-files.js`, applied in `register()` of `element-files.mjs`; a matched entry keeps the Schedule's number in `scheduleNo`. Tests in `tests/element-files.test.mjs`.

## 2026-12-10 — Element window: minimise it, as in a browser
- The **–** button beside × (top right of the element window) minimises it: the window leaves the screen exactly as it is — tab, sheet, filters, search, scroll — and waits in a small bar at the bottom of the screen ("26545 · Samsung FAB1 Extension"). Go to Chat or anywhere else; click the bar to bring the window back, or × on the bar to close it.
- The project window it was opened from goes along and comes back with it, with what you typed in it.
- Opening a comment of the table in Chat now minimises the element window instead of closing it.
- Technical: `minimize()` / `restore()` in `public/elements.js`; test `tests/element-window.test.mjs`.

## 2026-12-10 — Anyone who sees a project may assign a modeller; a notification instead of a chat message
- People with **Project overview view only** (and the Viewer role) can now choose the modeller of a control number in the Mark list (+ Assign). Before, they got "You can view this tab but not change it". Choosing a modeller is a message to that person, like chat; everything else on the tab (statuses, files, sheets) stays view only.
- An error in the modeller window now shows at its top, not cut off under the buttons.
- Writing in the element chats and sending markups from the table also stay open to people with Project overview view only (they always were: they are Chat; now covered by a test).
- **Assigning a modeller no longer writes a direct message in Chat.** The person gets a pop-up notification only (and a Windows notification when CEG One is not in front): "New ticket: 26545 · Samsung FAB1 — …" or "Ticket taken off you: …". Clicking it opens Chat, where the Task list › Tickets shows the marks until they are drawn.
- Technical: `/api/element-files/assign` is one of the talk paths in `auth.mjs` (role Viewer, not subject to view-only tabs). Notices that are not chat messages: new table `person_notices` (migration 25), `createNotices` in `notify.mjs`, in the pop-up feed with cursor `n`.

## 2026-12-10 — Element window: the sources line moves behind a button; a more compact head
- The line with ZOHO / READ ONLY, the Excel files, the dates file and the PDF folders is now behind the **ⓘ Sources** button at the top right, beside ×; the head is lower and the tables get more room. Click again, click elsewhere or press Esc to close it.
- The head, the search and filter bar and the submittal buttons are more compact (smaller padding, 30 px controls); the text stays the same size.

## 2026-12-10 — Production tab: choose several submittals together; group tables line up
- Click several submittal buttons (FAB SUB#1, FAB SUB#2, SUE SUB#3…) to see them together: each click adds or takes one away; **All submittals** clears the choice. The totals, the group tables and the Mark list count the chosen ones.
- The General — FAB / SUE / SUW tables have the same column widths, so their columns line up.
- Each of the General — FAB / SUE / SUW tables has its own row of submittal buttons with only that group's submittals (SUB#1, SUB#2… — the group name is not repeated). Several can be chosen; **All** shows the whole group. The tables no longer follow the buttons above the main table, which now choose for the main table only.
- Technical: `rowsOfSubmittal` takes a list of submittals; `submittalShort` in `public/element-columns.js`.

## 2026-12-10 — Production tab: a table per group (FAB, SUE, SUW); PDF viewer zooms with the mouse wheel
- **Production tab**: beside the main table, one table per group of control numbers, **General — FAB / SUE / SUW** (the letters a control number starts with), each with its categories and a TOTAL row: Total, Drawn, Remain, Checked UKR, Ready, Checked USA, OVV checked, Submitted, counted like the main table. They follow the submittal chosen above and the search box. Shown when the Production Excel has two groups or more.
- **PDF viewer (Mark up / Overlay)**: the **mouse wheel zooms** in and out at the pointer; the page is drawn sharp at the new size as soon as the wheel rests, and the Zoom box shows the percentage. **Drag** the drawing to move it (left button when no markup tool is on, the middle button always). Choosing Fit width, 100 %, 200 % or 300 % works as before; each new drawing opens at its usual size.
- Technical: `controlGroup`, `controlGroups` in `public/element-columns.js`; `groupTables()` in `public/elements.js`; wheel and drag in `public/pdf-overlay.js`.

## 2026-12-10 — Sheets: Fill from Production of all categories no longer freezes the page
- Filling a sheet with every control number (All categories, 3122 rows) froze the window: each new cell below the drawn rows redrew the whole sheet. Now a fill, a paste or others' changes redraw once; 3122 rows take about a second.
- Technical: `updateMany` in `public/sheets.js`.

## 2026-12-10 — Element window: filters of each category; your columns and filters follow you
- **Column filters belong to the category** they were set in (and to the list: Mark list or Plates, and the project): a filter on 52x52 COLUMN no longer empties 48x48 COLUMN. Going back to a category shows its filters again.
- **Your view is yours, on every computer**: hidden columns, the order of the columns and the filters of each category are kept on the server for each person (not in the browser any more). Colleagues keep their own. The first time, what this browser had kept is taken over. Columns ▾ → Default resets columns; ✕ Clear column filters clears the filters of the category shown.
- The submittal buttons also come from a column named **SUB WORK** (the Samsung Production Excel).
- Technical: setting `elementList` in `prefs.mjs` (up to 64 KB), checked by `cleanElementView` in `public/element-columns.js`; filters are kept by `viewKey(code, list, category)`.

## 2026-12-10 — Element window: move columns; choose what Fill from Production fills; the dates file in the header; more names of the submittal column
- **Fill from Production** asks which columns to fill: Mark, Control No (always: rows are found by it), Category, Type, Stage, Qty, the customer's date, Location, Product Code, Submittal, PDF. Each goes in its own column with its heading in row 1, in that order; your last choice is remembered in this browser. Pressed again, a column already in the sheet (same heading) is updated and a newly chosen one goes right of the used columns, so notes are never written over. A sheet with other headings in row 1 is filled only when it has a Control No column. Technical: `fillFromRows(valueOf, lastRow, lastCol, rows, fields)` in `public/sheets.js`.
- **Move a column** in the Mark list or Plates: drag its heading left or right; a blue line shows where it goes. Mark stays first. The order is kept in your browser, for each list on its own; Columns ▾ → Default puts the usual order back (with the usual hidden columns). Technical: `orderColumns` in `public/element-columns.js`.
- The header of the element window names the Active Schedule file (**Dates: …**), so it is clear the customer's dates are read; the dates themselves are in the Mark list after Control No.
- The submittal buttons also come from a column named Submittal #, SUBMITTAL NO., Submittal Package, SUB or SUB # (a "Submitted" column is not taken: it may be a date).

## 2026-12-10 — Sheets: Fill from Production and filters above the columns
- **⇣ Fill from Production** in the toolbar of a sheet (Column notes, Beams notes…): choose a category of the Production Excel (or all) and columns A–D get **Mark, Control No, Type and Stage** (Zoho: Not drawn, Drawn, Checked UKR…), row 1 the headings. Press it again later to bring the sheet up to date: a control number already there keeps its row, so notes written beside it stay; changed Mark, Type or Stage are updated; new control numbers go below. Nothing is removed. A sheet whose A1–D1 hold other headings is not written over.
- **Filters** under the column letters: type in any column. Words separated by spaces: any of them; `-word` leaves rows with it out; `=Drawn` matches the whole cell (not "Not drawn"). Several columns together narrow further. Row 1 (headings) always shows; "✕ Clear filters" and the count of rows shown are in the toolbar. Filters are yours, on your screen only. Delete, fill and pasting one value into a range skip the hidden rows.
- Technical: `rowMatches`, `fillFromRows`, `fillHeadings` in `public/sheets.js`; `sheetSource` in `public/elements.js`; writes go through the existing `/api/sheets/set` (one change, versions checked).

## 2026-12-10 — Mark list: Location and Product Code from the customer's schedule
- The Schedule Excel (Samsung "Shop Card Schedule by PID") also gives each control number its **Location** (the plant: Lithko, Tindall-SC…) and **Product Code**. They are shown beside the Shop Card to L/T date, marked *Customer*; filter, sort and group by them like any column. A grouped mark lists its different values.
- They come from the same file and change with it when a new Schedule is added. A Schedule added before this version shows them too (its original file is read again).
- Technical: `scheduleExtraFields` in `public/element-files.js` (headings read by their last part, so `Content.Location` works); `register().schedule.extras`; `element-files.mjs` re-reads each Schedule from its stored original once per server start.

## 2026-12-10 — Production tab: choose a submittal (FAB SUB#1, SUE SUB#3…)
- When the Production Excel has a **SUBMITTAL** column (one value per control number, as planned for Samsung), buttons appear above the Production table and the Mark list: **All submittals**, then each submittal of the file with its number of marks, and *No submittal* for control numbers without one.
- A chosen submittal narrows the Production totals (Total, Drawn, Remaining, Checked, Ready, OVV checked, Submitted, Selected total) and the Mark list to its control numbers; a category opened from the table keeps it. All submittals shows everything again. The footer says which submittal is shown.
- The column is also shown in the Mark list as it is in the file (filter and sort it there too).
- Technical: `submittalHeader`, `submittalList`, `rowsOfSubmittal` in `public/element-columns.js`; `setSubmittal` re-counts the Production categories in `public/elements.js`.

## 2026-12-10 — Chat → Channels: your own order and pinned channels at the top
- **Drag** a project (or CEG-UKRAINE) up or down among the projects, a channel among the channels of its project, an element channel (DT's, Walls…) among its own. A blue line shows where it goes. The order is **yours only**: others keep theirs. It is kept on the server, so it is the same on every computer. New channels appear after the ones you placed.
- **📌 on a channel** (shows when you point at it) pins it: pinned channels are listed under **Pinned** at the top of the Channels tab (and in Pins, as before); drag them into your order there too. 📌 again, or right-click → Unpin, takes it off.
- Technical: `public/chat-order.js` (`cleanOrder`, `applyOrder`, `moveInOrder`); the `chatOrder` setting in `prefs.mjs` (`{root, <parent id>, pins}`, checked on save); `GET /api/prefs` returns your own settings.

## 2026-12-10 — Users & access: new people show as View only (they were shown as Open)
- **Fix:** Users & access showed a person who had never been set up with Project overview and Team as **Open**, although CEG One treated them as **View only**. The first change the administrator made in that row (role, Chat, any tab) then saved Open for real. The screen now shows View only for them, and a change keeps it.
- People already saved as Open this way stay Open: check the rows of recent people and set View only where it belongs.
- Technical: `shape()` in `access.mjs` takes the defaults when there is no access row — `list()` joins `auth_users` to `access`, so the row given was never empty and `readonly_tabs` null read as "none".

## 2026-12-10 — Plates tab; tabs renamed Production and Mark list
- **Element window → Plates** (first tab, when the project has a Plates Excel): the plates of the Active Plates Excel with the tools of the Mark list — Description, Type (TYPES), Qty, Modeller, the file's own columns (Checked, Job use, Version), Zoho stage, **PDF** status, Checker and **File location** from `~Production\~Plates` (Drawn, Ready, In USA, JU Plates…), ⇄ move (status switch, replace, move back), ✎ mark up, ⧉ overlay, OVV checked, Comments and Note; filters (with + More), sorting, Columns, and the plate types on the left.
- Comments on a plate go to the project's **Plates** chat (Tickets when there is none). **The element list button of the Plates chat opens the Plates tab.**
- Tabs renamed: **By category → Production**, **Element list → Mark list**.
- Technical: `register().plates` `{file, folder, rows:[…, pdf]}` and `platesOnly` (PDFs of a top folder named like Plates) in `element-files.mjs`; Plates channel routing in `chat.elementComment`; `kind` (production / plates) and `setKind`, `buildColumns` in `public/elements.js`.

## 2026-12-10 — column filters with several Contains lines; VOLUME with the geometry
- **Element list → ⏷ filter of a column → + More (and contains):** adds another Contains line. Terms in one line are OR, the lines are AND: `SUE-03 SUW-03` and then `-66- -67-` = level 03 of SUE or SUW, on grid 66 or 67. × removes a line; Doesn't contain works as before. Values clicked or + go to the line you were in.
- **Show / Hide geometry** now shows and hides the Excel's **VOLUME** column too, with Height / Depth, Width, Length and Weight (hidden at first, like them).
- Technical: rule `{contains, also:[…], excludes}`; `containsLines`, `matchesRule`, `activeRule` and `geometryExtras` in `public/element-columns.js`; the filter popup in `public/elements.js`.

## 2026-12-10 — the customer's schedule dates in the element list (Shop Card to L/T)
- **Project window → Excel files → + Add Schedule Excel:** a third kind of file beside Production and Plates — the customer's schedule with a date for each control number (Samsung: "Taylor 1 FAB 2 – Shop Card Schedule by PID", column *Shop Card to L/T*). Its rows are not elements: the Production Excel stays the element list.
- **Element list:** a project with a Schedule file gets a column after Control No, named like the file's date column ("Shop Card to L/T", *Customer*), with the date of each control number; sort and filter it like any column. Projects without a Schedule file show no such column. A mark grouped into one row shows its earliest date, +n for the others.
- **Sent again with new dates?** Add the new file: it becomes Active, the old one Outdated, and the dates follow the control number, whatever the row order. A date that moved since the previous file has an orange **↻**; its hint says the old date.
- Dates are matched by the exact control number. The line under the list says how many control numbers have no date and how many of the schedule's are not in the Production Excel — when the customer's numbering is newer (Samsung: 03 → 03A), add the matching Production Excel.
- Headings such as `Content.CONTROL_NUMBER` are now read by their last part (CONTROL_NUMBER), in every kind of file.
- Technical: `fileKinds.schedule`, `parseScheduleSheet`, `excelDate`, `scheduleDates`, `controlKey` in `public/element-files.js`; `schedule(code)` in `element-files.mjs`, returned as `register().schedule` `{file, label, dates:{CONTROL NO:{date, was}}}`. Stored in `element_files` like the other kinds — no migration.

## 2026-12-10 — profile photos fill their circle in the chat list, bigger avatars
- **Fix:** in the list of chats a profile photo was drawn a few pixels wide inside a coloured circle (the small avatars there have padding). Photos now fill the whole avatar everywhere, in its own shape. Avatars are also a little bigger: 34 px in the chat list and beside messages (was 26), 36 px in the header.
- Technical: `.av-img` is placed over the whole avatar (`position:absolute; inset:0`) in `public/style.css`.

## 2026-12-10 — everyone sets their own birthday and time off
- **🎂🏖 My birthday & time off** (in the profile menu under your name, and in Team → Month): everyone — Viewer, view-only or Planner — sets their own birthday (day and month) and adds, changes or removes their own vacation, sick leave or day off. Nobody can change someone else's this way; planners with Team open still plan for everyone.
- CEG One finds you in Team by your full name: it must be the same as in Zoho (set it in Users & access). Otherwise the window says so.
- Technical: `GET /api/profile/team`, `POST /api/profile/team/birthday` and `/api/profile/team/timeoff` (profile routes: open to every role, own record only, 403 on someone else's); `teamNameFor`, `mine`, `saveMyBirthday`, `saveMyTimeOff` in `team.mjs`; `public/my-team.js`.

## 2026-12-10 — Team → 📅 Month: birthdays, vacations and holidays in a month calendar
- **Team → 📅 Month** (beside By people / By project): a month calendar of the team with birthdays 🎂, time off (vacation, sick leave, day off, other — past ones faded and striped) and company holidays in red. ← Today → change the month; All / Tekla / Revit filter it. "Coming up · 45 days" lists the next birthdays and absences.
- Click a day to add time off from that day, a time-off chip to change it, a 🎂 to open the person. **🎂 Birthdays of the team…** sets everyone's day and month in one list; the person menu (⋯ in By people) has the field too. Only day and month are kept, no year. View-only people can look but not change.
- Technical: migration 24 adds `team_people.birthday` ("MM-DD"); `cleanBirthday` and `savePerson({birthday})` in `team.mjs` (left out = unchanged, every change logged); `public/team-month.js` (weeks, events per day, coming up, the page).

## 2026-12-10 — Project overview and Team "view only" for Planners
- **Users & access:** Project overview, Calendar schedule and Team now have three choices per person: Open, View only, Closed. View only = the person sees the tab but cannot change anything there (the Team calendar does not move or open the editor, "+ Assignment" and Holidays are hidden, project fields and statuses are not saved); a "👁 View only" badge shows beside the page title. Chat, comments and notes stay as they are.
- **One click for all:** "Planners: Project overview and Team view only (N)" on Users & access opens both tabs to look at for every Planner who has them closed.
- **New people** now start with Chat open and Project overview and Team view only (before: Chat only).
- Technical: migration 23 adds `access.readonly_tabs`; `viewTabs`, `DEFAULT_VIEW` and `writeTabOf` in `access.mjs`; the server refuses a change of a view-only tab with 403; `/api/state` sends `user.readOnlyTabs`.

## 2026-12-10 — chat header: the icon opens Team planning, the name opens the project
- In a project's chat, a click on the folder icon opens Team planning (the Team calendar) filtered to that project; the project channel's name opens the project overview; a sub-channel's name (Columns, Production…) opens the Production element list of that category. The ⋯ menu also has "Team planning of …".
- Technical: `onOpenPlanning` in `createChat`, `showProject(code)` on the Team panel.

## 2026-12-10 — Sheets: Excel-like tabs in the element window, edited by several people at once
- **＋ Sheet** beside "Element list" adds a tab with an Excel-like table for the project (BEAM MASTERS, check lists…), as many as the team needs. Double-click a tab to rename it; right-click for Delete.
- **Like Excel:** click or drag to select, type or Enter / F2 to edit (Alt+Enter = new line), Delete clears. Ctrl+C / Ctrl+V copy and paste blocks to and from Excel; one value pasted into several selected cells goes into all of them; Ctrl+D / Ctrl+R and the fill handle fill down or right. Fill colours, bold and alignment on the toolbar; drag a column edge to widen it.
- **Screenshots in cells:** Ctrl+V of a picture puts it into the cell as a small thumbnail; a click opens it full size (with Remove picture).
- **Several people at once:** every change is saved at once (one paste or fill = one change in the history) and others' changes come in every 15 seconds. When two people change the same cell, the second change is refused and the sheet reloads. Viewers can read but not edit.
- Technical: migration 22 adds `project_sheets` and `sheet_cells` (version per cell, `rev` per sheet for refreshing only what changed); `sheets.mjs`, `public/sheets.js`; routes `GET /api/sheets`, `/api/sheets/cells`, `/api/sheets/image` and `POST /api/sheets/create|rename|delete|widths|set`. Pictures are PNG, JPEG, WebP or GIF up to about 1 MB, stored in the database.

## 2026-12-10 — By category counts drawings from the PDF folders, as the project window does
- In the element window, By category showed Drawn / Checked from Zoho only (Pearl Landing: 6 drawn), while the project window also counts the PDF folders in ~Production (98 drawn). Both now count a mark as far as Zoho or its PDF folder says; the Drawn / Checked / Submitted filters of the list do the same.
- Technical: `withFolderStages` in `public/project-info-data.js`, the same rule as `categoryCounts`.

## 2026-12-09 — group by Type → Mark, a Modeller for each control number, and Tickets in the Task list
- **Element list → Group:** the "Group by mark" box is now a list: No grouping, One row per mark, Mark → control no., and Type → Mark → control no. (Group → Mark when the Excel has no TYPE column). A type shows how many marks and control numbers it has; click ▸ to open it.
- **Modeller column:** anyone can choose who draws a control number, a whole mark or a whole type at once. The person gets a direct message ("📌 New ticket"), and whoever had some of it before gets "✖ Ticket taken off you". A group with different people shows "Mixed".
- **Comments on a group:** "＋ all N" on a type or mark row writes one comment for all its marks; it goes to the chat once and shows on every mark. Task@name in a comment now makes a task, as in Chat.
- **Task list → Tickets:** beside "Mine" there is "Tickets": the marks you are the modeller of, by project, with type and how many control numbers. A click opens the project's element list on that mark. A mark leaves the list by itself once it is drawn (a PDF in a stage folder of ~Production, or Drawn in Zoho).
- Technical: migration 21 adds `element_assignments`; `assign`, `assignments`, `tickets`, `ticketMessages` and `ticketDone` in `element-files.mjs`; routes `POST /api/element-files/assign` and `GET /api/element-files/tickets` (messages sent from `server.mjs` through Chat); `elementComment` in `chat.mjs` takes `elements` + `label` and reads Task@; `treeGroups`, `modellersOf`, `typeHeader`, `assignKey` in `public/element-columns.js`. Tests in `tests/element-files.test.mjs`, `tests/element-columns.test.mjs`, `tests/element-spec.test.mjs`.

## 2026-12-09 — no false "Duplicate" for redmarks from the client
- **Element list → PDF:** a drawing is no longer marked ⚠ Duplicate when its other copy lies in a sub-folder of the same stage, for example Redmarks/from Tindall inside Redmarks. Revisions in one folder (_V1, _V2, _V3) never were. A mark is still a duplicate when its PDFs are in two element folders, or at one stage in two folders side by side. On 26545 Samsung this removes all three warnings (C48-1001, C-1501, C52-3507).
- Technical: `matchDrawings` in `drawings.mjs` counts only the top folders of a stage; test in `tests/drawings.test.mjs`.

## 2026-12-09 — every column of the Production Excel in the element list
- **Element list:** columns of the Production Excel that had no place in the list are now shown with their own heading and an "Excel" note, for example TYPE and VOLUME in the Samsung list (26545), where Family is the group. Hide them in Columns ▾ like any other column.
- Technical: the rows already kept them in `extra`; `extraHeaders` in `public/element-columns.js` (test in `tests/element-columns.test.mjs`) adds one column per heading in `public/elements.js`. No new upload needed.

## 2026-12-09 — switch categories beside the element list
- **Element list of a project:** when a category is open (for example 48x48 COLUMN), all categories stay in a list on the left with drawn / total, and one click opens another; "All categories" shows every element. No need to go back to By category.
- Technical: `categoryNav` in `public/element-columns.js` (test in `tests/element-columns.test.mjs`), drawn in `public/elements.js` beside `#registerTable`.

## 2026-12-08 — move old conversations from Zoho Cliq into Chat
- **Chat → a project channel → ⋯ → Import from Zoho Cliq** (administrator only): find the project's Cliq channels, press **Read from Cliq**, check who is who (CEG One matches people by e-mail, name or Windows login and shows why) and where each Cliq channel goes (for example #Tickets → Production), then **Import**. Messages keep their author and date and sit before today's messages, pictures come along, mentions become @name, nobody gets a notification, and importing the same channel again adds nothing twice. A read can be downloaded as a bundle and opened on another CEG One, so it can be tried in the development copy first.
- **Zoho connection → Allow reading Cliq ↗:** once, the administrator allows CEG One to read Cliq (read scopes only). CEG One never writes to Cliq.
- Technical: `cliq.mjs` (`CliqReader`: GET only, spaced under Cliq's per-minute limits; `readBundle` writes `data/cliq/<id>.json`; `importRows`), admin-only `/api/cliq/*` (status, channels, read, bundle, bundle/download, bundle/upload, import); `chat.importMessages` in one transaction; migration 20 adds `chat_messages.source` with a unique index (`cliq:<message id>`); the notification feed skips messages with a source; chat messages are ordered by date, then id. Scopes `ZohoCliq.Channels.READ`, `ZohoCliq.Messages.READ`, `ZohoCliq.Attachments.READ` are asked for only with the Cliq button. Tests in `tests/cliq.test.mjs`.

## 2026-12-08 — @name in every box you write in
- Typing **@** now offers the people in every place you write: comments on a task and on an issue in Chat, a new issue (in Chat, Issues and the project window), editing a message, the comment on a marked-up picture, the project window's Chat and a comment on an element. Pick a person with the mouse or Enter; the message keeps their @handle, so they are notified as before.
- Technical: `mentionPeople(api)` in `public/mention.js` asks `/api/dialogs/users` once per page for the boxes outside Chat and Issues; the server already turned "@Full Name" into @handle for all of these. Test in `tests/names-and-mentions.test.mjs`.

## 2026-12-08 — a cleaner chat header
- **Chat → a project channel:** click the project line under the channel name (for example "26575 Jefferson City P/G ↗") to open the project; the separate "Open project" bar under the header is gone. The members line is now a people icon with their number next to the pin button: hover it for the names and roles, click it for the list.

## 2026-12-08 — start a conversation with one person or a group
- **Chat → Chat → +:** everyone can now start a conversation. Tick one person to open the private chat with them, or several people (and optionally give it a name) to start a group conversation. Only the people in it see it; it appears in the Chat list with the direct messages, newest first, with unread counts, pins and pop-up notifications for every message (like a direct message). In its ⋯ menu any of its people can rename it, add or remove people (People) or leave it. Creating channels on the Channels side stays with the administrator.
- Technical: a group conversation is a `chat_channels` row with `kind='group'` and its people in `chat_members` (no schema change). `POST /api/chat/group`, `/api/chat/group/members`, `/api/chat/group/leave`; `tree` returns `chats`; access, search, task lists and the notification feed check membership. Tests in `tests/chat.test.mjs` and `tests/notify.test.mjs`.

## 2026-12-08 — mark up a picture in Chat and send it back
- **Chat → click a picture in a message:** it opens full screen (small screenshots enlarged) with a toolbar: Pen, Line, Arrow, Box and Text, six colours, three thicknesses, Undo (Ctrl+Z) and Clear. Write a comment below and press **Send to chat**: the marked picture goes to the same chat as a reply to that message. The original picture is not changed. Esc or × closes (it asks first if you drew something). Pictures in tasks and issues open the same way, for viewing and drawing only.
- Technical: `public/markup.js` (`openMarkup`, `drawShape`, `exportMarked`: JPEG, longest side ≤ 1600 px, under the 1.3 MB chat limit), sent through the existing `POST /api/chat/message` with `replyTo`; geometry set in code (CSP). Tests in `tests/markup.test.mjs`.

## 2026-12-08 — profile photos and chat statuses; project chat order; app icon; Production sorted by status; paused projects on hold; Project overview remembers your sort and filters
- **Profile photo:** open your profile (top right) → Add photo. The picture is cropped to a square and shrunk in the browser (160 × 160), then shown in the header and next to your messages in Chat and Issues; Remove photo takes it away. Technical: `setAvatar` / `avatar` in `people.mjs`, migration 18, `GET /api/avatar`, `POST /api/profile/avatar`; tests in `tests/profile.test.mjs`.
- **Chat status:** in the profile menu choose Available, Away, Busy, Do not disturb or Invisible and add your own short text ("On site until 15:00"). Chat shows a dot on each person (green Active, amber Idle / Away, red Busy / Do not disturb, empty = offline) and, on hover and in a direct message's header, "Active now", "Idle" or "Last seen 12 min ago". Idle = the app is open but not used for 5 minutes. Invisible looks offline to everyone else. Do not disturb stops the pop-up notifications; the messages still wait in Chat. Technical: `beat`, `setStatus`, `presenceOf` in `people.mjs`, migration 19, `POST /api/profile/status` and `/api/profile/presence`, `presence` in `/api/chat/live`.
- **Windows notifications are easier to read:** the title is only who wrote (and where, for a mention or an issue), the message is right below it without the extra "Direct message" line, and the picture is the sender's photo (else the CEG One logo). The look itself (dark box, font, "via Microsoft Edge") is drawn by Windows and cannot be changed by the app. Technical: `windowsText` in `public/notify.js`, `photo` in the items of `notify.mjs`.
- **@ shows full names while you write:** picking a person after @ now puts "@Mariia Kyryliak" into the message box instead of "@mariia"; when you edit an older message its @handles show as names too. The message is still kept with the @handle, so mentions, notifications and Task@ work as before and sent messages look the same (full names). Technical: `namesToHandles` / `handlesToNames` in `public/mention.js`, applied in `chat.mjs` and `dialogs.mjs` before a message is kept.
- **Project chats:** channels are listed Incoming, Erection, Plates, then Production (Tickets), then any others. Technical: `projectChannelRank` in `chat.mjs`.
- **Fix — app icon:** the installed CEG One app still showed a grey "C" because the office server (Windows sign-in) answers 401 to the icon files when Windows fetches them on their own. The manifest now carries the icons inside it. After the update: remove the installed app (right-click in the taskbar or Start → Uninstall), open CEG One in Edge, Ctrl+F5, and install it again (⋯ → Apps → Install this site as an app). Technical: `manifest.mjs`.
- **Project overview keeps your settings:** the view (Overview / All columns / …), team, status filter, column filters and sort are saved for each person on the server, so they stay after a reload, after the app is updated and on another computer. The search box is not kept. Technical: `prefs.mjs`, table `user_prefs` (migration 17), `POST /api/prefs` (every role, only your own settings), `prefs` in `/api/state`; `state()` / `restore()` in `public/table-controls.js`; tests in `tests/prefs.test.mjs`.
- **Project on hold:** while a project is HOLD (CEG), HOLD (Sub) or HOLD (A/E), its open erection packages (F / H / V / S, FAB / SUE / SUW phases) and the overall erection status are shown with that hold in Project overview and the project window; the tooltip shows the package's own status. Display only: nothing is overwritten, and the own statuses come back when the project is back in work. Delivered packages, Not in scope and a package already on hold keep their status. Technical: `shownPackageStatus` / `projectHold` in `public/project-data.js`; test in `tests/coordination.test.mjs`.
- **Project window → Production:** the categories are sorted by status by default (Not started → In progress → Drawn → Checking → Checked → Job use, then Hold (CEG), Hold (A/E)); equal rows stay A–Z. Click a column heading to sort by it: once ascending (▲), again descending (▼), a third time back to the status order. Unknown counts (—) go last. The choice is remembered in this browser. Rows are moved, not redrawn, so a note being typed is kept. Technical: `sortCategoryRows` in `public/project-info-data.js`; tests in `tests/project-info.test.mjs`.

## 2026-12-07 — project window: compact cards that fill up, dates as pills
- **Top cards** are smaller. **Drawn, Checked and Submitted** fill from the bottom in light colours up to their share of all marks, with the percentage in the corner. With the Production Excel and the PDF folders they count like the Production table: a mark counts when Zoho says so or its PDF is in that folder or a later one; Submitted = PDF in a Job use folder (Pearl: Drawn 98 instead of 6, because the Zoho drawing subtasks are left open).
- **Planned dates** (erection packages, masters, production submission) are pills on the title line: red with "N d late" when the date has passed and the package is not yet sent (For Approval, Approved, IFC count as sent), amber within two weeks, green when sent. Rows are tighter.
- **Hours timeline:** erection submissions are purple, masters and production submission orange (legend updated). Packages planned on the same day share one marker ("Erection: Foundation, Horizontal, Vertical, Stairs") and labels that would touch move down a row; "Today" and a close deadline put their labels on opposite sides of their lines, so no text overlaps.
- Technical: `dateBadge` in `public/project-view.js` (geometry of the fill set in code, not inline styles). Tests in `tests/project-info.test.mjs`.

## 2026-12-07 — project chats closed until members are added; category status from saved drawings
- **Chat:** a project chat without members is now seen only by the administrator (🔒 in the list). Tick the people who work on the project with 👥. The workspace chat CEG-UKRAINE stays open to everyone with the Chat tab unless members are set. A person who is not a member cannot comment on that project's marks either.
- **Project window, Production statuses:** Not started → In progress → Drawn → Checking → Checked → Job use, plus Hold (CEG) and Hold (A/E). The steps are set automatically from Zoho and the PDF folders (dashed border, "auto"): In progress = at least one mark drawn; Drawn = every mark drawn; Checking = all drawn and checking begun; Checked = every mark checked in UKR; Job use = every mark in a Job use folder. A Hold chosen by hand always stays; a chosen step stays until the drawings get further. Nothing is written until someone changes the status or the note.
- **Fix — Production counts:** Drawn / Checked UKR / Checked USA counted only what Zoho said, and Zoho stages exclude each other, so a mark already checked or sent to the USA was not counted as drawn and PDFs in the folders were ignored (Pearl: TEE showed 1 drawn of 27 while the PDFs were in USA). Counts now mean "at least this far": a mark counts when Zoho says so or its PDF is in that folder or a later one (Drawn → UKR Redmarks → Ready → USA Redmarks / In USA → Job use). `categoryCounts` in `public/project-info-data.js`.
- Technical: `chat.mjs` `closedFor` closes root channels with a project code that have no members; `shownCategoryStatus` in `public/project-info-data.js`. Tests in `tests/chat-members.test.mjs`, `tests/project-info.test.mjs`.

## 2026-12-07 — members of project chats
- **Roles:** the Members window is a table — who sees the chat, and next to each person **up to two roles**: Project leader, Modeller, Detailer, BIM Support, Project coordinator, Checker, or **Other…** to write your own (up to 40 characters). You appear once, under your own name. Everyone in the chat sees the members and roles on the line under the chat's name (click it, or 👥 in the list, for the full table); only the administrator changes them. Role changes are in the Activity log (migration 16, `chat_members.role` holds a JSON list).
- **Chat:** the administrator chooses who is in a project chat (👥 next to the project in the Chat list, or **Members** in the ⋯ menu of a channel). A chat with members — the project with all its channels, Tickets and element channels included — is seen only by its members and the administrator; it shows a 🔒 in the list. Nobody ticked = open to everyone with the Chat tab, as before, so existing chats do not change until members are set. The workspace chat (CEG-UKRAINE) can be limited the same way.
- A non-member does not see the chat's messages, tasks, search results or element comments, cannot write there, and gets no @all / @mention pop-ups from it. Every change of members is in the Activity log.
- Technical: migration 15 (`chat_members`), `chat.members` / `chat.setMembers` / `chat.canOpen`, routes `GET|POST /api/chat/members`; `notify.mjs` asks `canOpen` before a mention pop-up. Tests in `tests/chat-members.test.mjs`.

## 2026-12-07 — new people start with only Chat
- **Users & access:** a person who opens CEG One for the first time now sees only **Chat**. The administrator ticks the other tabs they need on Users & access. **Project overview** is now a column there too and can be closed; a person without it lands on Chat.
- People who had already signed in keep the tabs they had. People the administrator had set to Chat only also have the two later tabs closed (Project overview and the new Activity), so they stay Chat only.
- Technical: `access.mjs` `DEFAULT_HIDDEN` (every tab but `dialogs`) for a person with no access row; migration 14 gives existing people a row; `app.js` `firstOpen()` picks the first open page instead of always Project overview. Tests in `tests/access-defaults.test.mjs`, `tests/windows-auth.test.mjs`.

## 2026-12-07 — project window scrolls on wide screens
- **Fix:** on screens wider than 1200 px the new project window could not be scrolled, so the Production table, the hours timeline and the people charts below the first screen were out of reach. A rule left from the old two-column view kept the window body fixed; the new window now scrolls as one page at every width. Test in `tests/project-info.test.mjs`.

## 2026-12-07 — Activity tab: drawings saved and checked
- **New tab — Activity** (left menu, under Team): what happened to the drawing PDFs of the projects, with who did it. Projects in a row at the top, the project's Production constructions under them, then one card per project with a row per construction: **Saved · Drawn** (each drawing marked **New** or **Updated**) and **Checked · UKR**, with the person and the time. Period Today / 7 days / 30 days; filters All / New / Updated; totals and the most active people. A mark opens its PDF.
- **New** = a mark of the Production Excel whose PDF appears in the folders for the first time; **Updated** = its PDF in Drawn or UKR Redmarks was replaced or another file was added; **Checked** = a new PDF of it in UKR Redmarks, a second check too (the checker is the initials at the end of the file name, e.g. "_OOM", shown with their name from Users & access). Drawn by = who logged the most time on the element in Zoho.
- CEG One looks at the folders every 10 minutes, read only. The first look at a project only remembers what is there, so drawings saved before the update are not listed as new.
- The tab can be closed for a person in Users & access ("Activity"). The old "Activity log" (changes made in CEG One) stays as it is.
- **Technical:** `activity.mjs`, migration 13 (`drawing_seen`, `drawing_events`), `GET /api/activity`, `public/news.js`; `drawings.mjs` keeps the file size. Tests: `tests/activity.test.mjs`, `tests/http.test.mjs`.

## 2026-12-06 — new project window (B+)
- **New:** clicking a project opens a redesigned window. The dark header shows the team, client, start → expected finish and health, with **Production files ↗** (the Excel files now open in their own window) and **Edit**. Tabs: Overview, Erection, Production, People, Chat · N, Tasks · N, Issues · N (N = unread messages, open tasks, open issues).
- **Overview:** six metrics; Erection packages with status, planned submission and the latest comment under each status (✎ Comment, saved in CEG One with author and date); Production masters and submission; Notes & next steps; the Production table; the hours timeline; who worked on which days; contributors.
- **Production table:** per category (from the Production Excel, else Zoho) a status — Not started, In progress, Hold (CEG), Hold (A/E) — and a note, saved for everybody; Total, Drawn, Checked UKR, Checked USA and **JU** (drawings whose PDF is in a JU folder). Counts: completed (remaining).
- **Timeline — plan vs actual:** cumulative actual hours (Zoho time logs), the plan from Team assignments (load % of an 8-hour weekday, holidays skipped, starting from the hours already logged), a forecast at the pace of the last 8 weeks, the gap to plan shaded, hold periods, planned submissions, Today and the deadline (expected finish). Summaries: Done, vs plan, Forecast finish.
- **Chat, Tasks, Issues tabs:** the project's channels with i (issue from a message), T (task from a message) and ✎ (edit your message), issue threads under their message and a composer; the project's tasks with done, due date, title edit and delete, + New task; issue cards with + New issue.
- **Technical:** `public/project-view.js`, `public/project-info-data.js` (shared rules), `project-status.mjs`; migration 12 adds `project_status_comments` and `project_category_status`; routes `GET /api/project-status`, `POST /api/project-status/comment`, `POST /api/project-status/category` (version, 409), `GET /api/project-plan`; events `status-comment`, `category-status`. Edit mode is unchanged. Tests: `tests/project-info.test.mjs`, `tests/http.test.mjs`.

## 2026-12-05 — element categories from the Production Excel
- **Change:** in a project's element window (By category, the category filter of the Element list, a category opened from Chat or the project page), the categories now come from the project's Active Production Excel (its FAMILY / CATEGORY column) instead of the Zoho task lists. Each unique mark of a category is one element; Drawn, Checked UKR, Ready, Checked USA and Submitted come from the Zoho element with the same mark, and a mark Zoho does not have counts as not drawn. Projects without a Production Excel keep the Zoho categories.
- **Technical:** `excelCategories` in `public/project-data.js` (marks compared by letters and digits, case ignored, as for the drawings); list rows carry `catId`; a Zoho category id asked for from outside is translated by name. Test in `tests/element-spec.test.mjs`.

## 2026-12-05 — Team assignments reach the person in Chat
- **New:** when an assignment in Team is added, changed or removed, the person planned gets a direct message in Chat from whoever changed it, with the project number and name, the Erection section or Production category, the dates and the load (and the note). It pops up like any direct message.
- Changes in a row (dragging a bar several times) wait a minute and become one message with the final dates; added and removed within that minute sends nothing. Given to someone else: the first person hears it was removed, the second that it is new.
- The person in Team is the Zoho name; the message goes to the CEG One user whose name in Chat is the same (set the full name in Users & access exactly as in Zoho). The save message in Team says who gets the message, or that nobody in Users & access has that name. Planning yourself sends nothing.
- **Technical:** `assign-notify.mjs` (texts, name matching, a one-minute in-memory queue per assignment; a restart inside that minute drops the message, never the plan); `POST /api/team/assignment` answers with `notify`; `teamStore.assignment(id)`. Tests: `tests/assign-notify.test.mjs`.

## 2026-12-05 — shortcut icon on the office server
- **Fix:** on the office server the shortcut still showed "C". IIS asks for Windows sign-in on every request, and browsers fetch the web app manifest without it unless told to, so the manifest came back 401 and the icons were never seen. The manifest link now has `crossorigin="use-credentials"`. Delete the old shortcut and create it again after the update.

## 2026-12-05 — full names in Users & access, Checked UKR remaining
- **Fix — names:** a name typed in Users & access lost every letter "s" ("Oleksandr" was saved as "Olek andr"); it is now kept as typed, with repeated spaces made one.
- **Names in Chat:** an open page took the list of names once, so Chat showed a person's old name until the page was reloaded. The list is now loaded again when Chat opens and every minute.
- **Checked UKR (remaining):** in the category tables (element list and project page), Checked UKR now shows what is left to check in brackets, like Drawn and Job use: total minus Checked UKR.
- **Technical:** `people.rename` whitespace pattern fixed (`/\s+/`); `dialogs` refreshes the users array in place (`refreshUsers`), so Chat, which holds the same array, sees new names. Covered in `tests/names-and-mentions.test.mjs`.

## 2026-12-05 — CEG One icon on shortcuts
- **Fix:** a desktop or taskbar shortcut to CEG One (Chrome/Edge "Create shortcut" or "Install") showed a plain letter "C". Browsers take a shortcut's picture from PNG icons in a web app manifest, and CEG One only had the SVG mark. The mark now also comes as PNG (32, 180, 192, 512 px) with `manifest.webmanifest` (name CEG One, opens as its own window). An existing shortcut keeps its old picture: delete it and create it again.
- **Technical:** the PNGs are the `ceg-one-mark.svg` drawing rendered once; the icons and the manifest are served without sign-in (like the logo), because browsers fetch the manifest without the session cookie. Covered in `tests/http.test.mjs`.

## 2026-12-05 — tests run on Node 24 again (server update fix)
- **Fix:** the update on the office server stopped at `npm run check`: Node 24.23.0 read `node --test tests/` as one file ("Cannot find module …\tests"). The tests are now started with the file pattern `tests/*.test.mjs` in `scripts/check.mjs`, `scripts/test-pg.mjs` and `npm test`. Checked on Node 24.23.0 (the server's) and 26: 154 tests pass on SQLite and PostgreSQL.

## 2026-12-05 — project folders for drawing PDFs, set in the app
- **Project folders (Admin):** on the Zoho connection page, **Project folders** lists the folders where CEG One looks for a project's `~Production` (drawing PDFs, File location, markups, Move PDFs), one full path per line, e.g. the network paths of *01) Projects in Progress*, *02) Finished Projects*, *03) Sample Projects* and *04) Hold Projects*. They are searched top to bottom; the first that has the project is used, so a project that moved to Finished or Hold keeps its PDFs. Each folder shows ✓ found or ✗ not reachable from the server. Saving is logged in the Activity log with the folders before and after; two Admins saving at once get "reload" (409).
- **Technical:**
  - saved in `meta` (`project-folders`: folders, version, who, when), no migration; `GET/POST /api/element-files/project-folders`, Admin only (`auth.mjs`);
  - `CEG_DRAWINGS_ROOT` (one folder or several separated by `;`) still overrides the saved folders, and the page then shows them as set on the server; with neither, `Z:\01) Projects in Progress` on Windows;
  - `productionFolder` takes a list (a folder that cannot be read is skipped); `parseProjectFolders` in `public/element-files.js` checks the paths on both sides (full paths only, no `..`, at most 10).

## 2026-12-05 — move drawing PDFs (Admin), PDF overlay, compact element list, Ready and OVV in By category
- **Move PDFs (Admin only):** in the element list, ⇄ in a File location cell (one mark) or **⇄ Move PDFs** in the toolbar (every mark shown after the filters).
  - Only the drawings themselves are listed (redmark files are not moved here). Each PDF has a **status switch** like the theme switch: **Drawn | Ready | In USA | Job use** (where it is now is outlined). Choosing another status moves it to that folder of its own element folder (1-DTs: Drawn, Drawn/Ready, In USA, JU DTs); **All PDFs** sets every row at once.
  - What will happen shows under each row at once: the new place, or that the element folder has no such folder (it stays).
  - **A PDF of the same name already there** is shown under the row: both files with time and size (the newer in bold), **⧉ Compare** (overlay of the two) and **Replace it**. Without the tick it stays; with it the old one is kept in the Void folder next to it (e.g. `In USA/Void/T-003 (replaced 2026-12-05 1906).pdf`).
  - **Move** asks for a confirmation. Every move is in the Activity log; **Recent moves** → **Move back** returns a whole batch, a replaced PDF included.
- **PDF overlay:** ⧉ in a File location cell (marks with two or more PDFs) lays two PDFs over each other: red = only in A, blue = only in B, black = in both; also "B over A" with a slider, page, zoom and Shift B to line them up. The files are only read.
- **Mark up a drawing and send it to the chat:** ✎ in a File location cell opens the newest drawing of the mark (A, B and the overlay views stay available). Draw a revision **cloud**, a **box**, an **arrow** or **text** (typed right on the drawing as in a PDF editor: click, type and see it in place; Enter places it, Shift+Enter a new line, Esc cancels, click a text to change it) in red, blue, green or magenta. Markups stay live while you work: **↖ Select** (or click one with any tool) picks a markup — drag it to move, drag a corner of a box or cloud or an end of an arrow to resize, drag the lower right corner of a text to make its letters bigger or smaller, change its colour or **size** (Small / Medium / Large / Extra large: line thickness, letter size; also for new markups), **Delete** (key or button) removes it, double-click a text to change it; **Undo** steps back through every change, **Clear** removes all. The selection frame is not in the picture sent to the chat, write a comment and tag people with **@name** (or **Task @name** for a task), then **Send to chat**. The element's chat channel (as for comments) gets the comment, the PDF it was made on and a picture of the marked area (or of what is on screen when nothing is drawn). The PDF file itself is never changed.
- **Element list is compact:** one line per row; Zoho tasks, who ticked OVV and who wrote a note are in the hint; comment buttons are ＋ and ↗; folders on one line.
- **By category:** Checked total is gone; new **Ready** (checked in UKR, not yet checked in the USA nor submitted) and **OVV checked** (manual ticks); Drawn no longer shows "(remaining)" — the Remaining column does; OVV checked and Submitted keep it.
- **Technical:**
  - migration 11 adds `drawing_moves`; routes `GET /api/element-files/move-folders|moves`, `POST /api/element-files/move-preview|move|move-undo`, all Admin (`auth.mjs`);
  - `drawings.mjs`: `listFolders`, `planMoves` (paths to a folder, or items `{path, target:'stage:inusa', replace}`; `stageFolder` finds the folder of a stage), `moveDrawing` (exclusive claim of the target name, then rename), `replaceDrawing` (old file to Void first, put back if the move fails); a replace is two rows of one batch in `drawing_moves`, moved back last-first;
  - new package `pdfjs-dist` (reason in SECURITY.md), served as `/vendor/pdf.min.mjs`, `/vendor/pdf.worker.min.mjs`, `/vendor/standard_fonts/…`; `public/pdf-overlay.js` (also the markups: `cloudArcs`, `markupBounds`, `hitMarkup`, `dragShape`, `shapeHandles`);
  - `chat.elementComment` takes `image` (data URL, same check as chat pictures) and `pdf`; `/api/chat/element-comment` accepts bodies up to 1.9 MB;
  - `elementReady` in `public/project-data.js`.

## 2026-12-05 — element list like Product Schedule: control numbers, mark history, PDF locations, OVV ticks
- **Element list** (opened from the project's element counts or a chat title):
  - opens nearly full screen;
  - when a Production Excel is added, the list is built from it: Mark, Control No, Qty; **Show geometry** shows Height / Depth, Width, Length, Weight (hidden at first); Excel group is hidden;
  - **Stage**, **Drawn**, **Checked UKR**, **Checked USA** and **Submitted** come from Zoho by mark;
  - **PDF** shows the furthest folder stage in `~Production` and **⚠ Duplicate** when the same stage lies in two folders or the mark is in two element folders; **Checker** is the `_OVV` code; **File location** shows only the folder of the PDF (Drawn, Redmarks…), once per folder; when a mark is in two folders both are listed and the one with the freshest file is bold; a folder opens its newest PDF; redmarks (UKR Redmarks, USA Redmarks) are not listed there — only the construction drawings — but still count for the PDF stage and the checker;
  - **Mark history**: the marks a control number had across the added Excel files (DT-138 → T-001), placeholders (DT0, С-ХХХ) left out;
  - **Group by mark** merges the rows of a mark and lists its control numbers (numbers in a row as ranges: 4–7, 18–23);
  - **a filter on every column**, as in Product Schedule: Contains / Doesn't contain terms and the list of the column's values with counts (+ / −, (Blanks), dimmed values are filtered out); “Clear column filters” removes them all;
  - **Columns ▾** (or right-click a heading) shows and hides columns; the choice is kept in this browser;
  - **sorting**: click a heading — largest first, again for smallest first, a third time to undo; in the element list and in By category;
  - **By category** is compact (numbers right-aligned) and always lists every category: opening one and coming back no longer hides the others;
  - **OVV checked**: a manual tick per mark, with who ticked it and when (Planner and up);
  - **Comments**: every comment of the mark is shown in the row, oldest first;
  - **Note**: always editable — click the text, type, and it is saved when you leave the field or press Enter (Shift+Enter for a new line; Esc cancels).
- Without an Excel file the list stays the Zoho list, now with OVV ticks, all comments and editable notes.
- **Project window:** the Production files block is at the very bottom.
- **Technical:**
  - `drawings.mjs` reads (never writes) `<root>\<code> …\~Production`; root is `CEG_DRAWINGS_ROOT`, else `Z:\01) Projects in Progress` on Windows; a scan is cached for a minute;
  - migration 10 adds `element_flags` (`code, element, flag`, `version` / 409, events of kind `element-files`);
  - routes `GET /api/element-files/register`, `GET /api/element-files/pdf` (inline, only PDFs inside the project's `~Production`), `POST /api/element-files/flag`;
  - `chat.elementNotes` returns all comments of a mark as a list;
  - the column filter rules are in `public/element-columns.js` (shared with the tests).

## 2026-12-05 — Excel files of the element register (Production and Plates)
- **Project window:** a new **Production files** block. The Excel files of the register can be added there, as in Product Schedule:
  - **Production**: the constructions list exported from Revit, the project's skeleton;
  - **Plates**: the embeds.
- How the files are kept:
  - the newest file of each kind becomes **Active**, and the one before it **Outdated**;
  - any file can be set Active again, or Inactive;
  - the original file can be downloaded;
  - the Active one cannot be removed while other files exist.
- The block shows rows, unique marks and rows per category of the Active file.
- Viewers only look; adding and changing files needs Planner.
- Headings are read by their usual spellings: MARK / CONTROL_MARK / PIECE MARK, CONTROL NO. / CONTROL_NUMBER / ACN, QTY / QUANTITY, LENGHT…
  - The category comes from Family / NAME / TYPES.
  - A plates file must have MARK and Description and no control number.
  - Old .xls files are refused with a hint to save as .xlsx.
- **Dark theme:** windows over the page (project, element register, hours, notes) stay light and consistent, instead of a mix of dark and light cells. The stage colours of the element list are solid, so the sticky first column no longer breaks a row.
- **Technical:**
  - `xlsx.mjs` reads .xlsx / .xlsm with Node's `zlib` (no new package);
  - heading rules live in `public/element-files.js` (shared);
  - `element-files.mjs` stores files;
  - migration 9 adds `element_files` (file as base64 like `chat_files`, rows as JSON, `version` / 409, events of kind `element-files`);
  - routes `GET /api/element-files`, `GET /api/element-files/download`, `POST /api/element-files/upload|status|delete`.

## 2026-12-05 — element specification from the chat, with comments and notes
- **Chat:** the title of a project channel is a link to the element specification (Zoho data):
  - the project's own channel and the Tickets / Production channel open the counts by category (Total, Drawn, Remaining, Checked UKR / USA, Submitted);
  - an element channel under it (DT's, Walls…) opens the element list of its category.
  - Several matching categories (Columns (FAB), Columns (SUE)…) are the ones ticked in the totals.
  - The ⋯ menu has the same action.
- **Element list** (also from Project overview):
  - a **Stage** column with row colours (Not drawn, Drawn, Checked UKR, Checked USA, Job use);
  - **Comment**: posted to the chat channel of the element's category as `[mark] text` (else to Tickets / Production), with the latest comment, who and when, and **Open chat ↗**;
  - **Note**: stays on the mark only, never sent to the chat.
- **Technical:**
  - migration 8 adds `chat_messages.element` and the `element_notes` table (version and 409, every change in `events`);
  - routes `GET /api/chat/element-notes`, `POST /api/chat/element-comment`, `POST /api/chat/element-note`;
  - channel ↔ category matching is `matchElementCategories()` in `public/project-data.js` (shared by server and browser). Nothing is written to Zoho.

## 2026-12-05 — pin chats from the list
- **Chat:** right-click a channel or a person in the side panel (Chat, Channels, Pins or search results) for **Pin to Pins** / **Unpin from Pins** and **Open**. Pinned chats show a small 📌 in every list. The pin button and the ⋯ menu in a chat's header still work.
- **Technical:** the menu reuses `messageMenu()`; rows carry `data-key` (`channel:<id>` / `dm:<user>`), the same key as `POST /api/chat/pin-chat`.

## 2026-12-05 — Task list as the third column
- **Chat:** when the Task list is open, two chats stay and the Task list takes the place of the third one, at the same width. The third chat is kept and comes back when the list closes. A chat picked on the left while the list is open goes into one of the two visible columns.
- **Technical:** `studio.css` sizes the list as one of three equal columns (`calc((100% - 24px) / 3)`); `select()` in `chat.js` uses two columns while the list is open.

## 2026-12-05 — only the administrator creates and deletes channels
- **Chat:** creating channels (including element channels such as DT's) and deleting channels is for the administrator only. Other people do not see the + buttons or Delete. They still write in every channel, rename channels, pin chats and use direct messages.
- **Technical:** `addChannels`, `addProduction` and `remove` in `chat.mjs` check that the person has the Admin role (the accounts in `CEG_ADMIN_ACCOUNTS`; on a single computer its owner) and answer 403 otherwise; `tree` returns `canManage` for the buttons. Test people: "You" is the administrator.

## 2026-12-05 — CEG One Studio design: new menu, header, themes and Chat
- **Everywhere:** the left menu is a narrow strip of icons (the name shows when you point at an icon). The header is a dark brand strip with moving blue light lines, the page name, the Zoho update badge (smaller), and your profile in a blue block on the right; its menu shows your login, where the data lives, the version and Sign out. The Export CSV button is removed from the header. The pages Project overview, Calendar, Team and the others keep their own content as before.
- **Themes:** Light, Dark or Hybrid (dark frame, light chats) — switch in the header; each computer remembers its choice. Moving lines stop when Windows is set to reduce motion.
- **Chat side panel:** the CEG One logo on top, then **Chat** (your direct messages, latest first, with unread counts), **Channels** (the company and project tree, with Tasks and Issues) and **Pins** (chats you pinned with the pin button in a chat's header — only you see them). Typing in the search box filters chats and people; Enter searches all messages and files; Ctrl+K jumps to it. Open chats show their column number.
- **Three columns:** each has an icon, name, column number and path, a pin, a ⋯ menu (open project, pin, rename, search, close, delete) and its own message box. The column you work in has a light frame; a chat picked on the left fills a free column or replaces the active one. Unsent text in each column is kept. Project channels show a line with Open project.
- **Messages:** yours on the right in a blue bubble, everyone else's on the left; the name keeps its colour. Right-click still opens reply, reactions and the other actions.
- **Task list:** opens from the Task list button in the header (with the number of your open tasks) as a panel on the right; the three chats make room for it. × or Esc closes it. The old "Show task list panel" button in the side panel is gone.
- **Fixed:** a column with an element channel (e.g. DT's under Production) is no longer dropped after reloading the page.
- **Technical:** migration 7 `chat_pinned` (personal pins, logged in the Activity log, removed with a deleted channel); `POST /api/chat/pin-chat`; `tree` returns `pins` and each direct message's `last` time. New `public/studio.css`, `public/theme.js` and the logo `public/ceg-one-logo-transparent.svg` (black background made transparent with an SVG filter). No inline styles: the mouse position for the glow is set through `style.setProperty`.

## 2026-12-04 — message menu on right-click, like Telegram
- **Cleaner messages:** a message in Chat shows only the name, time, ticks and text (plus its quote, files and reactions). The small buttons above every message are gone.
- **Right-click a message** (or press the menu key on a selected message, or hold a finger on a touch screen): a row of reactions on top, then Reply, Edit, Pin / Unpin, Copy text (or the selected part), Forward, Create task, Create issue and Delete. Edit and Delete appear only on your own messages. Esc or a click elsewhere closes it.
- **Technical:** `messageMenu()` in `public/chat-extras.js`; the menu presses the message's own hidden buttons, so each action still has one code path. Task replies and Issues keep their buttons.

## 2026-12-04 — Chat like a messenger
- **Reply:** ↩ over a message quotes it above your answer; a click on the quote scrolls to the original. Esc cancels.
- **Reactions:** ☺ over a message opens 👍 ❤️ 😂 ✅ 👀 🙏 🔥 😮; the counts show under the message, the mouse shows who. A second click takes your reaction back.
- **Files of any type:** 📎 Attach (or drop files on the conversation, or paste) sends PDF, DWG, IFC, Excel, Word, ZIP…, up to 5 files of 10 MB each and 20 MB per message. Pictures show in the message; other files are cards that download. One picture alone is still sent as an image in the message.
- **Search:** the box at the top of the Chat panel finds words in messages and file names in all channels and in your own direct messages (the newest 60). A click opens the conversation at that message.
- **Pinned messages:** 📌 pins a message for everyone in the conversation; the yellow bar at the top lists them, a click jumps to the message, × unpins. Logged in the Activity log.
- **Forward:** ↪ sends a copy (text, image, files) to another channel or person, with an optional comment; the copy says "Forwarded from" the first author.
- **Online and typing:** a green dot by people who have CEG One open (in Direct messages and next to the name in a direct conversation), and "Vadim is typing…" under the messages.
- **Reading older messages:** a conversation no longer jumps to the bottom when it is redrawn while you are reading higher up.
- **Technical:** migration 6 adds `chat_messages.reply_to`, `forwarded_from`, `pinned_at`, `pinned_by` and the tables `chat_reactions`, `chat_files` (base64 in the database, so backups, the copy to PostgreSQL and the server include them). New routes `/api/chat/message/react|pin|forward`, `/api/chat/search`, `/api/chat/file`, `/api/chat/typing`, `/api/chat/live`. Files are served as downloads (`application/octet-stream`, `attachment`) except PNG/JPEG/GIF/WebP pictures, and only to people who can see the conversation. Online and typing are kept in memory only. `public/chat-extras.js`.

## 2026-12-04 — @ suggestions, names and @handles, lighter message box
- **@ like in messengers:** typing `@` (or `Task@`) in Chat or Issues opens a list of people under the box; `@all` (everyone in the channel) is on top in channels. Arrows or the mouse choose, Enter or Tab inserts, Esc closes. The row of @name / Task@name buttons under the box is gone; a short hint stays.
- **@all:** a Chat message with `@all` in a channel notifies everyone who has Chat open (pop-up and Windows notification).
- **Names and @handles (Users & access):** the administrator gives each person the name shown everywhere (e.g. Vadim instead of the domain name OVV) and the @handle (e.g. @vadim). The person's old @handle keeps working, so earlier messages and tasks still point at them, and a new sign-in name from AD no longer replaces the given name. The top bar shows the given name. People appear on the page from their first visit.
- **Message box:** a thin light border with a soft blue glow when typing, instead of the thick black frame.
- **Technical:** migration 5 adds `people.display_name` and `people.handle` (the id stays); `people.rename()` (checked, unique, reserved words refused, logged as kind `people`) and `byHandle()`; `POST /api/access/person` (Admin); mentions, Task@ and notifications accept the id or the handle; `public/mention.js` (`attachMentions`, `mentionMarkup`).

## 2026-12-04 — read ticks in Chat
- **Ticks on your messages:** one grey ✓ means sent, not read yet; two blue ✓✓ mean read. In a direct message that is the other person; in a channel at least one person, and the mouse over the ticks shows who ("Read by …").
- **Read** means the person opened that conversation after the message arrived (the same moment the unread count clears). Older messages get ticks too, from what people have already opened.
- **Technical:** `chat.messages()` adds `readBy` (from `chat_reads`, no schema change) to your own messages; `public/chat.js` draws the ticks and re-renders when they change.

## 2026-12-04 — Windows notifications while you work in other programs
- **Fix:** Windows notifications came only for a background tab or a minimised browser. When CEG One was open but behind another program (Outlook, Tekla…), the browser still counts the page as visible, so nothing appeared in Windows. They now come whenever CEG One is not the window in front.
- **🔕 at the top:** while Windows notifications are off, a bell with a slash next to the Issues bell turns them on (also after "Not now"). If the browser blocks them, it explains how to allow them for the site.
- **Still needed:** the browser stays open with CEG One in a tab or app window. On the server, Edge must not put the site to sleep (Settings → System and performance → never put these sites to sleep, or the `SleepingTabsBlockedForUrls` policy for `https://ceg-one.ceg-ukr.local`), and Windows "Do not disturb" hides them.
- **Technical:** `windowsState()` and `away()` in `public/notify.js` (away = `document.hidden` or no `document.hasFocus()`); card countdown waits while away.

## 2026-12-04 — clearer "No access" when IIS sends no usable account
- **No access page:** when IIS passes an account name that is not `DOMAIN\login`, the page now shows what IIS sent; when it sends nothing, the page says so and points IT to the site's authentication settings. Found on the first start of the office server, where the page only said "Expected DOMAIN\login".
- **IT guide:** SERVER_SETUP step 2W lists what each refusal means and how to check the service through `/api/health`.
- **Technical:** `unreadable(raw)` in `windows-auth.mjs`; control characters are replaced, and long values cut to 80 characters.

## 2026-12-04 — the server runs CEG One as a Windows service
- **Service:** on the server, CEG One runs as the Windows service `CEGOne` ("CEG One") under `CEG-UKR\svc-cegone`, as IT asked; no batch logon right is needed.
- **update.ps1:** uses the service (Stop-Service / Start-Service); the scheduled task only on the director's PC; never starts production as the person running the update (Zoho secrets belong to the service account, and new files in data\ would get the wrong owner). It stops the app and waits for the port before copying the database and switching code, so the copy is consistent and `npm ci` never changes files of a running app. Start failures roll back. New `-ServiceName`/`-TaskName`.
- **Health check:** `GET /api/health` answers without sign-in; `update.ps1` used `/api/state`, which needs sign-in on the server, so every server update would have rolled back.
- **IT guide:** rights for the service account, `CEG_CONFIG_FILE` in data\ so the app writes only there, install as administrator.

## 2026-12-04 — CEG One logo
- **Logo:** the CEG One logo (building of lines, "CEG One") is at the top of the sidebar and on the sign-in and "No access" pages; the CEG-UKRAINE logo stays smaller below it.
- **Tab icon:** the browser tab and Windows notifications show the building mark (`public/ceg-one-mark.svg`).
- **Technical:** `public/ceg-one-logo.webp` (served as image/webp, open before sign-in); the picture's black margins are trimmed in CSS.

## 2026-12-04 — pop-up notifications
- **Cards on the right:** a new Issues notification (mention, assignment, reply…), a direct message in Chat, or a Chat message that mentions @you appears as a card at the top right with who, where and the first words. A click opens the issue or the conversation. Cards fade after 10 seconds (they wait while the mouse is on them or the page is not in view); up to 4 at a time. Opening the app does not replay older messages; the bell still lists them.
- **Windows notifications:** once, the app offers "Turn on"; after the browser's permission, a Windows notification appears while CEG One is in a background tab or the browser is minimised. It needs the browser to stay open with CEG One in a tab, and an https address (the office server) or this PC. Background tabs are checked about once a minute by the browser.
- **Closed Chat tab:** a person whose Chat tab is closed gets no Chat pop-ups; Issues still notify.
- **Technical:** `notify.mjs` and `GET /api/notify?d=&c=` (cursor over `dialog_notifications` and `chat_messages`), `public/notify.js` (cards, Notification API, tag per item so several tabs show one Windows notification). Polled every 15 seconds.

## 2026-12-04 — Windows domain sign-in and Users & access
- **Sign-in:** on the office server (`https://ceg-one.ceg-ukr.local`), people are recognised by their Windows domain account, as proposed by IT. Domain PCs need no extra sign-in. Only members of one AD group get in (`CEG_ACCESS_GROUP`); anyone else sees "No access to CEG One" with the reason.
- **Roles:** only the director is Admin (`CEG_ADMIN_ACCOUNTS`). Everyone else is a Planner with every tab open.
- **Users & access (new, Admin only):** everyone who has opened the app, with a role (Planner or Viewer) and tabs to open or close: Calendar schedule, Team, Chat, Activity log. Changes apply at once, are refused by the server for closed tabs too, and appear in the Activity log. Zoho connection is now visible to the administrator only.
- **Top right:** shows the person and role (hover: account and e-mail). "Sign out" is shown only with Microsoft 365 sign-in, because the browser would sign in again by itself.
- **Audit:** the name and e-mail come from AD (displayName, mail); @handles are built as before. One sign-in entry per person per 12 hours.
- **Technical:** new `windows-auth.mjs` (`CEG_AUTH=windows`) and `access.mjs` (table `access`, migration 4; `/api/access`, Admin only; `version` check, 409). The `X-CEG-User` header from IIS is trusted only from 127.0.0.1, and the mode refuses to start unless `CEG_LISTEN=127.0.0.1`; other domains are refused (`CEG_WINDOWS_DOMAIN`). AD is read through ADSI in Windows PowerShell as the service account, with LDAP-escaped values passed in environment variables; nested groups via LDAP_MATCHING_RULE_IN_CHAIN; answers cached 5 minutes (failures 30 s). Microsoft 365 sign-in is unchanged. IT steps: SERVER_SETUP step 2W.

## 2026-12-04 — the app is now called CEG One
- **Name:** CEG Project Control is renamed **CEG One**: browser tab, sidebar, logo, sign-in pages, messages and the IT guide. The example server address is now `ceg-one.<domain>`.
- **Unchanged on purpose:** the Windows scheduled task keeps the name "CEG Project Control" (autostart and `update.ps1` use it), as do the project folder, the GitHub repository and the technical id `ceg-project-control`. Data and settings are not affected.

## 2026-12-04 — PostgreSQL support (phase 4, code)
- **Database:** the app can store its data in PostgreSQL (Supabase or IT's server) instead of the SQLite file. Nothing changes until an address is set; production stays on SQLite for now. The sidebar shows which database is in use.
- **Moving data:** `npm run copy-to-postgres` copies everything from SQLite in one transaction and checks every table row by row. Tried on a copy of the real data: complete and identical.
- **Connection string:** `npm run set-database-url` saves it encrypted (DPAPI); on a server, `CEG_DATABASE_URL`. `CEG_DATABASE_CA` turns on certificate checking.
- **Technical:** new `db.mjs` (one async interface for SQLite, PostgreSQL and PGlite) and `schema.mjs` (numbered migrations in `schema_migrations`); all stores are async; portable SQL only. Two packages with written reasons: `pg` and `@electric-sql/pglite`. `npm run check` runs every test on SQLite and on PostgreSQL. `update.ps1` and CI install packages with `npm ci`.
- **Concurrency:** write transactions take turns on both databases, and a call from outside an open transaction waits for it, so two people saving at once still get the 409 protection.

## 2026-12-03 — real people in Chat and Dialogs
- **People:** the built-in test users (You, Test Master, Vadym) are removed. Chat and Dialogs use the signed-in person on the server, or the one local user on the single PC. The local user's name is set by `CEG_LOCAL_USER`, by default the Windows account name.
- **Security:** the browser can no longer choose who it writes as; the server sets it.
- **Data cleanup:** the test content was deleted from the working database (3 issues with 19 messages, 37 chat messages, 6 tasks, 3 direct chats); channels were kept. The copy made before the cleanup is in `data/backups/updates/`.

## 2026-12-03 — server version with Microsoft 365 sign-in (phases 1–2, code)
- **Server settings:** the app can run on the company server: `CEG_LISTEN`, `CEG_PUBLIC_URL`.
- **Sign-in:** Microsoft 365 sign-in (`CEG_AUTH=entra`) with Viewer / Planner / Admin roles; the person's name, role and Sign out appear in the header.
- **Audit:** Activity log and project notes show who made each change; sign-ins are logged.
- **Safety:** the app will not start on a network address without sign-in.
- **Docs:** IT guide in [SERVER_SETUP.md](SERVER_SETUP.md); the Entra secret is saved encrypted with `scripts/set-entra-secret.mjs`.
- **Single-PC version:** unchanged when these settings are not set.

## 2026-12-03 — engineering base (phase 0)
- Code is in the private GitHub repository `vadymvezel/ceg-project-control`; every version can be restored.
- Development (port 8766) and test (port 8767) environments with their own databases and a coloured ribbon; production unchanged (port 8765).
- `npm run check`: syntax, all tests, a private-file and secret scan, and a dependency audit. GitHub runs the same check on every push; CodeQL and Dependabot are configured.
- `update.ps1`: safe update with a database copy and automatic rollback.
- Documentation in `docs/`, plus development rules in `CLAUDE.md`.
- Fixed the outdated HTTP test: the portfolio calendar now also returns project sections.

## 2026-12 — pilot baseline (commit ae839e7)
- **Team tab:**
  - planned work by Erection section and Production category, with a weekly load per person;
  - holidays, including the Ukrainian public holidays checklist, and time off;
  - grouping and sorting by project, copying assignments with Ctrl+drag or Duplicate;
  - thin bars for background work, and Fit all.
- **Package statuses:**
  - Submitted → IFC, Done → For Approval, On hold → HOLD (CEG);
  - new statuses: Re-submitted, HOLD (A/E);
  - project health gains HOLD (Sub) and HOLD (A/E);
  - old values are converted automatically.
- **Calendar:** project rows grow so the Submitted line is no longer clipped.
- **Dialogs and Chat.**

## 1.1 — technical changes
See the "Version 1.1" section of [../README.md](../README.md): automatic backups, faster portfolio calendar, Activity log views.
