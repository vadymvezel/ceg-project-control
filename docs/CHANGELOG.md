# Changelog

Newest first. Each entry says what changed for users, then technical notes.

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
