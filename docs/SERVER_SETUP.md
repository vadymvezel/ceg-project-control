# CEG One: server setup — guide for IT

This page is for the IT administrator. CEG One is the internal project and team planning app of CEG-UKRAINE (it reads Zoho Projects, read-only). The app is ready for the server; IT completes the steps below. No step needs a code change.

## Two ways to sign in
| | **Windows domain** (`CEG_AUTH=windows`) | **Microsoft 365** (`CEG_AUTH=entra`) |
|---|---|---|
| For | the office network only, e.g. `https://ceg-one.ceg-ukr.local` | office, VPN or internet |
| Who checks the person | IIS, Windows Authentication (Kerberos/NTLM): no sign-in screen on domain PCs | Microsoft sign-in page |
| Roles | entry: one AD group; administrator: set by IT; everyone else Planner, adjusted by the administrator in the app | Entra app roles |
| Steps | 1, [2W](#2w-windows-domain-sign-in), 3, 4, 5, 6 | 1, [2](#2-register-the-app-in-microsoft-entra-id), 3, 4, 5, 6 |

CEG-UKRAINE uses the **Windows domain** sign-in (decided December 2026).

## What you get
- **Address.** People open `https://ceg-one.ceg-ukr.local` (Windows domain) or `https://ceg-one.<company domain>` (Microsoft 365).
- **Sign-in.** Domain PCs open the app directly with the Windows account; with Microsoft 365, people sign in with their work account.
- **Roles.** Windows domain: the administrator (`CEG_ADMIN_ACCOUNTS`, the director) is Admin; everyone else in the CEG One group is a Planner, and the administrator can change a person to Viewer or close tabs for them on **Users & access** in the app. Microsoft 365: the role you assign in Entra ID.

| Role | Can |
|---|---|
| **Viewer** | See everything, write project notes, Chat and Dialogs |
| **Planner** | All of Viewer, plus edit statuses, dates, forecasts, the Team plan, holidays and time off, and start a Zoho update |
| **Admin** | All of Planner, plus manage the Zoho connection and, with Windows sign-in, Users & access |

- **Access without a role.** A person with no role cannot get in. With Microsoft 365 only, `CEG_DEFAULT_ROLE` can give everyone a role; see step 3.
- **Audit log.** Every change is recorded with the name and e-mail of the person who made it, and so are sign-ins (and, with Microsoft 365, sign-outs).

## 1. Server
- **System:** Windows Server, because Zoho and Entra secrets are protected with Windows DPAPI under the service account.
- **Node.js** 24 or newer: `winget install OpenJS.NodeJS.LTS`.
- **Git**: `winget install Git.Git`.
- **Service account** that runs the app: a domain account such as `CEG-UKR\svc-cegone` (with Windows sign-in it reads names, e-mails and group membership from AD as itself, with the read access every domain account has; no password is stored in the app). All secrets are encrypted for this account.
- **Disk:** about 1 GB for data and backups. Include `<app folder>\data` in the server backup.

## 2W. Windows domain sign-in
IIS checks who the person is and tells the app; the app reads the person's name, e-mail and group membership from AD.

**Who gets in.** Create one AD security group, e.g. `CEG-One-Users` (the name is set in step 3), and add the people or staff groups who may use CEG One; nested groups count. Anyone else is refused with "No access to CEG One". Do not use a primary group such as *Domain Users* in it: AD does not record primary-group membership in `memberOf`, so it is not found.

**Roles.** The administrator is fixed in the settings (`CEG_ADMIN_ACCOUNTS`, e.g. `CEG-UKR\ovv`) and needs no group. Everyone else starts as **Planner** with only **Chat** open. The administrator opens more tabs on **Users & access** in the app, or makes a person a Viewer (tabs: Project overview, Calendar schedule, Team, Chat, Activity log, Activity); it applies at once and is recorded in the Activity log. Nobody can be made Admin in the app.

**IIS site** `https://ceg-one.ceg-ukr.local` (needs the *Windows Authentication*, *URL Rewrite* and *Application Request Routing* features):
1. **Authentication:** *Windows Authentication* on, *Anonymous Authentication* off. Providers: Negotiate, then NTLM. For Kerberos, register the SPN `HTTP/ceg-one.ceg-ukr.local` for the account the site's authentication runs as (with kernel-mode authentication on, the server's computer account).
2. **URL Rewrite → View Server Variables → Add** `HTTP_X_CEG_USER`.
3. **Reverse proxy rule** (ARR proxy enabled), every request to `http://127.0.0.1:8765/{R:1}`, with the server variable `HTTP_X_CEG_USER` = `{LOGON_USER}`, *Replace the existing value* checked. IIS then always overwrites the header, so a browser cannot fake it.

```xml
<rule name="CEG One" stopProcessing="true">
  <match url="(.*)" />
  <serverVariables>
    <set name="HTTP_X_CEG_USER" value="{LOGON_USER}" replace="true" />
  </serverVariables>
  <action type="Rewrite" url="http://127.0.0.1:8765/{R:1}" />
</rule>
```

**If the page says "No access to CEG One"**, it names the reason:
- *IIS sent an empty account name*: the rule ran without a signed-in person. Check that this site has *Windows Authentication* on and *Anonymous Authentication* off, and that the rule is on this site (not only at server level).
- *IIS sent the account name "…"*: the rule passes another form of the name. It must be `CEG-UKR\login`, which is what `{LOGON_USER}` gives with Windows Authentication.
- *not in the CEG One group*: add the person to `CEG_ACCESS_GROUP`. Group changes reach the app within 5 minutes.
- `https://ceg-one.ceg-ukr.local/api/health` should answer `{"app":"ceg-project-control",…,"ok":true}` after the Windows sign-in; it shows that IIS reaches the service.

4. **Browsers:** add `https://ceg-one.ceg-ukr.local` to the *Local intranet* zone by Group Policy (Site to Zone Assignment List), so Edge and Chrome sign in silently instead of asking for a password.

The app trusts the `X-CEG-User` header only from 127.0.0.1, and refuses to start in this mode unless `CEG_LISTEN=127.0.0.1`. Nobody can reach Node directly, so only IIS can send the header. "Sign out" is not offered: the browser would sign in again by itself. The top right shows who is signed in and the role.

## 2. Register the app in Microsoft Entra ID
Only for `CEG_AUTH=entra`.
In the Entra admin center, go to **App registrations → New registration**:
- **Name:** `CEG One`.
- **Supported account types:** *Accounts in this organizational directory only* (single tenant).
- **Redirect URI:** platform **Web**, `https://ceg-one.<domain>/auth/callback`.

Then, in the app registration:
- **Certificates & secrets → New client secret.** Copy the value now; Entra shows it only once.
- **App roles → Create app role**, three times:

  | Display name | Value | Allowed member types |
  |---|---|---|
  | Viewer | `Viewer` | Users/Groups |
  | Planner | `Planner` | Users/Groups |
  | Admin | `Admin` | Users/Groups |

- **Overview.** Note the **Directory (tenant) ID** and **Application (client) ID**.

In **Enterprise applications → CEG One**:
- **Users and groups.** Assign people or groups to the roles. Groups are easiest, e.g. `CEG-One-Planners`.
- **Properties → Assignment required? = Yes.** People without an assignment are then stopped by Microsoft already.

API permissions: the default `User.Read` (delegated) is enough. The app asks only for `openid profile email`.

## 3. Install and configure
As an administrator (the code, git and `npm ci` belong to the administrators; the service account only reads them):

```powershell
git clone https://github.com/vadymvezel/ceg-project-control.git C:\CEG\ceg-project-control
cd C:\CEG\ceg-project-control
npm ci
```

**Rights for the service account** (`CEG-UKR\svc-cegone`):

| Where | Right | Why |
|---|---|---|
| `C:\CEG\ceg-project-control` (code) | Read & execute | runs the app |
| `C:\CEG\ceg-project-control\data` | Modify | database (`ceg.sqlite` with its `-wal` and `-shm` files), daily backups in `data\backups\auto`, encrypted Zoho and other secrets (`*.dpapi`) |
| the folder in `CEG_BACKUP_MIRROR`, if set | Modify | second copy of the daily backups |
| its own profile (`%TEMP%`, `%APPDATA%\Microsoft\Protect`) | (default) | Windows DPAPI keys for the secrets; PowerShell, used for DPAPI and the AD lookup, writes temporary files there |

The app writes nowhere else, provided `CEG_CONFIG_FILE` points into `data` (table below): otherwise it writes the Zoho connection settings to `config.local.json` in the code folder. It keeps no log files; what it prints goes to the service's output, which the service wrapper may write to a file (give that folder Modify too). When moving from the director's PC, copy `config.local.json` to `data\config.local.json`.

With Microsoft 365 only: as the service account (`runas /user:CEG-UKR\svc-cegone powershell`, since the secret is encrypted for it), run `node scripts/set-entra-secret.mjs production` and paste the client secret when the script asks. It is saved encrypted in `data\entra-client.dpapi` and never in plain text.

The app reads its settings from environment variables. Set them in the scheduled task (or service) that starts `node server.mjs`:

| Variable | Value |
|---|---|
| `CEG_LISTEN` | `127.0.0.1` behind IIS (required with Windows sign-in); `0.0.0.0` or the server's own IP only for Microsoft 365 sign-in without IIS |
| `PORT` | `8765`. Behind IIS, keep it internal and let IIS listen on 443 |
| `CEG_PUBLIC_URL` | `https://ceg-one.ceg-ukr.local`: the exact address people open, no trailing slash |
| `CEG_AUTH` | `windows` (Windows domain) or `entra` (Microsoft 365) |
| `CEG_WINDOWS_DOMAIN` | Windows: the NetBIOS domain name, `CEG-UKR`. Accounts of other domains are refused |
| `CEG_ACCESS_GROUP` | Windows: the AD group (sAMAccountName) whose members may use CEG One, e.g. `CEG-One-Users` |
| `CEG_ADMIN_ACCOUNTS` | Windows: the administrator account(s), `CEG-UKR\login`, comma-separated. Only these are Admin |
| `CEG_ENTRA_TENANT_ID` | Microsoft 365: the Directory (tenant) ID |
| `CEG_ENTRA_CLIENT_ID` | Microsoft 365: the Application (client) ID |
| `CEG_DEFAULT_ROLE` | Microsoft 365, optional: `Viewer` gives every company account read access without an assignment. Leave it unset if Assignment required = Yes |
| `CEG_CONFIG_FILE` | `C:\CEG\ceg-project-control\data\config.local.json`, so the service writes only into `data` |
| `CEG_BACKUP_MIRROR` | optional: a folder on another disk for a second copy of the daily backups (SQLite only) |
| `CEG_DATABASE_URL` | optional: the PostgreSQL connection string, `postgresql://user:password@host:5432/db`. Without it the app uses the SQLite file in `data\`. It contains a password: keep it in the service's protected settings only |
| `CEG_DATABASE_CA` | with PostgreSQL: path to the provider's CA certificate file, so the database server's certificate is verified |

**Safety guard:** the app refuses to start on a network address without sign-in, and with `CEG_AUTH=windows` on any address other than 127.0.0.1. `CEG_ALLOW_NO_AUTH=1` overrides this. Use it only for a short closed pilot.

## 4. HTTPS
Both sign-ins need HTTPS. Use IIS with URL Rewrite and Application Request Routing as a reverse proxy (with Windows sign-in, this is the site from step 2W).
- Site binding: `https://ceg-one.ceg-ukr.local`, certificate from the company CA (domain PCs trust it).
- Rewrite every request to `http://127.0.0.1:8765/{R:1}`, and set `CEG_LISTEN=127.0.0.1` so only IIS can reach Node.
- In ARR, turn **preserveHostHeader** on, or leave it off. The app accepts both the public host and `127.0.0.1:8765`.
- Open port 443 for the office/VPN only.

## 5. Zoho
The Zoho connection is per server, because its tokens are encrypted for the service account.
1. In https://api-console.zoho.eu, add the redirect URI `https://ceg-one.ceg-ukr.local/oauth/callback` to the existing client, or create a server-based client.
2. In the app, a user with the **Admin** role opens **Zoho connection**, enters the client ID and secret, and approves read-only access.

To move the current data, stop the app on the director's PC and copy `data\ceg.sqlite` into the server's `data\` folder before the first start. Do not copy `*.dpapi` files: they only work for the Windows account that created them.

### With PostgreSQL (Supabase or the company's PostgreSQL)
1. Create the database: in Supabase, one project per environment (production, test; development optional), region **EU (Frankfurt)**. Or IT creates a PostgreSQL 15+ database and a user that owns it.
2. Use the direct connection or the **session** pooler (port 5432). The transaction pooler (port 6543) does not keep a transaction on one connection and must not be used.
3. Set `CEG_DATABASE_URL` and `CEG_DATABASE_CA` for the service. On first start the app creates its tables.
4. Move the data from SQLite once, with the app stopped: `npm run copy-to-postgres -- --env=production --production`. It prints OK for every table when the copy is complete and identical; do not start the app on PostgreSQL otherwise.
5. Keep the SQLite file as it was at the switch; it is the way back.

## 6. Start and update
- **Start:** a Windows service, name **`CEGOne`**, display name **CEG One**, automatic start, log on as `CEG-UKR\svc-cegone` (needs *Log on as a service* on this server only), running `node server.mjs` in the app folder with the variables above. Node is not a service program itself, so a wrapper such as NSSM or WinSW starts it; the wrapper must stop node when the service stops. `update.ps1` uses this service; the scheduled task "CEG Project Control" is only for the director's PC.
- **Health check:** `http://127.0.0.1:8765/api/health` answers `{"app":"ceg-project-control",…,"ok":true}` without sign-in, for `update.ps1` and monitoring.
- **Updates:** as an administrator, `.\update.ps1` in the app folder, as described in [ENVIRONMENTS.md](ENVIRONMENTS.md). It stops the service and waits until port 8765 is free, copies the database, switches the code, runs `npm ci` and all checks, starts the service again and rolls back by itself if anything fails. It never starts node as the administrator: without the service it stops with an error. Users are without the app for about 2 minutes.
- **Test copy:** a second clone with the variable `CEG_ENV=test` on port 8767, run by a second service `CEGOneTest` (`.\update.ps1 -Environment test`), behind its own IIS site such as `https://ceg-one-test.ceg-ukr.local` (with Microsoft 365: its own app registration or a second redirect URI).

## 7. Check after setup
1. Open the address from a domain PC: your name and role appear at the top right (with Microsoft 365, after signing in). A person outside the CEG One group sees "No access to CEG One". As the administrator, open **Users & access**: everyone who has opened the app is listed.
2. As a Viewer, try to change a status. The app answers "This needs the Planner role".
3. As a Planner, make a change. Activity log shows your name next to it.
4. Microsoft 365 only: use **Sign out**, then reopen the address: Microsoft sign-in appears again.
5. Windows only: from another PC, call `http://<server>:8765` directly: it must not answer (Node listens on 127.0.0.1 only).

## Known limits

- **Files in Chat:** one message can carry up to 20 MB of files, about 28 MB as a request. IIS accepts up to 30,000,000 bytes by default (Request Filtering → `maxAllowedContentLength`); if it was lowered on the server, set it back to at least 30000000 for the CEG One site, or larger files will fail with an error 404.13.
- **Chat and Dialogs** use the signed-in person. Each person gets an @handle from their first name, transliterated to Latin if needed (Олена → @olena). A person appears in the list of people after their first sign-in.
- **Role changes:** Windows domain: changes on Users & access apply at once; adding or removing someone from the CEG One group within 5 minutes. Microsoft 365: at the person's next sign-in; sessions last up to 12 hours.
