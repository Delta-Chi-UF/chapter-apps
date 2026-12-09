# Delta Chi main app — read this first

This repo is the **main app** for the Florida Chapter of Delta Chi: one installable phone web app (PWA) that holds every chapter app. Brothers install the main app once, log in once, allow notifications once, and every app shows up as a tile on its Home screen (Home follows the spring update mockup: search, icons in rows of 4, announcements, Your week, one week of events). **Calendar** is the first app inside it, then **Announcements** (Important + Bulletin), **Resources** (exec, committees, forms and info with a smart search), **Rush**, **Housing** (cleaning and repairs) **Requests** (reimbursements and budgets, concern forms to the G) and **Family tree**. Game apps sit in a folder at the end of the Home icon row (`folder:` in apps.jsx, folders listed in `FOLDERS` in Home.jsx): **Games** holds **Pool** (Erik Sandler's ranked pool ladder, its own page at `/pool`), **Dodgebeer** (chapter Elo rankings) and **Delta Die** (the chapter die league, moved in from deltadie.netlify.app with all of its data by `scripts/import-deltadie.mjs`; the old site stays up until Zack retires it). The More folder was removed in the spring update. More apps will be added the same way. To add one, follow [docs/adding-an-app.md](docs/adding-an-app.md). [docs/handbook.md](docs/handbook.md) is the full handbook Zack pastes into other Claude chats: when you change the app (features, tables, roles, URLs, status), update it and its change log in the same commit.

Owner: Zack Farbstein (zfarbstein@gmail.com), holds role A. He is not a professional developer: explain things in plain language and give exact commands.

## Where it runs

| What | Value |
| --- | --- |
| Main app (production) | https://deltachi.delta-chi-calendar.workers.dev (Worker `deltachi`) |
| Main app (staging, test here first) | https://deltachi-staging.delta-chi-calendar.workers.dev (Worker `deltachi-staging`) |
| Old calendar addresses | `dc-calendar` / `dc-calendar-staging` Workers serve the **same build** with cron off, so early installs keep working. Brothers should move to the main app address. They run with vars `LEGACY=1` and `MAIN_URL` and `run_worker_first`: `/api/me` returns `legacy: {mainUrl}` (App.jsx shows the red "This app moved" bar), sessions stamp `users.legacy_seen_at` (Admin › Old calendar address lists them), and the `legacy_redirect` setting turns on a 302 to the main app for page loads (index.js). |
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
  Home.jsx            main app Home (the mockup): search (events + Resources), icons in rows of 4 ending in the Games folder, alarm card, Important + Bulletin (/api/home), Your week card, one week of events with ‹ › (weeks cached on the phone in dc-weeks)
  Week.jsx            Your week page and Home card (/api/me/week)
  Alarm.jsx           Emergency alarm: red bar on every screen + its sheet (AlarmBar, in App.jsx), start sheet in Profile (AlarmStart)
  Money.jsx           Profile › Fines and dues (MoneyPage) and the event excuse row (ExcuseRow)
  MoneyManage.jsx     Manage fines: Review, Appeals, Owed, MyGreek (charge lists, report import), More
  Auth.jsx            log in, sign up, join links, forgot password, profile setup, notification gate
  Profile.jsx         profile, test push, calendar sync link, password, log out (shared tab)
  Dashboard.jsx       A's dashboard at the top of Admin (A/B; /api/admin/dashboard) and PushPreview (iPhone lock-screen preview in Send a notification)
  Admin.jsx           all admin screens: people, join links, approvals, roles, resets, groups, notifications, history, school calendar (shared tab)
  ui.jsx              iOS-style UI kit (Screen, Page, Sheet, ActionSheet, Row, Toggle, Segmented, Avatar, Spinner, HoldButton, Icon, useLoad)
  lib.js              api() client, push helpers, haptics, formatting
  styles.css, native.css   design tokens (light/dark; Profile › Appearance sets data-theme on <html> to force one, see applyTheme() in lib.js) and iOS behaviors
  apps/calendar/      Calendar.jsx (+ search, required-day dot), Events.jsx (detail, form, types), Extras.jsx (Can you make it, sober monitors, Checklist & notes, photos, Add to my calendar, event-day banner), MyEvents.jsx (tab 2), Polls.jsx (a page inside My events)
  apps/requests/      Receipts.jsx (send, approve, pay back, budgets, every receipt), Concerns.jsx (forms to the G), requests.css (green ledger look)
  apps/tree/          Tree.jsx (tabs, person sheet, pickers, Add yourself, draft, review), Frat.jsx (Frat families tab, family page, patriarch, background), Canvas.jsx (TreeCanvas + TreeDraw), layout.js (where everyone sits: one row per pledge class + A/B/C's tuning), Full.jsx (frat family full screen: zoom, Sideways, Arrange), preview.js (his draft drawn on his tree), tree.css
  apps/announce/      Announce.jsx (Important and Bulletin boards, post form, polls in posts, who can post), announce.css (its newspaper look)
  apps/resources/     Resources.jsx (search, browse, editor; Missed searches with Answer it), search.js (search engine), synonyms.js ("same idea" word groups)
  apps/dodgebeer/     Rankings.jsx, Games.jsx, parts.jsx (game/brother pages, log-a-game sheet), data.js
  apps/deltadie/      League.jsx (standings, bracket, players, history), Games.jsx (schedule, results, weekly availability), parts.jsx (page stack, game/team/player pages, sheets), Commish.jsx, data.js
worker/
  index.js            router (route table), CSRF check, session loading, security headers, cron entry
  lib.js              HttpError, json, validation (str/int/bool/dateStr/email), tokens, hashing, rate limits, auditStmt, getSetting
  auth.js             sessions, loadPerms, /api/me, login/signup/join/forgot, profile, directory
  admin.js            admin API (people, invites, join links, roles, resets, groups, settings, school days)
  home.js             /api/home (Home's announcements area + Your week) and /api/me/week (weekData)
  dashboard.js        A's dashboard: live counts from the other apps (app use, push, read rates, flags, attendance, budgets, open requests, unseen Important posts); A and B only, never concern forms
  alarm.js            Emergency alarm: A/B/F start (confirm:true), message, clear; /api/me returns alarm + canAlarm
  fines.js            fines: drafting (draftCron), posting, appeals, excuses; moneyMe() for /api/me
  money.js            Fines and dues page, flags, extensions, due dates, who lives in the house, MyGreek report import, reminders (moneyCron)
  members.js          member status, pledge class list, fresh setup, linking an old account (mergeAccounts), holds()
  notify.js           notifications, inbox, push subscribe, sendSystemNotification, cron sends, nightly backup (BACKUP_TABLES)
  audit.js            edit history + undo/redo (TABLES registry)
  webpush.js          Web Push encryption + VAPID signing
  apps/calendar/      events.js, extras.js (event types, checklist, sober monitors, Can you make it, photos, My events, eventsCron, banners), polls.js, feed.js (Google/iPhone calendar subscription .ics, My events only, alerts, one-event .ics)
  apps/resources/     resources.js (list for everyone; add/edit/delete for A/B/C; missed searches)
  apps/dodgebeer/     dodgebeer.js (roster + account links, games with each brother's stats incl. shoeys/miles, player pushes)
  apps/housing/       housing.js (housing team and access levels; needFull/needTeam guards), repairs.js (repair requests, before/after photos), cleaning.js (cleaning lists and postings)
  apps/deltadie/      deltadie.js (league data, game-time answers, results, bracket, roster, history; commissioners = roster role 'admin' + A/B/C)
  apps/announce/      announce.js (posts on Important/Bulletin, pins, Got it, seen, who can post, Bulletin reminder cron)
  apps/requests/      requests.js (receipts, approvals, payback, budgets, CSV; budgetTotals()), concerns.js (forms only the G reads)
  apps/tree/          tree.js (tree data, drafts, submit, Save to tree, review and apply, frat family patriarch/background, layout (Arrange); treeMe() for the badge)
  apps/pool/          pool.html (Erik's single-file app, kept byte-for-byte), pool.js (serves /pool with DC_POOL injected + its own CSP; GET /api/pool, POST /api/pool/changes)
shared/time.js        UTC <-> America/New_York, date math, repeat rules (used by app and Worker); weeks start Monday
shared/dodgebeer.js   Dodgebeer Elo math (ratings are replayed from games, never stored)
shared/tree.js        Family tree draft items: applyItems, findLoop, describe, withBig (used by app and Worker); treeClasses() (pledge classes back to Alpha Alpha for the tree)
shared/housing.js     Housing access levels and labels (used by app and Worker)
shared/deltadie.js    Delta Die standings, team Elo, bracket, player totals (ported exactly from the old site; nothing stored)
migrations/           0001–0033 (all live on production; 0033 = tree layout, Dec 8), applied in order; never edit one that has run, add a new number
scripts/              smoke.mjs (end-to-end API checks), load.mjs (launch-night load test on staging: 150 log in + check in, cleans up), invite.mjs, vapid.mjs, icons.mjs, load-resources.mjs (bulk-load Resources from JSON), import-deltadie.mjs (load the old Delta Die export, verify counts)
wrangler.jsonc        envs: staging, production (main app), legacy-staging, legacy-production (old calendar addresses, cron off)
```

## How the main app shell works (web/src/App.jsx + apps.jsx)

- **Gates:** no session → `Auth`; no name → `ProfileSetup`; notifications not allowed → `NotifyGate` (skipped on localhost). The main app is locked until notifications are on.
- **Tab bar:** on Home one row, `Home · Profile · Admin(A/B/C only)`. Inside an app (since Dec 8) two rows: the app's own tabs as big pills on top (`.tabbar-app`, the open one filled), and `Apps · Profile · Admin` smaller underneath (`.tabbar-main`); `html.in-app` raises `--tabbar-h` so pages, sheets and the bottom bars sit above it. Inside Calendar: `Calendar · My events` over `Apps · Profile · Admin`. iPhone tab bars fit 5, so **an app may have at most 2 tabs of its own**.
- **App switching:** `openApp(id, tab?)`, `goHome()`, `go(tabId, focus?)` (opening an app's tab opens that app). Each app's tabs stay mounted once opened, so switching keeps your place. The address bar follows the open app (`/calendar`) via `history.replaceState`, so `/calendar` links and Home Screen installs from that page land in the app.
- **Deep links** (`follow()` in App.jsx): notification links and old links use query strings: `?event=ID`, `?poll=ID` and `?availability=ID` (open Polls inside My events), `?admin=<section>`, `?inbox=1`, `?tab=<tabId>`, `?resource=ID`, `?dodgegame=ID`, `?diegame=ID`, `?post=ID` (Announcements), `?alarm=1` (opens the emergency sheet), `?checkin=ID-CODE` (opens Scan and checks in), `?money=1|manage` (Fines and dues), or a path like `/calendar`. A new app's own link types must be added to `readLink()`/`follow()`.
- **AppCtx (`useApp()`):** `me` (the `/api/me` payload), `refreshMe`, `toast(msg, 'error'?)`, `go`, `openApp`, `goHome`, `appId`, `focus`/`clearFocus` (hand-off for deep links), `dataVersion`/`bump()` (refetch signal). It also still carries calendar-only values (`cats`, `canEdit`, `openEvent`, `openEventId`). New apps should keep their own state in their own components instead of adding to AppCtx.
- **BellButton** (exported from App.jsx) goes in the top-right of every tab's title bar.

## Calendar events, phase 4 (web/src/apps/calendar/Extras.jsx + MyEvents.jsx, worker/apps/calendar/extras.js, migration 0024)

- **Tabs:** Calendar and **My events** (`mine`; replaced the Polls tab). My events = mandatory events meant for him, events he was picked for, his sober monitor shifts, events he said Yes to (`mineSql()`), plus his cleaning and a Polls row that opens the old Polls screen as a page. Your week and the "My events only" calendar sync use the same `mineSql()`. A red underline on a month day = he's required there (`requiredFor()` in Calendar.jsx).
- **Event fields:** `reminder_min` (push before; `REMINDERS` list), `banner_at` (NY time on the day; `/api/me` returns `banners` and the app shows a card on Home and a bar on every other screen from that time until it starts, dismissable per phone), `rsvp` (Can you make it; the owner sees yes, no and who hasn't answered), `sober_needed`, `notes` (exec only, stripped by `out()`), `type_id`. Editing the time or the reminder/banner time clears `reminder_sent_at`/`banner_sent_at` so they send again.
- **eventsCron** (every minute, main app only): reminders and banner pushes go to the event's audience (`audienceIds()`: picked people, exec for exec-only, else active members; minus No answers), never more than 10 minutes late, claimed first so they never go twice. Sober monitors get a push when picked and 2 hours before. Checklist items due today or earlier push the event's creator once, between 9 and 10 AM. Test locally with `wrangler dev --test-scheduled` and `/cdn-cgi/handler/scheduled?cron=*+*+*+*+*` (the smoke test does).
- **Who can:** event types: anyone who edits that category (A/B/C/F have all). Checklist & notes: seen by exec and the owner; edited by the creator and the category's editors (`canEditExtras()`). Master checklist (`event_checklist_master` setting; days before, business days skip weekends): A, B, F. Sober monitors: A, B, F, on categories named Brotherhood, Social or Recruitment/Rush only; exec and the monitors see them. Photos: any brother adds (JPEG data URLs, 1600px + 360px thumb, 60 an hour, 300 per event); exec or the uploader deletes.
- **Add to my calendar** opens `/api/calendar-feed/<token>/event/<id>` (uses his feed token because calendar apps have no cookie) or a Google Calendar template link. Calendar sync options `calendar_feeds.mine_only`, `alert_min` (VALARM).
- Important posts can ask "Can you make it?" too (`posts.rsvp`, answer kept in `post_seen.answer`; A and B see who hasn't answered at `/api/posts/:id/waiting`).
- Nightly backup now pages through each table; photo tables split into `table.partN.json` files of about 20 MB.

## Attendance and cleaning sign-ups, phase 5 (web/src/Scan.jsx, web/src/qr.js, web/src/apps/calendar/Attendance.jsx, web/src/apps/housing/Days.jsx, worker/apps/calendar/attendance.js, worker/apps/housing/signups.js, migration 0025)

- **Check-in** is per event (`events.checkin`). The code = HMAC(`events.checkin_secret`, `id:30-second window`) → 4 digits; the server also takes the previous window. Runners get `GET /api/events/:id/checkin/code` → `{code, url: /?checkin=ID-CODE, expires_in}`, shown as a QR code by `web/src/qr.js` (own encoder, byte mode, level M, versions 1–6; no library). Opens 1 hour before the start; cleanings stay open 1 hour after the end.
- `POST /api/checkin {code, event_id?, lat, lng, accuracy, how}`: without event_id the digits find the open event. Location must be within `checkin_radius` (150 m) of `events.checkin_lat/lng` or the `house_location` setting ("lat,lng"; empty = no check), with accuracy credited up to 75 m. Late = minutes after the start (never for cleanings). 30 tries per 10 min.
- **Scan** (`ScanSheet` in Scan.jsx, opened by `openScan()` in AppCtx, the Home scan button, the event's Check in button or a `?checkin=ID-CODE` link): camera with BarcodeDetector where supported (Android Chrome), else `jsqr` (dynamic import, its own chunk); typed digits always work. A `?checkin` link opened outside the logged-in app shows `CheckinLanding` ("open the app").
- **Who can:** run (code, mark by hand `PUT /api/events/:id/attendance/:user`, spot `PUT …/checkin/spot`) = runners (`event_runners`), the creator, A/B/C; pick runners (`PUT …/runners`, push) = creator, A/B/C; see statuses = those plus D/F; save the house = A/B. `GET /api/events/:id/attendance` returns the people list (me first), counts and flags. `expectedIds()`: a cleaning's sign-ups, else a mandatory event's `audienceIds()`, else nobody.
- **Cleaning sign-ups** (`/api/housing/days`, `/api/housing/month`, `/api/housing/days/:id[/signup]`): managers = H, Internal H, External H, A, B. Posting creates one mandatory House event with check-in per day (`cleaning_days.event_id`); the leader is added to `event_runners`. Sign-up is one INSERT that checks the cap, so two brothers can't take the last spot. `mineSql()` includes picked cleanings.
- **Checks:** the phase 5 block of `scripts/smoke.mjs`.

## Availability heatmap, phase 6 (web/src/Schedule.jsx, web/src/Heatmap.jsx, worker/schedules.js, worker/ics.js, migration 0026)

- **Class schedules** (`class_schedules`: day 0 = Monday, NY times): brothers edit their own (`GET/PUT /api/me/schedule`); A imports a CSV (`POST /api/admin/schedules/preview` then `/import`; `parseDays`, `parseClock`, `matchName` in schedules.js; an ambiguous name never auto-matches); `GET /api/admin/schedules` lists coverage for exec.
- **Linked calendars** (`POST/DELETE /api/me/calendars`): host allowlist (Google, iCloud, Outlook, canvas.ufl.edu, *.instructure.com), `webcal://` becomes https, up to 3 busy + 1 Canvas. `refreshCalendar()` fetches and `parseIcs()` (worker/ics.js: TZIDs, RRULE daily/weekly/monthly/yearly with UNTIL/COUNT/INTERVAL/BYDAY, EXDATE, moved occurrences) and replaces `busy_blocks` (timed, non-free events; never names) or `exams` (`isExam()` titles). `calendarsCron` re-reads 4 calendars a minute older than 12 hours. The URL is a secret: never return it.
- **Heatmap** (`GET /api/heatmap?week=`, `GET /api/heatmap/slot?week=&day=&slot=`; exec): 7 days × 32 half hours from 8 AM; busy = a class (skipped on `school_days`), a busy block, or a mandatory event's `audienceIds()`. Returns free counts, coverage, the week's events, exams and 8 weeks of exam load. UI in Admin (A/B/C).
- Fresh setup ends with `SetupCalendars` (optional). `LinkCalendars` works without AppCtx there.
- **Checks:** the phase 6 block of `scripts/smoke.mjs` (it reads one real public Google Calendar if the internet is up).

## Fines and dues, phase 8 (web/src/Money.jsx, web/src/MoneyManage.jsx, worker/fines.js, worker/money.js, migration 0028)

- **Who:** C (`isC`) drafts, posts, edits and removes fines and decides excuses; D (`isD`) uploads MyGreek reports, marks paid and gives extensions (C can upload and mark paid too); A, B, C, D see everything (`seesMoney`); appeals go to the Finance Committee (`appealDeciders()`: the Resources committee whose title has "Finance", else the C), never their own. Who lives in the house (`users.in_house`, for house-only due dates): A, B, D, H.
- **Drafting** (`draftCron`, every 15 minutes via `moneyCron`): events that ended 3+ hours ago (within 14 days), mandatory with check-in and `fine_amount` > 0, or cleaning days, on or after the `fines_from` setting (2027-01-18). Each event is claimed once (`events.fines_drafted_at`). Expected (`expectedIds()`) minus approved excuses: missed = event fine (cleanings $10/$20/$30 by semester count), 15+ minutes late = half (ceil). Chapter events (type or title matches /\bchapter\b/): the first unexcused miss and first tardy per semester (`term`) get status `free`. `dedupe` = `ev:<event>:<user>`. Marking attendance by hand calls `redraftOne()`. Short cleaning months (`cleaning_months.short_drafted_at`) are fined after the month. The C gets one "Fines to review" push.
- **Statuses** (`fines.status`): draft, posted (batch in `fine_batches`, push to each brother), paid (`paid_how` report/hand), void, free. Appeals (`fine_appeals`): once per fine within `APPEAL_DAYS` (7) of posting; upheld/reduced/voided. Excuses (`excuses`): before the event starts, expected brothers of mandatory events or cleanings, optional JPEG proof; approving voids that event's fines for him.
- **MyGreek** (app.mygreek.us) has no API and no charge import (checked Dec 8). `GET /api/fines/batches/:id` groups a posting by amount with a charge name like "12/7 Fine" for MyGreek's Create Charge › Charge Members; `/csv` downloads it. The manage page links to MyGreek's Balances, Charges and Payments. Report import (`/api/money/report/preview` then `/import`): `guessMap()` reads MyGreek's Payments, Member Balances and Member Charges exports (fields name/first/last/email/amount/date/desc/balance/past_due/status); failed or refunded rows are skipped; balances add up per brother; `fine_balance_cents` = open balance of charges named like "Fine". Import: payments dedupe; fine payments pay oldest fines; a balance ≤ 0, or the fine balance, marks fines posted before the report's day paid. `money_balances` keeps the latest per brother.
- **Flags** (`computeFlags()`, `GET /api/money/flags`, A/B/C/D): yellow = owes; red = a posted fine older than 30 days or MyGreek past due; an active `money_extensions` row turns red to yellow. Admin › People shows the dot.
- **Reminders** (`remindersCron`, 10 AM NY hour): Monday fines nudge (claimed via `fines_nudged_day`); `money_deadlines` push `days_before` and on the day (`audience` all or house).
- **Brother side:** `GET /api/money/me`; `/api/me` returns `money: {owed, manage, todo}`; Your week returns `fines`; deep links `?money=1` (his page) and `?money=manage`. Settings: `fines_from`, `mygreek_url` (default https://app.mygreek.us).
- **Checks:** the phase 8 block of `scripts/smoke.mjs`.

## Requests app, phase 9 (web/src/apps/requests/, worker/apps/requests/, migration 0029)

Tile **Requests** (`/requests`, active members), tabs `requests` (**Reimbursements**, renamed from Receipts in round 2; badge = requests waiting on him or to pay back) and `concerns` (Concerns, badge = new forms for the G). Link `?tab=requests` / `?tab=concerns`.
- **Reimbursements** (`receipts`, photo in `receipt_photos`, **optional** since round 2: `has_photo` 0 shows "No receipt"; the sender adds one while pending with `PUT /api/receipts/:id/photo`, no push; push titles say "Reimbursement …"): **any one of A, B, C or D decides it** (since Dec 8, any amount; `KEYS`; new rows store `needs` = all four). `POST /api/receipts/:id/decide {approve, note}` claims the row (`status = 'pending'` compare-and-set, so the first decision wins, 409 after), writes one `receipt_approvals` row with his first position; a denial needs a note; nobody decides his own. Every A/B/C/D gets the new-request push and sees it in Waiting on you (badge) until one decides; the others get no push. Approvers (A/B/C/D) can open the photo. Approved + `method` personal → the D's To pay back (`POST …/paid`, D only). Pending ones can be taken back by the sender (soft delete). Pushes at every step. 20 an hour.
- **Budgets** (`budgets`, per `term` from `termOf()` in fines.js: Jan–Jul = S, Aug–Dec = F): A/B/D see them and add, change, archive, `/api/budgets/copy` last semester. `budgetTotals(db, term)`: spent = approved + paid; pending separate. Undo works (audit TABLES). `GET /api/requests/all?term=` and `/csv` for A/B/D.
- **Concerns** (`concerns`, kind brotherhood|exec): only the G reads (`isG`, not A or B), named not anonymous, no audit rows on purpose, pushes never carry the text, refused (409) while nobody holds G, 5 an hour. G: seen, reply (push), close/reopen.
- **Repair photos** (`housing_repair_photos`, kind before|after): optional photo on a new repair and on Done (Done pushes the reporter "Fixed: …"); `GET /api/housing/repairs/:id/photo/:kind`.
- **Checks:** the phase 9 block of `scripts/smoke.mjs`.

## Family tree app, phase 10 (web/src/apps/tree/, worker/apps/tree/tree.js, shared/tree.js, migration 0030)

Tile **Family tree** (`/family`, short "Family"), one tab `tree` (badge = changes waiting for A/B/C).
- **Data:** `tree_people` = everyone placed on the tree: an account (`user_id`; name and pledge class from his profile) or a typed name (`name`, `pledge_class`); `big_id` = his big (one each). An account gets a row the first time an approved change mentions him. `GET /api/tree` lists every active named account plus anyone on the tree, keyed `u:<user id>` / `p:<tree_people id>`.
- **Changes** (`tree_changes`): one `draft` per brother (`PUT /api/tree/draft {items}`, the whole list; empty deletes it), then `POST /api/tree/draft/submit {note}` → `submitted`. Pushes to A, B, C (since Dec 8): one "New family tree changes" push only when nothing from anyone else was already waiting for him, then `treeCron` (15-minute cron, 10 AM NY, claimed by the `tree_nudged_day` setting) sends one "Family tree changes waiting" a day to each of them with changes from others that have waited 20+ hours; never about his own. Items: `new` (typed name, ref `n:<n>`), `big` (who, big or null), `edit`/`delete` (typed names only). `check()` validates refs and refuses loops (`findLoop`). `POST /api/tree/changes/:id/back` returns a submitted change to his draft.
- **Review** (`holds(ctx,'A','B','C')`; since round 2 they may decide their own batches, with no push to themselves): `GET /api/tree/review`, `POST /api/tree/changes/:id/decide {approve, note}`. Approve claims the row (`approving`), re-checks against today's tree and applies it in one batch (new typed names found by `src` = `c<id>:n:<n>`), then writes one undoable audit row over the touched `tree_people` rows. Pushes to the sender either way.
- **Round 2 (live since Dec 8; docs/update/round2.md, migration 0032):**
  - **Draft preview:** `preview()` in apps/tree/preview.js applies his draft to the approved list on the phone (`pending`, `pendingLine` dashed, `draft` for 'n:' names), so every draft person can be tapped. "Your changes (N)" bar (`DraftBar`) sits at the bottom of the tab and the drawn pages. `MAX_ITEMS` 1000, `SENDS_PER_HOUR` 30.
  - **Save to tree** (`POST /api/tree/draft/save`, A/B/C only): claims his draft (`draft` → `approving`) and runs the same `applyChange()` as an approval (audit `tree.save`, undoable, no push). The home `waiting` count includes his own; `treeMe()` (the badge) doesn't.
  - **Frat families:** `frat_families` (4 rows seeded: Tau Rho Beta, Bullseye, Target, BDB; `patriarch_id`, `bg_color`, `bg_photo_id` → `frat_family_photos`). Draft op `{op:'family', who, family}` sets `tree_people.family_id` on the top of a line; everyone under inherits it (`rootOf()` in shared/tree.js). A `big` op with a big clears `family_id` on him. `placeUnder()` in Tree.jsx carries his line's family up to the new top or asks (move the whole line / use the big's family).
  - **Patriarch** (`PUT /api/tree/families/:id/patriarch {user_id}`): A/B/C any active brother (or null); the patriarch only to a brother on that family's tree. One push to the new patriarch, nobody else. **Background** (`PUT …/background {color}|{photo}`, patriarch or A/B/C; any `#rrggbb` (8 swatches plus the phone's color picker in `BgSheet`), or a 720 px square JPEG; A/B/C also reach it from **Change family colors** on the Frat families tab), served at `GET /api/tree/family-photos/:id`. Both write undoable audit rows with only the changed columns (`TABLES.frat_families` has `cols`).
  - **Full screen** (Full.jsx, ⤢ Full screen on a frat family page; portal to `document.body`): pinch/drag/wheel zoom (pointer events on `.ft-full-touch`, `touch-action: none`), Fit, tap the background to hide the buttons for a screenshot. **Sideways** rotates the box 90° with CSS (the manifest stays portrait) so he turns the phone and screenshots; taps are mapped back through `local2()`. Skipped when the screen is already landscape.
  - **Rows by pledge class** (Dec 9, layout.js): every drawing puts each pledge class on its own row, oldest on top (`t.classOrder`/`t.rank` from `/api/tree` `classes`), so a big's littles from later years sit lower and his line drops straight down to each one (shared rail under his row, rounded corners). No class: one row over his highest little, else one under his big; a little is never on or above his big's row. Rows are banded and labeled in Greek letters (ΑΛ) at a left edge that stays put while scrolling (`.ft-row`). The tree uses `treeClasses()` (shared/tree.js): two-word classes only, Alpha Alpha, Alpha Beta … up to the newest official class, so typed older brothers can be given a class like Alpha Gamma and get their row; profiles still pick only from the official `pledge_classes` list.
  - **Arrange** (A/B/C, `holds`; from full screen or ··· › Arrange the tree; migration 0033 `tree_layout`, key = the `u:`/`p:` tree key): per brother `dx` (moves him and his whole line), `gap` (space between his littles), `ord` (his spot among his big's littles); `down` is still stored but ignored since rows come from pledge classes. In Arrange a finger on a brother drags his `dx` (snaps within 14 screen px of right under his big); **Line him up**: under his big (sets his `dx`) or over one of his littles (his `dx` +d and each little's `dx` −d, so only he moves). `layoutTree()` in layout.js applies it everywhere the tree is drawn (Families tab too). `PUT /api/tree/layout {rows, family_id}` saves only changed rows (all-zero rows are deleted), one undoable `tree.layout` history row; no push. `mergeAccounts` moves `u:<old>` keys.
- **Checks:** the phase 10 block and the "round 2: frat families" block of `scripts/smoke.mjs` (Arrange checks are at its end).

## Rush app (web/src/apps/rush/, worker/apps/rush/rush.js + core.js + night.js, shared/rush.js, migrations 0014, 0015, 0027)

Rebuilt inside the main app on 2026-11-12 (the old Netlify/Supabase rush app is untouched and no PNMs were moved). Tile **Rush** (`/rush`).
- **Sign-up desk:** public page `/desk` (rendered from main.jsx without login; `POST /api/rush/signup`). Google-Forms look, photo made on the PNM's phone (240px thumb in `rush_pnms.thumb`, 800px in `rush_photos`). Returning PNMs are matched by phone, then Instagram, then a very close name (never when two full phone numbers differ).
- **Rush roles** live in `rush_roles`, separate from chapter positions, and are set by a top admin in Board › Setup › Roles: `top`, `admin`, `interviewer` (room + optional lead), `runner` (room), `walkout`, `bidder`; no row = brother. `/api/me` returns `rush: {role, room, lead}`. Until a top admin exists, A/B/C act as top.
- **What each role gets** is decided in `state()` in rush.js: brothers get faces, profiles, interests, their own rating and note, and only two statuses (accepted, walked out). Averages, counts, notes, looks, queues and real statuses go to admins only. Interviewers go in blind (their room's queue and profiles only).
- **Tabs:** `rush` (PNMs, everyone) and `rush-job` (label and screen depend on the role; hidden for brothers and the walk-out committee via the tab's `show(me)`).
- **Board** (Board.jsx): one PNM list (sort: highest, most, lowest rated) and the house map with each room's queue filling the rest. Admins only **suggest**: `setFlag()` puts a green (interview) or red (walk out) flag on a PNM (`rush_pnms.flag`, `flag_by`, migration 0015). Only top admins queue PNMs, walk them out or send them to a chapter decision; any of those clears the flag. Chapter decisions wait on their own sheet (header button), off the board.
- **Flow:** a top admin drags a PNM onto a room on the house map (`rush_queue`) → runner taps the name and Go → interviewer Start (green) / Done (red) → each interviewer rates 1–5. `instantBid()` (5+4, or 5+5+4) → status `bid`; anything else → `decision` for the top admins (bid, tiebreak room, chapter decision, walk out). Tiebreak lead picks Bid / Walk out / Chapter decision. The bid runner brings him to the bid room (`bid-in`); the bid giver taps Accepted → `waiting` (waiting room; the bell turns it into `accepted`) or Holding → `holding`.
- **Statuses** (`rush_pnms.status`): active, walkout, walked_out, decision, chapter, bid, **waiting** (took the bid, in the waiting room until the bell), **holding** (has the bid, deciding until Saturday), accepted, declined. All changes go through `applyStatus()`, which sends the pushes and writes a `rush_actions` row with what undo needs. `setStatus` takes `from` so the first top admin wins (409 names who decided).
- **Rush night (phase 7, migration 0027):** `tick()` in core.js (run by the cron and every state read) starts rush at `rush_start_at`, warns top admins 30 minutes before (`rush_warned`) and rings the bell at zero (`rush_bell` = {at, left}; waiting → accepted); each step is a compare-and-set claim. night.js: `/api/rush/start/unlock` (his own password, 15 minutes), `/start/schedule`, `/start/cancel`, `/start/now`, `/api/rush/bell` {ring|pause|resume|plus|minus|set}, `/api/rush/activity`, `/api/rush/actions/:id/undo` (top: any; others: their own, 10 minutes; "Never mind" push to whoever was told), `/pnms/:id/star`, `/pnms/:id/contact`, `/api/rush/recap`. Runners: `/queue/:id/in` and `/queue/:id/skip`; the bid runner (runner with room `bid`, `BID_RUNNER`) and bid giver: `/pnms/:id/bid-in`. `rush_night` = 0 is pre-rush: only admins rate, into `rush_pre_ratings`.
- **Screens (dark, `.screen.rx` on the Rush tabs via `className` in apps.jsx):** Rush.jsx (PNMs grid, Where they landed), Board.jsx, Rooms.jsx (room tiles: drop targets; room sheet; Action needed), Night.jsx (bell strip, start panel and page, activity, recap), Profile.jsx (PNM profile with Send him buttons), Job.jsx (runner, interviewer, bid runner, bid giver), parts.jsx, rush.css.
- **Private until launched:** until a top admin taps Launch (Setup, `rush_launched`), the Rush tile is hidden (`show` in apps.jsx) and every rush route answers 403 to anyone who isn't a top admin (`mine()` in rush.js); the public sign-up desk still works. A top admin's first visit to the Board opens the house map editor (`rush_map_done`, set on the first map save).
- **Practice mode** (Board › Setup › Start practice, top admins only): `setPractice()` saves `rush_practice` (who, when, the launched/open values to put back, and the role being acted), hides Rush from the chapter, turns rush on and adds 12 pretend PNMs (`dedupe_key` `practice:N`) with pretend ratings. The yellow bar (apps/rush/Practice.jsx) lets that top admin act as any role (`rushRole()` returns the acted role plus `real: 'top'`); alone, his interview stars count twice (5 = bid). No pushes are sent. End practice deletes every PNM created since it started and restores the settings.
- **Settings keys:** `rush_practice`, `rush_launched`, `rush_map_done`, `rush_layout` (house map JSON, room uses screening/tiebreak/waiting/bid; default in shared/rush.js), `rush_config` (ready-for-room line, reminder minutes, grad years, `bell_min`, `room_over_min`, `bid_wait_min`), `rush_open`, `rush_open_at`, `rush_night`, `rush_start_at`, `rush_start_by`, `rush_warned`, `rush_bell`, `rush_unlock`.
- **Outreach (phase 12, migration 0031, worker/apps/rush/outreach.js, web/src/apps/rush/Outreach.jsx):** `rush_leads` (owner_id = whose list, NULL = pool; instagram/phone stored normalized with normIg/normPhone) and `rush_outreach_team`. Members (team rows) and real top admins use it whether or not Rush is launched (`who()`; `/api/me` rush.outreach and rush.open). Top admins only: pool, assign (bulk, one push), import, star, committee. Same Instagram or phone = 409 with whose list; `/api/rush/outreach/check` powers the live warning. The desk's `signup()` calls `linkLead()`: sets `rush_leads.pnm_id` and `rush_pnms.contact_id` (if empty) to the list owner. The Rush tab (`RushTab` in Rush.jsx) opens committee members to Outreach except during a rush night.
- **Interests** are rebuilt from every brother's note by keyword (`extractInterests()` in shared/rush.js, neutral topics only).
- **Cron** (`rushCron`, called from index.js): while rush is open, brothers who opened Rush tonight and haven't rated in `nudge_min` minutes get one push.
- **Ratings** are saved on the phone first and re-sent until confirmed (outbox in apps/rush/data.js). Screens poll `/api/rush/state` every 4–15 s; pushes are only a nudge.
- **Checks:** `npm run test:rush` (wipes the local rush tables).

## Housing app (web/src/apps/housing/, worker/apps/housing/, shared/housing.js, migrations 0016–0018)

Started 2026-11-30 by Daniel Perez on branch `danny-changes` (PR #1); reviewed by Zack and released to production the same day. Tile **Housing** (`/housing`, in the More folder), tabs **Cleaning** (`housing`, the main tab) and **Repairs** (`housing-repairs`). An app may have only 2 tabs, so room assignments open from an **Edit** button on Cleaning instead of a third tab.
- **Access levels** (`housingLevel()` in housing.js, also returned by `/api/me` as `housing.level`):
  - `h`: the brother with the chapter role **H** (role switch on). Full access; the only one who picks the housing team.
  - `internal_h`, `external_h`: appointed by the H. Full access. One of each: giving the spot to someone new takes it from the old one.
  - `committee`: appointed by the H.
  - `a`: the brother with the chapter role **A** gets the **same access as the committee** (and can't pick the team). **B and C get nothing extra.**
  - `brother`: everyone else.
- Only appointed levels are stored (`housing_roles`); H and A come from the chapter position, so on Jan 1 the new H takes over automatically. Appointed people stay until the H changes them.
- **Guards:** `needFull(ctx)` = H, Internal H, External H. `needTeam(ctx)` = those plus committee and A.
- **Repairs** (`housing_repairs`, repairs.js): statuses `pending` → `open` (approved) → `done`, or `pending` → `denied`.
  - Anyone (positions too) sends "What broke and where" (120 characters, 20 an hour). Brothers see the open list plus only **their own** pending requests (filtered in SQL) and can cancel their own while pending (deletes the row). Brothers don't get who reported an open repair.
  - Team (`needTeam`): sees every pending request, Approve / Deny, and Done (saves `closed_by`). Deny pushes the reporter "Contact <name> for more info".
  - Full (`needFull`): a push for every new request; Assign an open repair to anyone on the team, themselves included (push to the assignee); History of done and denied repairs from the last 21 days with Bring back (straight to the open list). Rows are kept after 21 days, only hidden.
  - Push links open `/?tab=housing-repairs`. Every change writes Edit history.
- **Cleaning** (cleaning.js; Housing.jsx, Edit.jsx, Team.jsx):
  - Everyone sees the live posting: every pledge class (in list order) with its rooms, "Nothing this time" for a class with none, and "No cleaning posted right now" once it's 24 hours old (`housing_postings.expires_at`). Postings are frozen as names (`classes_json`), so later list changes don't rewrite them.
  - H, Internal H, External H only (`needFull`): **Edit** › Assignments starts from the last posting (`housing_assignments`); Add room picks one or more rooms per pledge class; a room can go to several classes. **Lists** adds and removes pledge classes (`housing_classes`, typed by hand, e.g. Alpha Mu; not tied to profiles) and rooms (`housing_rooms`). Removing one also drops it from the saved assignments. **Post** replaces the saved assignments, posts for 24 hours (a new post replaces the old and restarts the clock) and pushes everyone "Cleaning assignments are up. Open Housing to see your rooms."
  - The H's housing team picker moved into Edit (Housing team row).
- **Routes:** `GET /api/housing/team`, `GET /api/housing/brothers` + `PUT /api/housing/roles` (H only); `GET/POST /api/housing/repairs`, `DELETE /api/housing/repairs/:id`, `POST …/:id/approve|deny|done|restore`, `PUT …/:id/assign`; `GET /api/housing/cleaning` (everyone), `GET /api/housing/cleaning/edit`, `PUT /api/housing/cleaning` (post), `POST`/`DELETE /api/housing/classes[/:id]` and `/api/housing/rooms[/:id]` (full only).

## Announcements app (web/src/apps/announce/, worker/apps/announce/announce.js, migration 0022)

Spring update phase 3a. Tile **Announcements** (`/announcements`, active members only; `posts|bulletin` are in `CALENDAR_RE`), tabs `important` and `bulletin` (one `Board` component in Announce.jsx, its own newspaper look in announce.css).
- **Important:** `holds(ctx,'A','B')` posts; `create()` pushes every active member but the poster (`sendSystemNotification`, link `/?post=ID`). `ack` adds a Got it button; `post_seen` rows (written when he opens the tab, `POST /api/posts/seen`) give A and B `stats` (seen, acked, total). `newsletter` floats a post to the top the NY day it was posted.
- **Bulletin:** `canBulletin()` = A/B, anyone holding any position (`perms.pos`), or a `bulletin_posters` row (A/B manage it: `GET/PUT /api/bulletin/posters`). No pushes. "New" and the red dot compare with `users.bulletin_seen_at`. `bulletinCron()` (every 15 min from index.js) sends one "N new on the bulletin" push once 3 unseen posts have waited `bulletin_nudge_hours` (setting, default 48); `bulletin_nudged_at` restarts the timer. Lists the last 14 days plus pins; `?before=` loads 20 older.
- **Both:** posters edit and delete their own; A and B edit, delete and pin anything (3 pins per board). Optional link (https or an app path), photo (`post_photos`, data URL, served at `/api/posts/:id/photo`) and poll (`insertPoll()` from polls.js; `posts.poll_id`; such polls are left out of the Calendar Polls list and badge). Every change writes Edit history; delete is a soft delete with undo.
- `/api/me` adds `badges.important`, `badges.bulletin` and `perms.canBulletin`. Deep link `?post=ID` opens Important (or the Bulletin if it's there).

## Pool app (worker/apps/pool/, migration 0019)

Erik Sandler's ranked pool ladder, live since 2026-12-07. **2v2** (Dec 8): New match has a 1v1 / 2v2 switch; `a`/`b` hold two ids each; the server refuses uneven sides. Rating math in `replay()` (`CFG.TEAM_K` .75, `TEAM_SELF` .5): team strength = average hidden skill, each player's expected score uses his own rating blended half with his team's average, and every 2v2 change is ×0.75; 1v1 math is unchanged. Tile **Pool** in the **Games** folder (`link: '/pool'`, `tabs: []` in apps.jsx): Home opens it with `location.assign`, and its own back button returns to `/`.
- **Don't change how it looks.** `pool.html` is served as-is; read the integration guide at its top before touching it. `servePool()` in pool.js inserts a `<script>` setting `window.DC_POOL` (user, `isModerator`, `exitUrl: '/'`, `allowAddPlayers: true`, storage that polls `/api/pool` every 15 s) right before the app's script, and gives both scripts a per-request nonce.
- **Own CSP:** `/pool` (and `/pool/`) are in `run_worker_first` and answered by the Worker with a policy of its own (`script-src 'nonce-…'`, `font-src data:` for the embedded fonts, `Cache-Control: no-store`). Every other page keeps `SECURITY_HEADERS`. Don't loosen the main policy for Pool.
- **Service worker:** sw.js caches the Pool page under `/pool` (not `/`) so it never replaces the main shell.
- **Everyone is on the ladder:** `getAll()` lists every active, named account as `user-<id>` (name from `users`), plus the `pool_players` rows not covered by that. So brothers never join or add themselves, new accounts appear automatically, and Ranks shows everyone under Placements until 5 matches (Zack chose this on 2026-12-07). Brothers can't be renamed in Pool (409); removing one only deletes his matches.
- **Data:** `pool_players` (guest names typed in search with random ids, plus a saved `user-<id>` row for each brother who has played, written on `match.add`, so his matches keep a name if he's deactivated), `pool_matches` (ms times, season index, JSON sides, winner, balls left), `pool_meta` (one row: season name, index, past seasons). Ratings are never stored.
- **Changes** (`POST /api/pool/changes`, one change object each): `match.add`, `match.update`, `match.delete`, `player.add`, `player.update`, `player.delete`, `season.rename`, `season.reset`, `season.undo`, `replace`. They're idempotent (the phone retries), and refusals use 400/403/409 so the phone drops them instead of retrying forever.
- **Permissions:** brothers may `match.add` (not over an existing different match) and `player.add` (a guest name with a random id; `user-<id>` for an active brother is a harmless no-op). **Moderators = whoever holds A, B, C or D**, regardless of the Admin › Roles switch (D's switch is off in production to keep D view-only in Calendar). Non-moderators get 300 changes an hour.
- **Checks:** the pool section of `scripts/smoke.mjs`.

## Accounts, roles, permissions

- Tables shared by all apps: `users`, `roles`, `user_roles`, `sessions`, `invites`, `role_requests`, `reset_requests`, `push_subscriptions`, `notifications`, `notification_recipients`, `groups`, `group_members`, `join_requests`, `role_requests`, `audit_log`, `rate_limits`, `settings`, `pledge_classes`, `link_requests`.
- Ways in: **Create your account** with any email (instant while the `signup_needs_approval` setting is off, the default; when an admin turns on Admin › People › Approve new sign-ups, it sends a join request to `join_requests` and no account exists until A/B/C approves), brother join link (instant, no role), exec join link (position needs A/B/C approval), email invite with roles (instant). Join tokens live in `settings` (`join_brother`, `join_exec`), and links are built from the request's address, so share them from the main app address.
- `loadPerms()` (worker/auth.js) builds `ctx.perms`: `roles`, `pos` (Set of position keys held, whatever the switch), `isExec`, `admin` (role `is_admin` AND `enabled`), `canPoll`, `editCats` (calendar categories from enabled roles). A role's `enabled` switch (Admin › Roles) turns its Calendar/admin rights on or off; rights tied to a position in the spring update (A/B member status, F any event, C fines, D budgets) use `holds(ctx, 'A', 'B')` from worker/members.js and ignore the switch.
- **Member status** `users.member` (active/inactive/alumni) is separate from `users.status` (active/deactivated = can log in). Inactive/alumni: no calendar routes (`CALENDAR_RE` in index.js), no notifications (`deliver()` drops them), no notifications gate. **Fresh setup**: `/api/me` returns `setup.needed`; `setup_round` setting vs `users.setup_round`. **Pledge classes**: `pledge_classes` list, `users.pledge_class_id` (+ name kept in `users.pledge_class`). **Profile edits by A/B/C** (round 2): `PUT /api/admin/users/:id/profile` (`editProfile()` in members.js, `holds` A/B/C): name, photo, pledge class from the list, grad year, phone (blank allowed); audit `user.profile` with only the changed columns, undoable (`TABLES.users` cols include name, grad_year, phone, photo; undo of a photo bumps `photo_version`); no push. Admin › People › Incomplete profile › Fix them one by one (`ProfileEdit` in Admin.jsx). **Account linking**: `mergeAccounts()` in worker/members.js; any new column that points at a user must be added to its `USER_REFS`.
- Current production roles: **A, B, C** are admin with every calendar category. **E, G, H, Rush Chair, AMC, Director of Philanthropy, Internal/External Social Chair** each edit only their own category (G = Brotherhood, H = House, E = Alumni and family, Rush = Recruitment, AMC = Associate members, Philanthropy = Philanthropy, Social chairs = Social). **D and F** are exec but view-only on purpose. **Social Editor** is non-exec, Social only. Brothers with no role view, vote and fill in availability.
- **Committees** are Resources `people` items in a section named like "Committees" (`isCommittee()` in resources.js). Members must be accounts. The chair (`isChairOf()`: label Chair/President/Lead, or the position key he holds) and A/B/C edit members via `PUT /api/resources/:id/members`; notifications take audience `{type:'committee', value:itemId}`. **F** gets every calendar category from his position (loadPerms).
- Calendar categories are calendar-only. For a new app that needs per-role rights, see "Permissions" in docs/adding-an-app.md.
- Calendar events can be for specific people (`events.people`, a JSON list of user ids): only they, the creator and exec see them. `visFilter()` in worker/apps/calendar/events.js is the one visibility rule for the event API and the calendar feed. "Committees" are Resources `people` entries in a section named like "Committees" (`loadCommittees()` in web/src/lib.js); the event people picker and Profile read them from there.
- Every permission check happens on the server. The UI only hides buttons.

## Rules to keep

- **D1 limits:** a query takes at most 100 bound values. For lists of ids, bind one JSON string and use `IN (SELECT value FROM json_each(?))`.
- **Security:** every write needs header `x-dc-csrf: 1` and a matching `Origin` (the `api()` client sends it). Use parameterized SQL only. Validate input on the server with `str/int/bool/dateStr/email` from worker/lib.js. Hide exec-only data in SQL, not just in the UI. Secrets go only in Worker secrets.
- **Database changes** only through a new numbered file in `migrations/`. Add every new table to `BACKUP_TABLES` in worker/notify.js (sessions and rate_limits are skipped on purpose).
- **History:** changes users make should write an `audit_log` row with `auditStmt(ctx, {...})` in the same `db.batch`, with a plain-English `summary`. Undo works only for tables listed in `TABLES` in worker/audit.js.
- **Time:** store UTC ISO strings and show New York time through `shared/time.js`.
- **iPhone feel:** use the `ui.jsx` parts. Pages and sheets render into a per-tab layer (`LayerContext`) because a fixed overlay inside a scrolling list moves with the list on iPhone. Use `Screen` for a tab's root, `Page` for pushed screens, `Sheet` for modals.
- **No email** is ever sent. Everything reaches people through push plus the bell inbox.
- **Style:** plain JavaScript, no TypeScript, no UI library, small focused files. User-facing text is short, plain English.

## Commands

Node: on the desktop (`C:\Users\Zack\chapter-apps`) it is installed normally. On the Florida PC it is portable: in Git Bash, start with `export PATH="$LOCALAPPDATA/Programs/node-v26.13.0-win-x64:$PATH"`.

**Spring 2027 update:** built in phases. Instructions in `docs/update/BUILD-PROMPT.md`, decisions in `docs/update/plan.md` (its Build order is the phase list), Rush in `docs/update/rush-notes.md` and `rush-night-screens.pdf`, phone checks in `docs/update/TESTING.md`.

| Do this | Command |
| --- | --- |
| Install | `npm install` |
| Local database | `npm run migrate:local` |
| Run locally (app + API on :8787) | `npm run dev` (or `npx wrangler dev --env staging --port 8787` after `npx vite build`) |
| API checks | `BASE=http://127.0.0.1:8787 npm run test:api` with the local server running |
| Load test (staging) | `npm run test:load` (N=150, SPREAD=60 seconds by default) |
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
