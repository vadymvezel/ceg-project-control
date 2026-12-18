# Security

## Secrets and private data

| What | Where | In git? |
|---|---|---|
| Zoho client ID/secret, OAuth tokens | `data/oauth-client.dpapi`, `data/oauth.dpapi`, encrypted with Windows DPAPI for the Windows account | No |
| Project data, planning, messages | `data/ceg.sqlite` and backups, or the PostgreSQL database | No |
| PostgreSQL connection string (contains the password) | `CEG_DATABASE_URL` in the server's protected settings, or `data/database-url.dpapi` (DPAPI) | No |
| Local settings | `config.local.json` | No (example: `config.example.json`) |

`.gitignore` excludes these files, and `npm run check` fails if any of them is tracked or if a file contains something that looks like a Zoho or GitHub token or a private key. Test files use obviously fake values such as `private-test-secret`.

Never paste secrets into chat, issues or source code. Whoever owns the account creates the GitHub, Microsoft 365 / Entra ID and database secrets and enters them into protected storage.

## Access

- **Today:** the app listens only on `127.0.0.1`, so only the PC it runs on can open it. Every Windows user of that PC who can open the browser can use it. There is no per-person login yet.
- **Office server (chosen):** Windows domain sign-in, `CEG_AUTH=windows` ([SERVER_SETUP.md](SERVER_SETUP.md), step 2W). IIS authenticates the person (Kerberos/NTLM) and always overwrites the `X-CEG-User` header with `DOMAINlogin`. The app accepts that header only on requests from 127.0.0.1 and refuses to start in this mode unless it listens on 127.0.0.1, so only IIS on the same server can send it. Only accounts of `CEG_WINDOWS_DOMAIN` are accepted. Only members of one AD group (`CEG_ACCESS_GROUP`, nested membership counts) get in; the app reads membership, name and e-mail as its own service account through ADSI, with no stored password, and re-reads them every 5 minutes. Admin is only the accounts in `CEG_ADMIN_ACCOUNTS` (server settings, set by IT); everyone else is a Planner with only Chat open until the administrator opens more tabs (or sets Viewer) on Users & access. A closed tab is refused by the server too, not only hidden. Project overview, Calendar schedule and Team can also be *view only*: the server refuses every change that belongs to that tab (Team and schedule routes; for Project overview every other non-chat change — project fields, statuses, Production files, sheets, sync) with 403, while reading and talking stay open; choosing the modeller of a control number (`/api/element-files/assign`, a message to that person) counts as talking. So does On hold on control numbers (`/api/element-files/hold`, which sets only that flag and is logged). New people start with Chat open and Project overview and Team view only. Everyone may change their own birthday and their own time off through `/api/profile/team/*` whatever their role or tab access; the server takes the person from the sign-in (matched to the Team name), never from the request, and refuses someone else's record. The app cannot make anyone Admin; access changes use the `version` check (409) and are logged with before and after values. Each person gets a CSRF token tied to their account. There is no sign-out (the browser signs in again by itself). `CEG_WINDOWS_DIRECTORY_FILE`, a stand-in directory for tests, is refused in production.
- **Alternative:** Microsoft 365 (Entra ID) sign-in, configured by IT ([SERVER_SETUP.md](SERVER_SETUP.md)). It uses OIDC with PKCE and checks the issuer, tenant, audience, nonce and expiry of the ID token. Sessions are kept server-side in the database; the browser holds only a random token in an HttpOnly, SameSite=Lax cookie (Secure on https), stored as a SHA-256 hash, valid for 12 hours. Each session gets its own CSRF token. Roles come from Entra app roles: Viewer, Planner, Admin.
- Direct messages are opened only by their two people (403 for everyone else, the Admin too); private group conversations only by their members. They are protected in transit by HTTPS but stored unencrypted in the database and its backups, so whoever administers the server can read them: keep the `data` folder and backups to the service account and use disk encryption (BitLocker) on the server. The events log (Activity tab) never quotes the text of a chat message.
- Chat channels are created and deleted only by Admin (the server refuses everyone else with 403 and the buttons are hidden for them). Everyone can write in channels, rename them, and use direct messages.
- `/api/timesheet` is open to every role, like Chat: a person reads and changes only their own rows (another person's row is refused with 403); everyone's week (`/api/timesheet/team`, `/team-month`, export with `all=1`), a project's hours (`/api/timesheet/summary`, `/api/timesheet/history` — who logged the hours of a mark and when) and the timesheet settings (`POST /api/timesheet/settings`) are for administrators only. Hours are never sent to Zoho.
- `POST /api/prefs` (a person's own Project overview settings) is open to every role, like Chat: it writes only to the signed-in person's own row, accepts only known keys and at most 16 KB.
- `POST /api/profile/avatar`, `/api/profile/status` and `/api/profile/presence` are open to every role and change only the signed-in person's own row. A photo must be a PNG, JPEG or WebP whose bytes say so (an SVG or a renamed file is refused), at most 256 KB; it is served only with its own image type, `nosniff` and the usual CSP. The app manifest embeds its PNG icons as `data:` addresses (`manifest.mjs`) because IIS answers 401 to icon requests without the Windows sign-in; the icons are the public CEG One logo.
- Uploaded Excel files (element register) are read by our own parser (`xlsx.mjs`, Node `zlib` only, no macros run: .xlsm is read as data), limited to 15 MB, stored in the database and served back only as a download (`Content-Disposition: attachment`). Adding or changing them needs the Planner role; the one exception is the Plates file, which the people the administrator gave the BIM Support role in that project may also add (`/api/element-files/plates-upload`, checked in `server.mjs` per project, logged in the events like any other file).
- Moving drawing PDFs between folders of a project's `~Production` is the only write to the projects share, and only for **Admin** (`/api/element-files/move…` is in `adminPaths` in `auth.mjs`; the button is shown to Admin only). A preview comes first and the person confirms. A move stays inside the project's `~Production` (`safePdfPath` for source and target), goes only into a folder that already exists, and never replaces a file silently: the target name is claimed with an exclusive create (`wx`) before the rename. A PDF of the same name is replaced only when the Admin ticks **Replace** for that file after seeing both; the old one is first moved to the `Void` folder next to it (never deleted; Void is skipped when PDFs are read) and comes back with **Move back**. Redmark files are not offered for moving. Every moved file is written to `drawing_moves` and the events log, and a batch can be moved back. For moves the server account needs write access to the share; without it moves fail and nothing else is affected.
- Apart from moves, drawing PDFs are only read from the projects share. `/api/element-files/pdf` serves a file only if its resolved path lies inside that project's `~Production` folder and ends in `.pdf` (`safePdfPath`); the project is looked up in the **project folders** an Admin sets on the Zoho connection page (`/api/element-files/project-folders`, Admin only, logged with before and after, `version` check), or in `CEG_DRAWINGS_ROOT` (one folder or several separated by `;`), which overrides them; with neither, `Z:\01) Projects in Progress`. Only full paths are accepted, no `..`. Server addresses are kept in the database or the server settings, not in the source code. The server account needs read access to these folders (and write access for moves).
- `GET /api/elements?pdf=1` (Calendar › Project details) only reads the same `~Production` folder list to say which marks have a PDF; it returns folder stages, never file contents or paths.
- The app refuses to listen on a network address without sign-in.
- The owner of a drawing PDF (the Windows account that saved it) is read to show who drew a mark nobody was assigned: `pdf-owners.mjs` starts `powershell.exe -NoProfile -NonInteractive` with a fixed script and passes only the file paths, one per line on its input (never on the command line); it only reads the owner and changes nothing. Off Windows, or without the right to read it, nothing is shown.
- Floor plans (DXF) are only read from the projects share, from the project's own folder: `/api/element-files/plan` serves a plan only for a path inside that folder that ends in `.dxf` and has no `..` (`safePlanPath`). The file is parsed as text; nothing in it is run or followed. Comments kept on a plan (`/api/element-files/plan-note`, `/plan-note-remove`) are in `talkPaths` (every role, like the chat they are sent to), written to the events log and guarded by `version`.
- A person sets only their own e-mail (`/api/profile/email`); signed-in colleagues can read it, as the sign-in e-mail before. The start date with CEG (`/api/team/start`) is written by the administrator only and seen by everyone who sees Team. The audit log says that an e-mail changed, not the address.
- Control numbers are read out of the drawing PDFs of 26545 on the server with PDF.js (script evaluation off), in a worker thread without access to the app or its database; the files are never changed.
- Zoho access is read-only (`*.READ` scopes); the app cannot change Zoho.
- The Zoho update also reads the time logs of the internal project CEG-UKRAINE (vacation, sick, time off, education, admin) with the same read-only scopes. Only the date, hours, person and task name are kept (no notes). `GET /api/schedule/office-hours` belongs to the Calendar schedule tab and returns hours per week and the number of people, never names of who was away.
- For the same chart it reads the time logs of the Zoho projects the app does not follow, with the same read-only scopes; only the date, hours, person and project name are kept.
- Zoho Cliq is read only to move old conversations into Chat: the scopes `ZohoCliq.Channels.READ`, `ZohoCliq.Messages.READ` and `ZohoCliq.Attachments.READ` are asked for only when the administrator presses **Allow reading Cliq**, and `cliq.mjs` sends only GET requests. `/api/cliq/` is in `adminPaths` (Admin only). A read is kept as a bundle in `data/cliq/` (messages, people's names and e-mails, pictures and files of up to 10 MB): like the database it is private data, never in git; a downloaded bundle must be handled the same way and deleted when the import is done. An upload is accepted only if it is a CEG One Cliq bundle (up to 80 MB) and is stored under a name the server makes.

## Request protection

- `Host` header check, which blocks DNS rebinding.
- Origin check plus a per-start CSRF token on every state-changing request.
- The CEG plugin in Revit ([REVIT_PLUGIN.md](REVIT_PLUGIN.md)) goes through the same protection, with no exception: it signs in with the person's Windows account through IIS, reads the person's CSRF token from `GET /api/revit/next` (a cross-site page cannot read that answer) and sends it with `Origin` on its POSTs. It sees, takes and closes only that person's tasks; the plates of a task are taken from the Audit on the server, never from the request. No WebSocket and no new package.
- A strict Content Security Policy, plus `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- Optimistic locking (`version`, HTTP 409) so that one user cannot silently overwrite another's change.
- Files attached in Chat are given only to people who can see the conversation (direct messages only to its two people). They are always downloaded (`application/octet-stream`, `Content-Disposition: attachment`), never shown as a page of the site; only PNG, JPEG, GIF and WebP pictures open in the browser. File names are cleaned of path and control characters. Limits: 5 files, 10 MB each, 20 MB per message.

## Audit log

Every user change and every sync is written to the `events` table (Activity log screen):
- manual fields;
- notes;
- forecasts;
- Team assignments, time off and holidays;
- backups;
- errors;
- audits of marks (recorded by an Admin only, `POST /api/element-files/audit-record`) and the employees' ticks on their remarks.

Each entry stores the old and new values. In the server version, each entry also records who made the change (`events.actor`), and sign-ins and sign-outs are logged.

## Automated checks

| Check | When | Tool |
|---|---|---|
| Syntax, tests, private files, secret patterns, `npm audit` | every `npm run check`, every push (GitHub Actions CI) | `scripts/check.mjs` |
| Static code security analysis | every push and weekly | GitHub CodeQL (`.github/workflows/codeql.yml`) |
| Vulnerable or outdated dependencies and GitHub Actions | weekly | Dependabot (`.github/dependabot.yml`) |
| Leaked secrets in pushed code | every push | GitHub secret scanning (turn on under Settings → Code security) |

Third-party npm packages are kept to a minimum to limit supply-chain risk. Each one needs a written reason here, versions are pinned in `package-lock.json` and installed with `npm ci`, and `npm audit` runs in every check:

| Package | Why |
|---|---|
| `pg` | The standard PostgreSQL client for Node.js; Node has no built-in one. Needed for the server database (Supabase or IT's PostgreSQL). Loaded only when a PostgreSQL address is set. |
| `pdfjs-dist` | Mozilla's PDF.js (Apache-2.0), the PDF engine of Firefox. Draws drawing PDFs into a canvas in the browser for the **PDF overlay** (two versions of a drawing laid over each other); browsers cannot compare PDFs on their own. Only `build/pdf.min.mjs`, `build/pdf.worker.min.mjs` and the standard font files are served (`/vendor/…`, by an explicit list in `server.mjs`); it runs with `isEvalSupported:false`, so the Content Security Policy stays unchanged. Its optional dependency `@napi-rs/canvas` (only for drawing PDFs inside Node) is not needed: install with `npm install --omit=optional`. |
| `@electric-sql/pglite` | Real PostgreSQL compiled to WebAssembly, run inside Node. Lets every test run on PostgreSQL without a database server, and lets a copy of real data be tried on PostgreSQL locally. Not used by production. |

Connections to a PostgreSQL server use TLS, except to `localhost`. Set `CEG_DATABASE_CA` to the provider's CA certificate file (Supabase: Project Settings → Database → SSL certificate) so the server's identity is verified too; without it the traffic is encrypted but the server is not authenticated. Production on a server must set it.

CodeQL and secret scanning on a **private** repository need GitHub Code Security. Without it, CodeQL reports a notice and CI still runs.

## Backups

- **On PostgreSQL** the database server keeps the backups (Supabase: daily backups and point-in-time recovery on paid plans); the app's own snapshots below apply to SQLite.
- **Daily:** a consistent snapshot in `data/backups/auto/`. The last 14 daily snapshots are kept, plus one per month for 6 months. Set `CEG_BACKUP_MIRROR` to also copy each snapshot to another drive.
- **Before every update:** a copy in `data/backups/updates/` (made by `update.ps1`).
