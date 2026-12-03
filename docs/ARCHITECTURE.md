# Architecture

## Overview

```
Browser (public/*.html, *.js, *.css)
   │  HTTP JSON, CSRF token header X-CEG-Token
   ▼
server.mjs  ── Node.js http server, routes, caching, static files
   ├─ store.mjs        projects, manual fields, notes, events (audit log)   ┐
   ├─ schedule.mjs     calendar rows, forecasts, portfolio                  │
   ├─ team.mjs         Team tab: assignments, time off, holidays, people    │  one SQLite file
   ├─ dialogs.mjs      project dialogs                                      │  data/ceg.sqlite
   ├─ chat.mjs         chat                                                 │  (node:sqlite)
   ├─ backup.mjs       daily consistent snapshots                           ┘
   └─ connection.mjs   Zoho OAuth (read-only) and scheduled sync
         └─ zoho.mjs   Zoho Projects REST client, paging, throttling
```

No third-party npm packages: only Node.js built-in modules. Node 24+ (currently run on Node 26).

## Shared rules

Files in `public/` named `*-data.js` (`project-data.js`, `schedule-data.js`, `team-data.js`) are ES modules imported both by the server and by the browser. Validation, status lists, date and load calculations live there so both sides apply exactly the same rules.

## Data

| Table | Content | Source |
|---|---|---|
| `catalog`, `auto` | Zoho projects, tasks, time logs, derived totals | Zoho sync (overwritten) |
| `manual` | Statuses, dates, client override, health (`version` for conflicts) | Users |
| `comments` | Project notes | Users |
| `calendar_forecasts` | Forecast periods per section | Users |
| `team_assignments`, `team_timeoff`, `team_holidays`, `team_people` | Team planning | Users |
| dialogs / chat tables | Messages | Users |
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

`tests/*.test.mjs`, run with `npm test` (built-in `node:test`). The HTTP test starts a real server on a temporary database. `npm run check` adds the syntax check, the private-file and secret scan, and the dependency audit.
