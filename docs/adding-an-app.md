# Adding an app to the main app

Read [CLAUDE.md](../CLAUDE.md) first. Every chapter app lives inside the **main app**: same repo, same Worker, same database, same login and notifications. An app is a tile on Home, a page address (`/<id>`), one or two tabs, some API routes and some tables. Calendar (`web/src/apps/calendar/`, `worker/apps/calendar/`) is the working example. Copy its patterns.

The steps below use a made-up **Dues** app (`id: 'dues'`) as the running example. Replace names as needed.

## 0. Decide before writing code

Ask Zack (one question at a time, plain language) about anything not already settled:
- **Name, one-line description, tile icon idea.** The `id` is lowercase with no spaces, and it becomes the address (`/dues`).
- **Tabs:** one or two at most. The tab bar is `Apps + your tabs + Profile + Admin`, and iPhones fit 5.
- **Who can see it, who can change things:** everyone, exec only, A/B/C only, or specific positions (see step 5).
- **Notifications:** does anything send a push, and to whom?
- **Home badge:** what number on the tile means "something needs you"?

## 1. Database: new migration

Add `migrations/00NN_<id>.sql`, using the next unused number (the latest today is `0019`). Prefix table names with the app id so they're easy to spot. Store times as UTC ISO text and money as integer dollars or cents. Add `created_by`/`created_at` columns, and `deleted_at` if things should be restorable.

```sql
-- migrations/0010_dues.sql
CREATE TABLE dues_items (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  paid_at TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX dues_items_user ON dues_items(user_id);
```

Then add every new table to `BACKUP_TABLES` in `worker/notify.js`. Never edit a migration that has already run anywhere; add a new number instead.

## 2. Server: routes in worker/apps/<id>/

Create `worker/apps/dues/dues.js` and export a route table. Each route is `[METHOD, path, handler, opts?]`:
- **Path:** `:id` matches digits only, and any other `:name` matches one path segment. Put new app routes under `/api/<id>/…`. Only `/api/*` reaches the Worker; everything else is served as the app (see `run_worker_first` in wrangler.jsonc).
- **opts:** `{ public: true }` skips login and `{ admin: true }` limits the route to A/B/C with their switch on. With no opts, any logged-in brother can use the route.
- **ctx gives you:** `ctx.user` (`id`, `name`, `email`, …), `ctx.perms` (`admin`, `isExec`, `roles`, `editCats`, `canPoll`), `ctx.body` (parsed JSON on writes), `ctx.params`, `ctx.url`, `ctx.env.DB`, `ctx.waitUntil`.
- **Results:** return a plain object/array (sent as JSON) or a `Response`. `throw new HttpError(status, 'Plain English message')` for errors; the message is shown to the user.

```js
// worker/apps/dues/dues.js
import { HttpError, now, str, int, auditStmt, firstName } from '../../lib.js';

async function mine(ctx) {
  const { results } = await ctx.env.DB.prepare(
    'SELECT id, label, amount, paid_at FROM dues_items WHERE user_id = ? ORDER BY id DESC'
  ).bind(ctx.user.id).all();
  return results;
}

async function addItem(ctx) {
  const b = ctx.body;
  const userId = int(b.user_id, 'Brother', { min: 1 });
  const label = str(b.label, 'Label', { max: 100 });
  const amount = int(b.amount, 'Amount', { min: 0, max: 100000 });
  const db = ctx.env.DB;
  const brother = await db.prepare("SELECT id, name FROM users WHERE id = ? AND status = 'active'").bind(userId).first();
  if (!brother) throw new HttpError(404, 'Brother not found');
  const row = await db.prepare(
    'INSERT INTO dues_items (user_id, label, amount, created_by, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *'
  ).bind(userId, label, amount, ctx.user.id, now()).first();
  await auditStmt(ctx, {
    action: 'dues.add', entity_type: 'dues_item', entity_id: row.id,
    after: [{ t: 'dues_items', k: { id: row.id }, r: row }],
    summary: `${firstName(ctx.user.name)} added $${amount} "${label}" for ${brother.name}`,
  }).run();
  return row;
}

export const duesRoutes = [
  ['GET', '/api/dues/mine', mine],
  ['POST', '/api/dues/items', addItem, { admin: true }],
];
```

Register it in `worker/index.js`: import `duesRoutes` and add `...duesRoutes` to the `routes` array.

Rules:
- **SQL:** parameterized only (`?` + `.bind`).
- **Validation:** check every input with `str/int/bool/dateStr/email`.
- **Permissions:** check them in the handler, not only in the UI.
- **Several writes:** do them in one `db.batch([...])` with the `auditStmt(...)` statement included, as in `setPollState` in worker/apps/calendar/polls.js. The `summary` is what admins read in Admin › Edit history.
- **Undo:** works only for tables you register in `TABLES` in worker/audit.js. Leave it out unless Zack wants undo.
- **Exec-only data:** if anything is exec-only, filter it in SQL (`ctx.perms.isExec`), as `visClause` does in worker/apps/calendar/events.js.

## 3. App screens in web/src/apps/<id>/

```jsx
// web/src/apps/dues/Dues.jsx
import React from 'react';
import { useApp, BellButton } from '../../App.jsx';
import { api } from '../../lib.js';
import { Screen, Spinner, useLoad } from '../../ui.jsx';

export default function Dues({ active }) {
  const { me, toast } = useApp();
  const { data, error, reload } = useLoad(() => api('/api/dues/mine'), []);
  return (
    <Screen title="Dues" right={<BellButton />}>
      {error ? <div className="empty">{error.message}</div> : !data ? <Spinner /> : !data.length ? (
        <div className="empty">You're all paid up.</div>
      ) : (
        <div className="list">
          {data.map((d) => (
            <div key={d.id} className="row">
              <div className="grow">{d.label}<div className="sub">{d.paid_at ? 'Paid' : 'Due'}</div></div>
              <span className="val">${d.amount}</span>
            </div>
          ))}
        </div>
      )}
    </Screen>
  );
}
```

Building blocks (all in `web/src/ui.jsx`, examples in Calendar/Polls/Profile/Admin):

| Use | For |
| --- | --- |
| `Screen title right` | the root of each tab (large iOS title, scrolls) |
| `Page title back onBack right` | a screen pushed on top (edge-swipe back works) |
| `Sheet title onClose left right onRight rightDisabled` | modal forms (swipe down to close) |
| `ActionSheet title options=[{label, destructive, onClick}]` | confirm destructive actions |
| `Row label icon sub chevron onClick`, `Toggle`, `Segmented`, `Avatar`, `Spinner`, `HoldButton` | rows and controls |
| `useLoad(fn, deps)` → `{ data, error, loading, reload }` | fetching |
| `api(path, { method, body })` from `lib.js` | API calls; throws an error with `.message` and `.status`; sends the CSRF header for you |
| `Icon name` | tab and row icons; to add one, put a 24×24 stroke path in the `P` map at the top of ui.jsx |
| `useApp()` | `me`, `toast`, `refreshMe`, `go`, `openApp`, `goHome`, `focus`/`clearFocus`, `dataVersion`/`bump` |

Classes worth knowing: `list`, `row`, `grow`, `sub`, `val`, `list-title`, `list-foot`, `empty`, `btn` (`secondary`, `sm`, `danger`), `chip`. Colors come from CSS variables in styles.css (`--accent`, `--card`, `--text2`, …), which already handle dark mode. Don't hard-code colors.

Keep an app's state inside its own components. Only add to AppCtx (App.jsx) if the shell needs it.

## 4. Register the app (web/src/apps.jsx)

```jsx
import Dues from './apps/dues/Dues.jsx';
// add to APPS (order = order of tiles on Home):
{
  id: 'dues',
  name: 'Dues',
  blurb: 'What you owe and what you paid',
  icon: '/icons/app-dues.png',
  path: '/dues',
  tabs: [
    { id: 'dues', label: 'Dues', icon: 'money', render: (active) => <Dues active={active} /> },
  ],
  badge: (me) => me.badges.dues,   // optional: number on the Home tile
},
```

- **Folders:** add `folder: 'games'` or `folder: 'more'` (`more: true` is the same as `'more'`) and the app goes in that folder at the end of the Home icon row instead of getting its own icon. `last: true` puts an app's own icon after the other apps, right before the folders (Late Plate); the folders are always the last icons. A new folder is one line in `FOLDERS` in Home.jsx. A link-only app (an outside site, not rebuilt) has `href`, a folder and `tabs: []`, and no `path`. An app that is its own self-contained page on this site (like Pool at `/pool`) has `link` and `tabs: []`; the Worker serves that page (see "Pool app" in CLAUDE.md).
- **Tab ids must be unique across all apps** (the shell finds an app by tab id), so prefix them if needed (`dues`, `dues-history`).
- **Tab badges:** a tab can have its own `badge: (me) => n`.
- **Home badge numbers:** these come from `/api/me`. Add a count to `badges` in `me()` in worker/auth.js (e.g. `badges: { polls: pollCount, dues: unpaidCount }`). Keep that query cheap, because `/api/me` runs every time the app opens.
- **Home Screen icon badge:** it currently counts unread notifications plus open polls (`setAppBadge` in App.jsx). Add the new app's count there if it should show on the phone icon.

## 5. Permissions

Pick the simplest option that fits:
1. **Every brother:** no opts.
2. **A, B, C only:** route opt `{ admin: true }`. In the UI, check `me.perms.admin`.
3. **Exec only:** check `ctx.perms.isExec` in the handler and `me.perms.isExec` in the UI.
4. **Specific positions** (e.g. only D manages dues): this isn't built yet, so build it once for all future apps:
   - Migration: `CREATE TABLE role_permissions (role_id INTEGER NOT NULL REFERENCES roles(id), app TEXT NOT NULL, permission TEXT NOT NULL, PRIMARY KEY (role_id, app, permission));` plus seed rows such as `INSERT INTO role_permissions SELECT id, 'dues', 'manage' FROM roles WHERE key = 'D';`. Role keys are in the `roles` table (`A`…`H`, chairs, `SOCIAL_EDITOR`).
   - In `loadPerms()` (worker/auth.js), load `role_permissions` for the user's **enabled** roles into `perms.can` (a Set of `'app:permission'`). Treat admins as having everything. Return it as an array in `/api/me` → `perms.can`.
   - Add a helper such as `requirePerm(ctx, 'dues:manage')` to worker/lib.js that throws `HttpError(403, …)`.
   - Add `role_permissions` to `BACKUP_TABLES`, and add switches for it in Admin › Roles (Admin.jsx `Roles` screen and the roles routes in worker/admin.js) so A/B/C can change it without code.
   - Calendar categories (`role_categories`, `perms.editCats`) stay calendar-only; don't reuse them for other apps.

## 6. Notifications and links

- **Sending from server code:** `sendSystemNotification(env, { title, body, link, userIds })` from worker/notify.js sends a push to each person's phones plus a copy in their bell inbox. Use `adminUserIds(db)` to target A/B/C. Exec can also send manual notifications from Admin › Notifications.
- **Links** are in-app paths: `/dues` opens the app and `?tab=dues` opens a tab. To jump to one item (like `?event=12` does), add the parameter to `readLink()` and `follow()` in App.jsx. Pass the item through `go(tabId, { dues: id })`; the app reads `focus` from `useApp()` and calls `clearFocus()` once it's used. Polls.jsx does this.
- **Sends to everyone:** one request encrypts one push per phone (~0.4 ms each). That's fine on the Paid plan.

## 7. Tile icon

Tiles show a 180×180 PNG (CSS rounds the corners). Add the art to `scripts/icons.mjs` the same way as the calendar tile: an SVG `art` string on a 512×512 canvas, rendered with `icon(1, art)` and written to `app-<id>.png`. Then run `npm run icons`. White shapes on the red gradient match the main app. A designed PNG dropped into `web/public/icons/app-<id>.png` works too.

## 8. Home screen (optional)

`web/src/Home.jsx` shows the app tiles plus "Up next" (the next 10 calendar events, two months ahead). If the new app has something worth seeing without opening it (e.g. "You owe $40"), add a small section there with a short, cheap API call.

## 9. Tests

Add checks to `scripts/smoke.mjs` before the `// ---- deactivation ----` section. The test users there are `admin` (A), `social` (Internal Social Chair), `bro`/`bro2` (brother), with helpers `Client`, `check(name, condition)`, `day(n)` and `sql()`. Cover at least:
- a brother can do what he should;
- a brother is **refused (403)** what he shouldn't do, and so is a role without rights;
- exec-only or private data never reaches the wrong person;
- writes need the CSRF header (already covered globally).

Run them:
```bash
npm run migrate:local
npx vite build
npx wrangler dev --env staging --port 8787     # leave running
BASE=http://127.0.0.1:8787 npm run test:api    # in another shell; must end "All checks passed"
```

Then open http://localhost:8787 in a phone-sized browser and check:
1. The tile shows on Home and opens the app.
2. `/dues` opens it directly.
3. The **Apps** tab goes back Home.
4. Profile/Admin still work from inside the app.
5. Dark mode looks right.
6. Nothing errors in the console.

## 10. Release

```bash
npm run migrate:staging && npm run deploy:staging
# check on a phone against https://deltachi-staging.delta-chi-calendar.workers.dev
npm run migrate:prod && npm run deploy:prod
```

Always migrate before deploying (new code expects the new tables). Both deploy commands also update the old calendar address. Commit and push to `main` when Zack asks. Close and reopen the app on a phone to get the new version.

## Done checklist

- [ ] Migration added; new tables in `BACKUP_TABLES`
- [ ] Routes under `/api/<id>/`, registered in worker/index.js, permissions checked on the server, audit rows for changes
- [ ] Screens in web/src/apps/<id>/ using ui.jsx parts and CSS variables
- [ ] Entry in web/src/apps.jsx (unique tab ids, at most 2 tabs, icon file exists)
- [ ] Badge count added to `/api/me` if the tile shows one
- [ ] Deep links handled in App.jsx if notifications link to items
- [ ] smoke.mjs checks added and passing; checked at phone size
- [ ] Staging, then production; CLAUDE.md updated (repo map, roles, anything new)
