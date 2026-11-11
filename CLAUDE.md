# Delta Chi main app — read this first

This repo is the **main app** for the Florida Chapter of Delta Chi: one installable phone web app (PWA) that holds every chapter app. Brothers install the main app once, log in once, allow notifications once, and every app shows up as a tile on its Home screen. **Calendar** is the first app inside it and **Resources** (exec, committees, forms and info with a smart search) the second. Less important apps sit in a **More** folder at the end of the Home icon row (`more: true` in apps.jsx): **Dodgebeer** (chapter Elo rankings) and **Delta Die** (a link-only entry, `href`, to deltadie.netlify.app; its data lives in its own Supabase project, so don't rebuild it without moving all of that data). More apps will be added the same way. To add one, follow [docs/adding-an-app.md](docs/adding-an-app.md). [docs/handbook.md](docs/handbook.md) is the full handbook Zack pastes into other Claude chats: when you change the app (features, tables, roles, URLs, status), update it and its change log in the same commit.

Owner: Zack Farbstein (zfarbstein@gmail.com), holds role A. He is not a professional developer: explain things in plain language and give exact commands.

## Where it runs

| What | Value |
| --- | --- |
| Main app (production) | https://deltachi.delta-chi-calendar.workers.dev (Worker `deltachi`) |
| Main app (staging, test here first) | https://deltachi-staging.delta-chi-calendar.workers.dev (Worker `deltachi-staging`) |
| Old calendar addresses | `dc-calendar` / `dc-calendar-staging` Workers serve the **same build** with cron off, so early installs keep working. Brothers should move to the main app address. |
| Code | github.com/Delta-Chi-UF/chapter-apps, branch `main`, pushed as `execdeltachi` |
| Cloudflare | account execdeltachi@gmail.com, ID `027460c7db2b767ed41def2f119c8634`, Zack chose Workers Paid ($5/mo) on 2026-11-04; confirm under Billing if it matters |
| Database (D1) | staging `91adb6e9-225a-461d-afab-2318f4a91711`, production `bb172e30-c171-4c85-8b62-b03aee6fb088` (one shared database per environment for all apps) |
| Backups (KV `BACKUPS`) | staging `2990163f8ccd4867a4ef0a35e28cf6c5`, production `ffc4b69bcf1d4652951f511374180fdf` |

The main app owns the URL. Changing it means every brother reinstalls, logs in again and re-allows notifications, so don't.

## Architecture in one paragraph

One Cloudflare Worker serves the API (`/api/*`) and the built React app (everything else, single-page fallback) from one address. That keeps one login cookie, one service worker, one push registration and one Home Screen icon for every app. All apps live in this one repo and one Worker and share one D1 database. Each app gets its own folders (`web/src/apps/<id>/`, `worker/apps/<id>/`), its own page address (`/<id>`), its own tabs and its own tables. The shared parts belong to the main app: accounts, roles, login, join links, password resets, profile, notifications, bell inbox, admin, backups and the UI kit.

```
web/src/
  main.jsx            entry; registers /sw.js
  App.jsx             MAIN APP SHELL: login gate, notification gate, tab bar, app switching, deep links, inbox, AppCtx (useApp)
  apps.jsx            APP REGISTRY: one entry per app (tile, path, tabs, badge)
  Home.jsx            main app Home: one row of app icons with a "More" folder, then "Up next" (next 10 calendar events)
  Auth.jsx            log in, sign up, join links, forgot password, profile setup, notification gate
  Profile.jsx         profile, test push, calendar sync link, password, log out (shared tab)
  Admin.jsx           all admin screens: people, join links, approvals, roles, resets, groups, notifications, history, school calendar (shared tab)
  ui.jsx              iOS-style UI kit (Screen, Page, Sheet, ActionSheet, Row, Toggle, Segmented, Avatar, Spinner, HoldButton, Icon, useLoad)
  lib.js              api() client, push helpers, haptics, formatting
  styles.css, native.css   design tokens (light/dark; Profile › Appearance sets data-theme on <html> to force one, see applyTheme() in lib.js) and iOS behaviors
  apps/calendar/      Calendar.jsx, Events.jsx, Polls.jsx
  apps/resources/     Resources.jsx (search, browse, editor), search.js (search engine), synonyms.js ("same idea" word groups)
  apps/dodgebeer/     Rankings.jsx, Games.jsx, parts.jsx (game/brother pages, log-a-game sheet), data.js
worker/
  index.js            router (route table), CSRF check, session loading, security headers, cron entry
  lib.js              HttpError, json, validation (str/int/bool/dateStr/email), tokens, hashing, rate limits, auditStmt, getSetting
  auth.js             sessions, loadPerms, /api/me, login/signup/join/forgot, profile, directory
  admin.js            admin API (people, invites, join links, roles, resets, groups, settings, school days)
  notify.js           notifications, inbox, push subscribe, sendSystemNotification, cron sends, nightly backup (BACKUP_TABLES)
  audit.js            edit history + undo/redo (TABLES registry)
  webpush.js          Web Push encryption + VAPID signing
  apps/calendar/      events.js, polls.js, feed.js (Google/iPhone calendar subscription .ics)
  apps/resources/     resources.js (list for everyone; add/edit/delete for A/B/C; missed searches)
  apps/dodgebeer/     dodgebeer.js (roster + account links, games with each brother's stats incl. shoeys/miles, player pushes)
shared/time.js        UTC <-> America/New_York, date math, repeat rules (used by app and Worker); weeks start Monday
shared/dodgebeer.js   Dodgebeer Elo math (ratings are replayed from games, never stored)
migrations/           0001–0012, applied in order; never edit one that has run, add a new number
scripts/              smoke.mjs (end-to-end API checks), invite.mjs, vapid.mjs, icons.mjs, load-resources.mjs (bulk-load Resources from JSON)
wrangler.jsonc        envs: staging, production (main app), legacy-staging, legacy-production (old calendar addresses, cron off)
```

## How the main app shell works (web/src/App.jsx + apps.jsx)

- **Gates:** no session → `Auth`; no name → `ProfileSetup`; notifications not allowed → `NotifyGate` (skipped on localhost). The main app is locked until notifications are on.
- **Tab bar:** `[Home/Apps] + <open app's tabs> + Profile + Admin(A/B/C only)`. On Home it's `Home · Profile · Admin`. Inside Calendar it's `Apps · Calendar · Polls · Profile · Admin`. iPhone tab bars fit 5, so **an app may have at most 2 tabs of its own**.
- **App switching:** `openApp(id, tab?)`, `goHome()`, `go(tabId, focus?)` (opening an app's tab opens that app). Each app's tabs stay mounted once opened, so switching keeps your place. The address bar follows the open app (`/calendar`) via `history.replaceState`, so `/calendar` links and Home Screen installs from that page land in the app.
- **Deep links** (`follow()` in App.jsx): notification links and old links use query strings: `?event=ID`, `?poll=ID`, `?availability=ID`, `?admin=<section>`, `?inbox=1`, `?tab=<tabId>`, `?resource=ID`, `?dodgegame=ID`, or a path like `/calendar`. A new app's own link types must be added to `readLink()`/`follow()`.
- **AppCtx (`useApp()`):** `me` (the `/api/me` payload), `refreshMe`, `toast(msg, 'error'?)`, `go`, `openApp`, `goHome`, `appId`, `focus`/`clearFocus` (hand-off for deep links), `dataVersion`/`bump()` (refetch signal). It also still carries calendar-only values (`cats`, `canEdit`, `openEvent`, `openEventId`). New apps should keep their own state in their own components instead of adding to AppCtx.
- **BellButton** (exported from App.jsx) goes in the top-right of every tab's title bar.

## Accounts, roles, permissions

- Tables shared by all apps: `users`, `roles`, `user_roles`, `sessions`, `invites`, `role_requests`, `reset_requests`, `push_subscriptions`, `notifications`, `notification_recipients`, `groups`, `group_members`, `join_requests`, `role_requests`, `audit_log`, `rate_limits`, `settings`.
- Ways in: **Create your account** with any email (instant while the `signup_needs_approval` setting is off, the default; when an admin turns on Admin › People › Approve new sign-ups, it sends a join request to `join_requests` and no account exists until A/B/C approves), brother join link (instant, no role), exec join link (position needs A/B/C approval), email invite with roles (instant). Join tokens live in `settings` (`join_brother`, `join_exec`), and links are built from the request's address, so share them from the main app address.
- `loadPerms()` (worker/auth.js) builds `ctx.perms`: `roles`, `isExec`, `admin` (role `is_admin` AND `enabled`), `canPoll`, `editCats` (calendar categories from enabled roles). A role's `enabled` switch (Admin › Roles) turns all of its rights on or off.
- Current production roles: **A, B, C** are admin with every calendar category. **E, G, H, Rush Chair, AMC, Director of Philanthropy, Internal/External Social Chair** each edit only their own category (G = Brotherhood, H = House, E = Alumni and family, Rush = Recruitment, AMC = Associate members, Philanthropy = Philanthropy, Social chairs = Social). **D and F** are exec but view-only on purpose. **Social Editor** is non-exec, Social only. Brothers with no role view, vote and fill in availability.
- Calendar categories are calendar-only. For a new app that needs per-role rights, see "Permissions" in docs/adding-an-app.md.
- Calendar events can be for specific people (`events.people`, a JSON list of user ids): only they, the creator and exec see them. `visFilter()` in worker/apps/calendar/events.js is the one visibility rule for the event API and the calendar feed. "Committees" are Resources `people` entries in a section named like "Committees" (`loadCommittees()` in web/src/lib.js); the event people picker and Profile read them from there.
- Every permission check happens on the server. The UI only hides buttons.

## Rules to keep

- **Security:** every write needs header `x-dc-csrf: 1` and a matching `Origin` (the `api()` client sends it). Use parameterized SQL only. Validate input on the server with `str/int/bool/dateStr/email` from worker/lib.js. Hide exec-only data in SQL, not just in the UI. Secrets go only in Worker secrets.
- **Database changes** only through a new numbered file in `migrations/`. Add every new table to `BACKUP_TABLES` in worker/notify.js (sessions and rate_limits are skipped on purpose).
- **History:** changes users make should write an `audit_log` row with `auditStmt(ctx, {...})` in the same `db.batch`, with a plain-English `summary`. Undo works only for tables listed in `TABLES` in worker/audit.js.
- **Time:** store UTC ISO strings and show New York time through `shared/time.js`.
- **iPhone feel:** use the `ui.jsx` parts. Pages and sheets render into a per-tab layer (`LayerContext`) because a fixed overlay inside a scrolling list moves with the list on iPhone. Use `Screen` for a tab's root, `Page` for pushed screens, `Sheet` for modals.
- **No email** is ever sent. Everything reaches people through push plus the bell inbox.
- **Style:** plain JavaScript, no TypeScript, no UI library, small focused files. User-facing text is short, plain English.

## Commands

Node is portable on Zack's PC. In Git Bash, start with `export PATH="$LOCALAPPDATA/Programs/node-v26.13.0-win-x64:$PATH"`.

| Do this | Command |
| --- | --- |
| Install | `npm install` |
| Local database | `npm run migrate:local` |
| Run locally (app + API on :8787) | `npm run dev` (or `npx wrangler dev --env staging --port 8787` after `npx vite build`) |
| API checks | `BASE=http://127.0.0.1:8787 npm run test:api` with the local server running |
| Staging | `npm run migrate:staging` then `npm run deploy:staging` (deploys main app + old address) |
| Production | `npm run migrate:prod` then `npm run deploy:prod` (deploys main app + old address) |
| Query production | `npx wrangler d1 execute DB --remote --env production --command "SELECT …"` |
| Live logs | `npx wrangler tail --env production` |
| Icons | `npm run icons` (writes web/public/icons/) |

Release order: local tests → staging → check on a phone → production → commit → push. Zack has said Claude should run production migrations and deploys itself once staging checks pass. Commit and push only when he asks.

## Gotchas learned the hard way

- `wrangler secret put` must be fed from Git Bash with `node -e "process.stdout.write(require('./vapid-keys.json').privateJwk)" | npx wrangler secret put VAPID_PRIVATE_JWK --env <env>`. Windows PowerShell adds a byte-order mark that broke all push once. Claude's auto mode blocks secret writes, so give Zack the command.
- Each environment's Worker needs the `VAPID_PRIVATE_JWK` secret. Never generate new push keys (`npm run vapid`): that breaks every phone's notifications.
- Don't rewrite files with PowerShell `Get-Content`/`Set-Content` (they garble · – Δ). Use Git Bash, Python or the editor.
- `git push` from a non-interactive shell needs `GCM_INTERACTIVE=always`.
- `wrangler d1 migrations apply` has no `-y`; it runs without asking when not interactive.
- Remote migrations sometimes fail once with Cloudflare error `7403` ("account is not valid or not authorized") and work on a retry. Check the exit code and deploy only after the migration succeeds; new code without its columns breaks that app.
- If `localhost` hangs for the API checks, use `BASE=http://127.0.0.1:8787`.
- Workers cap PBKDF2 at 100,000 iterations. A login uses about 22 ms of CPU (fine on the Paid plan).
- Safari and the Home Screen app keep separate logins and storage, so join links must be used in Safari first.
- iPhone locks a web app's name and icon at install time. Changing the manifest only affects new installs.
- When changing `web/public/sw.js`, bump its `CACHE` name so phones drop the old shell.
- Two Workers share each database (main app + old address). Only the main app runs cron. Scheduled notifications are claimed before sending, so they never go out twice.
