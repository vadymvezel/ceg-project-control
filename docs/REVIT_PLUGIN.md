# Revit tasks: what the CEG plugin talks to

CEG One leaves tasks for a person's own Revit; the CEG plugin (pyRevit) in that person's Revit takes them and does them in
the open model. CEG One never changes a model itself. The first kind of task: **update the plates of a structure** to the
versions of the plates list (from the Audit of plate versions).

## How it goes

1. In a mark's card, under *Plate versions ⚠*, the person presses **Update in Revit**. CEG One makes a task for **that
   person** only, with the plates the Audit found (never what the browser sends). A newer task for the same mark replaces
   the open one.
2. The plugin asks every 2–3 seconds: `GET /api/revit/next`. It signs in like the browser does, with the person's Windows
   account (Negotiate/Kerberos), so it can only see that person's tasks.
3. It takes the task (`POST /api/revit/take`), so a second Revit of the same person does not do it too.
4. It does it in the model and saves the `PLATES VERSION\<mark>.csv` again (as on saving the production file).
5. It answers `POST /api/revit/done` with `ok` and a short message. The card shows it at once.
6. The Audit re-reads the CSV (within about 30 s) and *Plates ⚠* becomes *Plates ✓*: that, not the answer, proves the model
   is right.

A task no Revit took within an hour is no longer given out (*expired*); one taken without an answer within 30 minutes shows
as *lost*. The person can send it again from the card. CEG One is stopped for 4–5 minutes while it updates: the plugin
just keeps asking (errors and 502 are normal then).

## Requests

Base address: `https://ceg-one.ceg-ukr.local` (development: `http://127.0.0.1:8766`, no sign-in).

### `GET /api/revit/next`

```json
{ "task": null, "token": "64 hex characters" }
```

or with a task:

```json
{
  "task": {
    "id": 12,
    "kind": "plates",
    "code": "26545",
    "project": "26545 Example project",
    "mark": "RG-1002",
    "folder": "REVIT MODEL/…PRODUCT…/RG",
    "file": "RG-1002.csv",
    "plates": [ { "plate": "SFX600*", "from": "V6.0", "to": "V8.0", "count": 4 } ],
    "state": "waiting",
    "createdAt": "2026-12-18T10:00:00.000Z"
  },
  "token": "…"
}
```

- `plates`: `plate` as Revit wrote it in the CSV (`*` = reusable formwork), `from` the version in the model, `to` the
  version of the plates list, `count` from the CSV.
- Check that the open model is the project (`code`) and holds the structure (`mark`) before changing anything; if not,
  answer `done` with `ok: false` and say why.
- `token` is needed for every POST below.

### POSTs

Every POST needs these headers, or CEG One answers 403:

```
Content-Type: application/json
Origin: https://ceg-one.ceg-ukr.local
X-CEG-Token: <token from /api/revit/next>
```

| Request | Body | Answer |
|---|---|---|
| `POST /api/revit/take` | `{"id": 12}` | the task, `state: "taken"`; 409 if it is no longer waiting (taken by another Revit, cancelled, expired) |
| `POST /api/revit/done` | `{"id": 12, "ok": true, "message": "SFX600 6.0 → 8.0, 4 pcs"}` | the task, `done` or `failed`; message up to 500 characters |
| `POST /api/revit/cancel` | `{"id": 12}` | used by the card; the plugin may call it too |

`GET /api/revit/task?id=12` gives one task of the person (the card uses it to follow the task).

Errors come as `{"error": "text"}` with 400, 403, 404 or 409. Only the owner reads, takes or closes a task; every step is
written to the CEG One audit log (`events`, kind `revit`).

## Python sketch (pyRevit, IronPython or CPython)

```python
# Ask CEG One for a task with the Windows sign-in of the person running Revit.
import json, urllib.request
BASE = "https://ceg-one.ceg-ukr.local"
# urllib has no Negotiate by itself: use requests + requests-negotiate-sspi (CPython) or
# System.Net.WebClient with UseDefaultCredentials = True (IronPython).
def next_task(session):
    r = session.get(BASE + "/api/revit/next", timeout=10)
    r.raise_for_status()
    return r.json()

def post(session, path, token, body):
    return session.post(BASE + path, json=body, timeout=10,
                        headers={"Origin": BASE, "X-CEG-Token": token})
```

Run the polling off Revit's main thread and do the model change in an `ExternalEvent`, as Revit allows model changes only
there.
