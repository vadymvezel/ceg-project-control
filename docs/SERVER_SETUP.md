# CEG One: server setup with Microsoft 365 sign-in — guide for IT

This page is for the IT administrator. CEG One is the internal project and team planning app of CEG-UKRAINE (it reads Zoho Projects, read-only). The app is ready for the server; IT completes the steps below. No step needs a code change.

## What you get
- **Address.** People open e.g. `https://ceg-one.<company domain>` from the office or VPN.
- **Sign-in.** Everyone signs in with their Microsoft 365 work account.
- **Roles.** Access depends on the role you assign in Entra ID:

| Role | Can |
|---|---|
| **Viewer** | See everything, write project notes, Chat and Dialogs |
| **Planner** | All of Viewer, plus edit statuses, dates, forecasts, the Team plan, holidays and time off, and start a Zoho update |
| **Admin** | All of Planner, plus manage the Zoho connection |

- **Access without a role.** A person with no role cannot get in, unless `CEG_DEFAULT_ROLE` is set; see step 3.
- **Audit log.** Every change is recorded with the name and e-mail of the person who made it, and so are sign-ins and sign-outs.

## 1. Server
- **System:** Windows Server, because Zoho and Entra secrets are protected with Windows DPAPI under the service account.
- **Node.js** 24 or newer: `winget install OpenJS.NodeJS.LTS`.
- **Git**: `winget install Git.Git`.
- **Service account** (local or domain) that runs the app. All secrets are encrypted for this account.
- **Disk:** about 1 GB for data and backups. Include `<app folder>\data` in the server backup.

## 2. Register the app in Microsoft Entra ID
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
Signed in as the service account:

```powershell
git clone https://github.com/vadymvezel/ceg-project-control.git C:\CEG\ceg-project-control
cd C:\CEG\ceg-project-control
node scripts/set-entra-secret.mjs production
```

Paste the client secret when the script asks. It is saved encrypted in `data\entra-client.dpapi` and never in plain text.

The app reads its settings from environment variables. Set them in the scheduled task (or service) that starts `node server.mjs`:

| Variable | Value |
|---|---|
| `CEG_LISTEN` | `0.0.0.0`, or the server's own IP |
| `PORT` | `8765`. Behind IIS, keep it internal and let IIS listen on 443 |
| `CEG_PUBLIC_URL` | `https://ceg-one.<domain>`: the exact address people open, no trailing slash |
| `CEG_AUTH` | `entra` |
| `CEG_ENTRA_TENANT_ID` | the Directory (tenant) ID |
| `CEG_ENTRA_CLIENT_ID` | the Application (client) ID |
| `CEG_DEFAULT_ROLE` | optional: `Viewer` gives every company account read access without an assignment. Leave it unset if Assignment required = Yes |
| `CEG_BACKUP_MIRROR` | optional: a folder on another disk for a second copy of the daily backups (SQLite only) |
| `CEG_DATABASE_URL` | optional: the PostgreSQL connection string, `postgresql://user:password@host:5432/db`. Without it the app uses the SQLite file in `data\`. It contains a password: keep it in the service's protected settings only |
| `CEG_DATABASE_CA` | with PostgreSQL: path to the provider's CA certificate file, so the database server's certificate is verified |

**Safety guard:** the app refuses to start on a network address without `CEG_AUTH=entra`. `CEG_ALLOW_NO_AUTH=1` overrides this. Use it only for a short closed pilot.

## 4. HTTPS
Microsoft sign-in requires HTTPS. Recommended setup: IIS with URL Rewrite and Application Request Routing as a reverse proxy.
- Site binding: `https://ceg-one.<domain>`, certificate from the company CA.
- Rewrite every request to `http://127.0.0.1:8765/{R:1}`, and set `CEG_LISTEN=127.0.0.1` so only IIS can reach Node.
- In ARR, turn **preserveHostHeader** on, or leave it off. The app accepts both the public host and `127.0.0.1:8765`.
- Open port 443 for the office/VPN only.

## 5. Zoho
The Zoho connection is per server, because its tokens are encrypted for the service account.
1. In https://api-console.zoho.eu, add the redirect URI `https://ceg-one.<domain>/oauth/callback` to the existing client, or create a server-based client.
2. In the app, a user with the **Admin** role opens **Zoho connection**, enters the client ID and secret, and approves read-only access.

To move the current data, stop the app on the director's PC and copy `data\ceg.sqlite` into the server's `data\` folder before the first start. Do not copy `*.dpapi` files: they only work for the Windows account that created them.

### With PostgreSQL (Supabase or the company's PostgreSQL)
1. Create the database: in Supabase, one project per environment (production, test; development optional), region **EU (Frankfurt)**. Or IT creates a PostgreSQL 15+ database and a user that owns it.
2. Use the direct connection or the **session** pooler (port 5432). The transaction pooler (port 6543) does not keep a transaction on one connection and must not be used.
3. Set `CEG_DATABASE_URL` and `CEG_DATABASE_CA` for the service. On first start the app creates its tables.
4. Move the data from SQLite once, with the app stopped: `npm run copy-to-postgres -- --env=production --production`. It prints OK for every table when the copy is complete and identical; do not start the app on PostgreSQL otherwise.
5. Keep the SQLite file as it was at the switch; it is the way back.

## 6. Start and update
- **Start:** a scheduled task named exactly "CEG Project Control" (the technical name `update.ps1` uses) at startup that runs `node server.mjs` in the app folder, under the service account, with the variables above. Alternatively, a Windows service via NSSM.
- **Updates:** `.\update.ps1` in the app folder, as described in [ENVIRONMENTS.md](ENVIRONMENTS.md). It backs up the database, runs all checks and rolls back by itself if the new version fails.
- **Test copy:** a second clone with the variable `CEG_ENV=test` on port 8767. In Entra, give it its own app registration, or add a second redirect URI such as `https://ceg-one-test.<domain>/auth/callback`.

## 7. Check after setup
1. Open the address and sign in with a Microsoft account: your name and role appear at the top right.
2. As a Viewer, try to change a status. The app answers "This needs the Planner role".
3. As a Planner, make a change. Activity log shows your name next to it.
4. Use **Sign out**, then reopen the address: Microsoft sign-in appears again.

## Known limits
- **Chat and Dialogs** use the signed-in person. Each person gets an @handle from their first name, transliterated to Latin if needed (Олена → @olena). A person appears in the list of people after their first sign-in.
- **Role changes** take effect at the person's next sign-in. Sessions last up to 12 hours.
