# Working rules for this repository

CEG One (formerly CEG Project Control) is used daily by CEG-UKRAINE staff. Real project data, Zoho access and manual planning must never be put at risk by development work.

## Environments
- **production** (port 8765, `data/`) is real data. Never test, experiment or write test records there.
- Build and try changes in **development** (`npm run copy-data:dev`, then `npm run dev`, port 8766).
- Check a release in **test** (`npm run copy-data:test`, then `npm run test-env`, port 8767) before it goes to production.
- See [docs/ENVIRONMENTS.md](docs/ENVIRONMENTS.md).

## Every change
1. Work on a branch or in small commits on `main`; one topic per commit, with a message that says why.
2. Add or update tests in `tests/` for every behavior change.
3. `npm run check` must pass (syntax, all tests, no secrets or private files tracked, dependency audit).
4. Update the documentation in `docs/` in the same commit: [docs/CHANGELOG.md](docs/CHANGELOG.md) always, and the architecture, security or environment pages when they are affected.
5. Production is updated only with `update.ps1`, which backs up the database, runs the check, and rolls back automatically if the new version fails.

## Never
- Commit `data/`, `config.local.json`, `*.dpapi`, databases, `.env` files, tokens, client secrets or passwords. Secrets go into the user's protected stores, never chat or source.
- Delete or overwrite real planning data (Team assignments, time off, holidays, manual fields, notes, forecasts) to make a test pass.
- Write to Zoho. The connection is read-only by design.

## Code conventions
- Node.js built-in modules (`node:sqlite`, `node:http`, `node:test`) plus `pg` and `@electric-sql/pglite` for PostgreSQL; no other third-party packages without a reason written in docs/SECURITY.md.
- Database access goes through `db.mjs` and is `async`. SQL must run on SQLite and PostgreSQL: `?` placeholders, `INSERT … ON CONFLICT`, `LOWER(x) LIKE LOWER(?)`, the column `"user"` quoted, `ORDER BY` whenever order matters, no SQLite-only functions. Writes that belong together go in `db.tx`. `npm run check` runs the tests on both databases.
- `public/*.js` modules are shared by the server and the browser; validation lives there so both sides apply the same rules.
- The Content Security Policy forbids inline styles: set geometry through `el.style` in code, never `style="…"` in markup.
- Schema changes are additive and go in a new numbered migration in `schema.mjs` (never edit one that has run), so a rollback to the previous version still runs on the newer database.
- Edits by several people are protected by a `version` column and HTTP 409 on conflict; every data change is written to the `events` audit log.
