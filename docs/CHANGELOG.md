# Changelog

Newest first. Each entry says what changed for users, then technical notes.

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
