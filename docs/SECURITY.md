# Security

## Secrets and private data

| What | Where | In git? |
|---|---|---|
| Zoho client ID/secret, OAuth tokens | `data/oauth-client.dpapi`, `data/oauth.dpapi`, encrypted with Windows DPAPI for the Windows account | No |
| Project data, planning, messages | `data/ceg.sqlite` and backups | No |
| Local settings | `config.local.json` | No (example: `config.example.json`) |

`.gitignore` excludes these files, and `npm run check` fails if any of them is tracked or if a file contains something that looks like a Zoho or GitHub token or a private key. Test files use obviously fake values such as `private-test-secret`.

Never paste secrets into chat, issues or source code. Whoever owns the account creates the GitHub, Microsoft 365 / Entra ID and database secrets and enters them into protected storage.

## Access

- **Today:** the app listens only on `127.0.0.1`, so only the PC it runs on can open it. Every Windows user of that PC who can open the browser can use it. There is no per-person login yet.
- **Server version:** Microsoft 365 (Entra ID) sign-in, configured by IT ([SERVER_SETUP.md](SERVER_SETUP.md)). It uses OIDC with PKCE and checks the issuer, tenant, audience, nonce and expiry of the ID token. Sessions are kept server-side in SQLite; the browser holds only a random token in an HttpOnly, SameSite=Lax cookie (Secure on https), stored as a SHA-256 hash, valid for 12 hours. Each session gets its own CSRF token. Roles come from Entra app roles: Viewer, Planner, Admin. The app refuses to listen on a network address without sign-in.
- Zoho access is read-only (`*.READ` scopes); the app cannot change Zoho.

## Request protection

- `Host` header check, which blocks DNS rebinding.
- Origin check plus a per-start CSRF token on every state-changing request.
- A strict Content Security Policy, plus `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- Optimistic locking (`version`, HTTP 409) so that one user cannot silently overwrite another's change.

## Audit log

Every user change and every sync is written to the `events` table (Activity log screen):
- manual fields;
- notes;
- forecasts;
- Team assignments, time off and holidays;
- backups;
- errors.

Each entry stores the old and new values. In the server version, each entry also records who made the change (`events.actor`), and sign-ins and sign-outs are logged.

## Automated checks

| Check | When | Tool |
|---|---|---|
| Syntax, tests, private files, secret patterns, `npm audit` | every `npm run check`, every push (GitHub Actions CI) | `scripts/check.mjs` |
| Static code security analysis | every push and weekly | GitHub CodeQL (`.github/workflows/codeql.yml`) |
| Vulnerable or outdated dependencies and GitHub Actions | weekly | Dependabot (`.github/dependabot.yml`) |
| Leaked secrets in pushed code | every push | GitHub secret scanning (turn on under Settings → Code security) |

The app has no third-party npm packages, which removes most supply-chain risk. A new package needs a written reason in this file.

CodeQL and secret scanning on a **private** repository need GitHub Code Security. Without it, CodeQL reports a notice and CI still runs.

## Backups

- **Daily:** a consistent snapshot in `data/backups/auto/`. The last 14 daily snapshots are kept, plus one per month for 6 months. Set `CEG_BACKUP_MIRROR` to also copy each snapshot to another drive.
- **Before every update:** a copy in `data/backups/updates/` (made by `update.ps1`).
