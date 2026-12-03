# Changelog

Newest first. Each entry says what changed for users, then technical notes.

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
