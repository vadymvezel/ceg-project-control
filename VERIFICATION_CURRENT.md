# Verified update · 18 November 2026

- All 23 selected real projects loaded through the application's own Zoho OAuth.
- All source Time Log totals and mapped element registers reconciled to the stored project totals.
- Every manual record present before the expansion is preserved exactly. Existing notes are preserved. Two later user-created manual records also remain in the local database and audit log.
- DEMO removed from the visible interface and HTTP behavior, including older DEMO URLs.
- 35 automated checks pass.
- Windows browser checks used a separate temporary SQLite database: an inline Foundation status and planned date persist after reload without opening the full window; a project name opens information with no editable planning fields; clicking its row opens full editing; saving Client and Masters preserves the other statuses and dates.
- Real-data browser checks confirm production category drill-down (Beams: 28 elements) and the wide dated project-notes panel. No test comments or status changes were written into the working database.
- Rolling API throttling is recognized, requests are paced, and updates resume automatically after the provider's pause.
