# Environments, updates and rollback

## Three environments

| Environment | Start | Address | Data | Zoho |
|---|---|---|---|---|
| **production** | server: Windows service `CEGOne` ("CEG One"); director's PC: scheduled task "CEG Project Control" (technical name, kept after the rename) or `npm start` | http://127.0.0.1:8765 | `data/ceg.sqlite` | connected, read-only |
| **development** | `npm run dev` | http://127.0.0.1:8766 | `data/dev/ceg.sqlite` | not connected |
| **test** | `npm run test-env` | http://127.0.0.1:8767 | `data/test/ceg.sqlite` | not connected |

The environment is set by `CEG_ENV` or `--env=`; see `environments.mjs`. Development and test pages show an orange "DEVELOPMENT" or purple "TEST" ribbon at the top.

### SQLite or PostgreSQL

Each environment uses its SQLite file until it is given a PostgreSQL address. The sidebar shows which one is in use ("Your computer · SQLite" or "Server · PostgreSQL").

| How | Where the address is kept |
|---|---|
| `npm run set-database-url -- --env=development` and paste the connection string | `<dataDir>/database-url.dpapi`, encrypted for this Windows account |
| `CEG_DATABASE_URL` in the service settings (server) | the server's protected settings |
| `--remove` with the same command | back to SQLite |

The connection string contains the database password: paste it only into your own terminal, never into chat, e-mail or a file in the repository.

Move the data of an environment to its PostgreSQL:

```powershell
npm run copy-to-postgres -- --env=development
```

The copy reads a snapshot of the SQLite file (the file itself is not changed), writes everything in one transaction, and then compares every table row by row; it prints OK or DIFF per table and refuses a target that already has data (`--replace` overwrites it). To try PostgreSQL without a server, use PGlite, PostgreSQL inside Node: `--to=pglite:data/dev/pg`, then start with `CEG_DATABASE_URL=pglite:data/dev/pg`. Production can be copied only with `--production`, at the planned switch.

### Copy real data into development or test

```powershell
npm run copy-data:dev
npm run copy-data:test
```

These commands copy only the database, reading production without changing it. Zoho authorization stays with production, so a copy can never change or re-read Zoho. Stop the target environment first. Its previous database is kept as `ceg.sqlite.<time>.old`.

## How a change reaches production

1. **Develop:** make the change and run `npm run check` locally.
2. **Commit and push to GitHub:** the CI workflow runs the same check on a clean machine, and CodeQL scans the code. Dependabot proposes updates weekly.
3. **Test:** in the test folder, run `.\update.ps1 -Environment test`, then try the change on a copy of real data.
4. **Release:** in the production folder, run `.\update.ps1`.

## update.ps1

`update.ps1` does the following, in order:

1. It refuses to run if files in the folder were edited by hand.
2. It remembers the running version and checks that it can start the app the right way: the Windows service (`CEGOne`, test `CEGOneTest`), else on the director's PC the scheduled task. Production is never started as the person running the update; without a service or task it stops here, before changing anything.
3. It stops the app and waits until its port is free (at most 30 seconds).
4. It saves a database copy to `data/backups/updates/<time>-before-<version>.sqlite` (consistent, because the app is stopped).
5. It switches the code to the requested version: `-Ref`, default `origin/main`, and installs that version's packages exactly as listed in `package-lock.json` (`npm ci`).
6. It runs `npm run check`. If the install or the check fails, it goes back to the previous code and starts that again.
7. It starts the app and checks `/api/health` within 30 seconds.
8. If the app does not answer, it goes back to the previous version, starts it again, and prints the database copy path.

`-ServiceName` and `-TaskName` override the names.

### Roll back to an earlier version on purpose

```powershell
git log --oneline -10
.\update.ps1 -Ref <version>
```

### Restore data

Use this only if an update damaged data; code rollback alone is usually enough. On PostgreSQL, restore the provider's backup (Supabase: point-in-time recovery) instead; the steps below are for SQLite.

1. Stop the app.
2. Copy the chosen file from `data/backups/updates/` or `data/backups/auto/` over `data/ceg.sqlite`.
3. Start the app.

Changes made after that copy are lost. They remain readable in the copy you replaced, so keep it.

## Current state (December 2026)

Production still runs from the development folder on the director's PC (`main` branch). `update.ps1` is meant for the server, where production gets its own clone of the repository that nobody edits by hand. Until then, update by restarting the app (`RESTART.cmd`) after `npm run check` passes.
