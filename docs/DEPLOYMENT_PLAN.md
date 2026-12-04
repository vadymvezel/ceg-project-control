# Plan: from one PC to the company server

Goal: everyone at CEG-UKRAINE opens the app from the company server, signs in with their Microsoft 365 account, and works with the same data. Each phase ends with working software; the pilot continues throughout.

## Phase 0 — engineering base (done, December 2026)
- Private GitHub repository `vadymvezel/ceg-project-control`.
- Development, test and production environments with separate databases ([ENVIRONMENTS.md](ENVIRONMENTS.md)).
- `npm run check`: syntax, tests, secret scan and dependency audit, run locally and in GitHub CI. CodeQL and Dependabot are configured.
- `update.ps1`: update with a database copy and automatic rollback.
- Documentation in `docs/`, plus rules for development in `CLAUDE.md`.

## Phases 1–2 in the app (done, December 2026)
The code for the server version and for Microsoft 365 sign-in is ready and tested against a simulated Microsoft sign-in. The following settings come from environment variables, and the single-PC version is unchanged when they are not set:
- the listen address and the public URL;
- Entra ID sign-in (OIDC + PKCE) and sessions;
- Viewer / Planner / Admin roles from Entra app roles;
- the person's name in the audit log and in notes;
- refusal to start on the network without sign-in.

IT follows [SERVER_SETUP.md](SERVER_SETUP.md). Chat and Dialogs use the signed-in person.

## PostgreSQL in the app (done, December 2026)
The app runs on SQLite (today's single PC) or on PostgreSQL (Supabase or IT's PostgreSQL), chosen by one setting; the code is the same. Every test runs on both. `npm run copy-to-postgres` moves the data and proves the copy identical table by table; it was tried on a copy of the real data (49,629 Zoho records, 33,200 log entries, 48 Team assignments): all tables identical, and all 98 compared screens and exports gave the same answers on both databases. Production stays on SQLite until the planned switch.

What is needed to switch: Supabase projects (EU region) for production and test, or a PostgreSQL database from IT; the connection strings are entered by the director or IT ([ENVIRONMENTS.md](ENVIRONMENTS.md)), never sent in chat.

## Phase 1 — run on the company server
Questions for IT:
- **Server.** Is it Windows or Linux, and what are its name or address?
- **Node.js.** Can Node.js 24+ be installed?
- **Service account.** The app needs a Windows service or a scheduled task under a service account.
- **Network.** We need a port reachable inside the office or VPN only, and an internal DNS name such as `ceg-one.<domain>`. HTTPS needs a certificate from the company CA or a reverse proxy (IIS / nginx).
- **Backups.** The `data/` folder must be included in server backups.

Changes in the app:
- The listen address and allowed `Host` come from settings instead of the fixed `127.0.0.1`.
- Zoho OAuth gets a new redirect URI for the server address, registered in Zoho API console.
- Production lives in its own clone; the test environment runs on the same server on another port.

**Until phase 2 is done, nobody has their own sign-in.** Access is limited by the network only, so keep the pilot to the office/VPN.

## Phase 2 — Microsoft 365 sign-in and roles
- IT registers an app in Microsoft Entra ID (the company tenant):
  - redirect URI: `https://<server>/auth/callback`;
  - single tenant;
  - scopes: `openid profile email`.
- IT stores the client secret on the server, outside the repository.
- The app signs users in with OpenID Connect (authorization code + PKCE) and uses a session cookie (HttpOnly, Secure, SameSite).
- Roles come from Entra ID groups:
  - **Viewer** reads everything;
  - **Planner** also edits statuses, forecasts and Team;
  - **Admin** also manages Zoho and settings.
- Every audit log entry records who made the change.

## Phase 3 — audit and reporting
- Activity log filters by person, plus a CSV export for audits.
- The log records sign-ins, failed sign-ins and permission denials.

## Phase 4 — database and mobile
- **PostgreSQL:** the code is ready (see above); the switch is a setting plus one data copy.
- **PWA:** install on phone or desktop, with a read-only offline view.

## Decisions needed
| Decision | Who | Recommendation |
|---|---|---|
| Server: Windows or Linux, and how it is reached | IT | Windows server with IIS reverse proxy and company certificate |
| Windows domain sign-in: IIS site, AD group, administrator account | IT | Group `CEG-One-Users`; `CEG_ADMIN_ACCOUNTS` = the director; roles and tabs then on Users & access ([SERVER_SETUP.md](SERVER_SETUP.md) step 2W) |
| Database | Director + IT | Supabase (EU) or IT's PostgreSQL; switch together with the move to the server |
| Who may update production | Director | One named person runs `update.ps1` after a test check |
