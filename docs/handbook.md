# Delta Chi Main App — Technical Handbook

Nov 10, 2026 · updated Dec 8, 2026 · @Zack · Paste this whole file into any Claude chat so it understands the chapter app. Lives in the repo at `docs/handbook.md`; keep it current when the app changes.

## Summary

The **Delta Chi main app** is the Florida Chapter's own installable phone app (a PWA). Brothers install it once, log in once and allow notifications once, and every chapter app appears as a tile on its Home screen. **Calendar** was the first app inside it; **Resources** (exec, committees, forms and chapter info with a smart search bar) is the second. Home has one folder at the end of its icon row: **Games** holds **Pool** (Erik Sandler's ranked 1v1 pool ladder, added Dec 7), **Dodgebeer** (chapter Elo rankings, rebuilt from dchi-dodgebeer.netlify.app) and **Delta Die** (the chapter die league, moved in from deltadie.netlify.app with all of its data on Nov 12; the old site stays up until Zack retires it). **Announcements** (Important + Bulletin), **Rush**, **Housing**, **Requests** (budgets and purchases), **Concerns** (hidden until an admin turns it on) and **Family tree** have their own icons, then **Late Plate** (save me a plate from lunch or dinner). A **More** folder (back since Dec 10) holds **Rides** (ride requests from a public form). The Games and More folders are always the last two icons. It started on Nov 3, 2026 as the stand-alone "Delta Chi Calendar" and became the main app on Nov 4. It runs on Cloudflare from one GitHub repo.

| What | Where |
| --- | --- |
| Main app (production) | https://deltachi.delta-chi-calendar.workers.dev (Worker `deltachi`) |
| Main app (staging, test here first) | https://deltachi-staging.delta-chi-calendar.workers.dev (Worker `deltachi-staging`) |
| Old calendar addresses | https://dc-calendar.delta-chi-calendar.workers.dev and `dc-calendar-staging`: same build, same database, cron off, kept so early installs keep working. They show a "This app moved" bar, stamp `users.legacy_seen_at`, and send page loads to the main app once Admin › Old calendar address › Send everyone is on (setting `legacy_redirect`, **on since Dec 20**) |
| Code | https://github.com/Delta-Chi-UF/chapter-apps (private, branch `main`, pushed as `execdeltachi`) |
| Hosting | Cloudflare account execdeltachi@gmail.com, ID `027460c7db2b767ed41def2f119c8634`, Workers Paid plan ($5/month, chosen Nov 4) |
| Local copy | `C:\Users\Zack\chapter-apps` (desktop, Node installed normally); older copy at `C:\Users\zfarb\OneDrive\chapter-apps` (Florida PC) |
| Owner | Zack Farbstein, role A. Not a professional developer: explain in plain language and give exact commands. |
| In the repo | `CLAUDE.md` (orientation for Claude Code), `docs/adding-an-app.md` (step-by-step guide for a new app) |

**Status on Dec 8, 2026:** 148 active brothers. Production runs migrations 0001–0037 (0037 since Dec 20) and `main`. **Round 2** (post-launch fixes, `docs/update/round2.md`, migration 0032) went live on Dec 8 after Zack's staging check. Spring update phases 1–12 went live on Dec 8 (rollback point before the migrations: D1 time-travel bookmark `000000ec-0000000a-0000513b-77248425bc4ea8a2fed729b851b4c9c2`). Every brother redoes the fresh setup (profile check) the next time he opens the app (`setup_round` = 1). Fines start on events from Jan 18, 2027 (`fines_from`). Rush stays hidden from brothers (`rush_launched` = 0) until a top admin taps Launch. Both main app Workers have the push secret `VAPID_PRIVATE_JWK`. UF spring 2027 no-class, reading and finals days are in the school calendar.

**Spring 2027 update:** built in phases on staging and released to production on Dec 8 (phases 1–12; phase 13, the App Store app, is written up but not built). The plan, build instructions, Rush notes and approved Rush screens are in `docs/update/`; the phone checks for each phase are in `docs/update/TESTING.md`.

## How the chapter uses it alongside Flare

From spring 2027 the app handles **events, attendance (QR check-in), important announcements and the bulletin, fines, receipts and recruitment**. **Flare keeps group chats only.** Zack picks the cutover day.

Still don't build chat, points or a contact directory. (Resources lists who holds each position and sits on each committee so brothers know who to ask; it shows no phone numbers.)

## Architecture

One Cloudflare Worker serves the API (`/api/*`) and the built React app (every other path, with single-page fallback) from one address. That gives one login cookie, one service worker, one push registration and one Home Screen icon for every app. All apps live in this repo and this Worker and share one D1 database per environment.

- **Frontend:** React 18 and Vite in `web/`, built to `web/dist`. It's an installable PWA: the manifest is named "Delta Chi" and uses a ΔΧ icon. The service worker `web/public/sw.js` caches the app shell and shows push notifications. Pages load network-first, so a reload picks up a new deploy.
- **Backend:** `worker/index.js` has a route table, the CSRF check, session loading, security headers and the cron entry point. Every permission check happens here, never only in the UI.
- **Database:** Cloudflare D1 (SQLite). The schema changes only through numbered files in `migrations/`.
- **Push:** standard Web Push (VAPID plus aes128gcm), written with WebCrypto in `worker/webpush.js`.
- **Cron:** only the main app Worker runs it. Every minute it sends scheduled notifications, and each one is claimed before sending so it never goes out twice. At 07:00 UTC it backs up every table to KV (kept 31 days) and deletes expired sessions.
- **Time:** stored as UTC ISO strings and shown in America/New_York through `shared/time.js`, which the app and the Worker share. Weeks start on Monday.

What happens on a typical request:

1. The phone opens the URL, and Cloudflare returns `index.html` plus the hashed JS and CSS.
2. The app calls `/api/me` with its session cookie.
3. The Worker checks the CSRF header on any write, looks up the hashed session token, and loads the user's roles into `ctx.perms`.
4. The handler runs parameterized SQL on D1, writes an audit row for any change, and returns JSON.
5. For a notification, the Worker encrypts the message once per phone and posts it to Apple or Google.

## The main app shell (how apps fit in)

- **App registry** (`web/src/apps.jsx`): one entry per app with `id`, `name`, `blurb`, `icon`, `path` (such as `/calendar`), its `tabs` and an optional `badge(me)`. `folder: 'games'` or `folder: 'more'` (`more: true` means the same as `'more'`) puts the app in that folder on Home instead of its own icon; the folders and their order are `FOLDERS` in Home.jsx. `href` makes a link-only app (no path, no tabs) that opens another site in a new tab. `link` makes an app that is its own page on this site (Pool: `/pool`), opened in the same window with no tabs of its own.
- **Home** (`web/src/Home.jsx`): the Home mockup look. Search, icons in rows of 5: the apps, the **Games** folder (Pool, Dodgebeer, Delta Die), the **More** folder (Rides), then **Late Plate** last, the alarm card and event-day banners, Important and Bulletin, Your week, and one week of events with ‹ › arrows. Scan and the bell sit top right.
- **Gates** (`web/src/App.jsx`), in order:
  1. No session shows the login screen.
  2. No name shows profile setup.
  3. If notifications aren't allowed, the app stays locked (skipped on localhost).
- **Tab bar:** `[Home or Apps] + the open app's tabs + Profile + Admin (A, B, C and D)`. On Home it's `Profile · Home · Admin` for A, B, C and D (Home in the middle) and `Home · Profile` for everyone else. Swipe left or right anywhere to move to the next tab, like in Pool (not on Calendar's own tabs, where a sideways swipe changes the month, or Rush). Inside Calendar it's `Apps · Calendar · My events · Profile · Admin` (Polls live inside My events). iPhone tab bars fit 5, so **an app may have at most 2 tabs of its own**.
- **App switching:** `openApp(id, tab?)`, `goHome()`, `go(tabId, focus?)`. Tabs stay mounted once opened, so switching keeps your place. The address bar follows the open app (such as `/calendar`), so links and Home Screen installs from that page land in that app.
- **Deep links** (`follow()` in App.jsx): `?event=ID`, `?poll=ID`, `?availability=ID`, `?admin=<section>`, `?inbox=1`, `?tab=<tabId>`, `?join=<token>`, `?resource=ID`, `?dodgegame=ID`, or a path like `/calendar`. A new app adds its own link types to `readLink()`/`follow()`.
- **`useApp()` context:**
  - Shared values: `me`, `refreshMe`, `toast`, `go`, `openApp`, `goHome`, `appId`, `focus`/`clearFocus`, `dataVersion`/`bump()`.
  - Calendar-only values: `cats`, `canEdit`, `openEvent`.
  - New apps keep their own state in their own components.
- **Shared, owned by the main app:** accounts, roles, login, join links, password resets, profile, notifications, bell inbox, admin, backups and the iOS-style UI kit (`ui.jsx`).

**To add an app**, follow `docs/adding-an-app.md`. In short:

1. Add a numbered migration for the app's tables, and add them to `BACKUP_TABLES`.
2. Write the routes in `worker/apps/<id>/`.
3. Build the screens in `web/src/apps/<id>/`.
4. Add an entry to the registry.
5. Set up permissions. The plan is a `role_permissions(role_id, app, permission)` table so each app gets its own rights.
6. Add notifications, an icon made with `npm run icons`, and API checks in `scripts/smoke.mjs`.
7. Release: staging first, then production.

## Repo map

Plain JavaScript, CSS and SQL; no TypeScript and no UI library. The table lists the original core files; the spring update's files are mapped in `CLAUDE.md` (one section per phase).

| Path | What it does |
| --- | --- |
| `wrangler.jsonc` | Envs `staging` and `production` (main app, cron on), plus `legacy-staging` and `legacy-production` (old calendar addresses, `crons: []`), all bound to the same D1 and KV per environment |
| `package.json` | Scripts. `deploy:staging` and `deploy:prod` build once and deploy both the main app and the old address |
| `migrations/0001`–`0032` | Schema and seed data (see Data model) |
| `shared/time.js` | UTC ↔ New York time, date math, repeat rules |
| `shared/dodgebeer.js` | Dodgebeer Elo math (used by the app to show ratings and by the Worker for notifications) |
| `shared/deltadie.js` | Delta Die league math: standings, team Elo, strength of schedule, player totals, the best-of-3 bracket and the History snapshot, ported formula-for-formula from the old site; `toLeague()` turns API rows into league data |
| `worker/index.js` | Router, CSRF, sessions, headers, cron |
| `worker/lib.js` | `HttpError`, `json`, validation (`str/int/bool/dateStr/email`), tokens, hashing, rate limits, `auditStmt`, `getSetting` |
| `worker/auth.js` | Sessions, `loadPerms`, `/api/me`, login, sign-up (with optional approval), join links, forgot password, profile, directory |
| `worker/admin.js` | People, invites, join links, position and join approvals, roles, resets, groups, settings switches, school days |
| `worker/notify.js` | Notifications, inbox, push subscribe, `sendSystemNotification`, cron sends, nightly backup (`BACKUP_TABLES`) |
| `worker/audit.js` | Edit history, undo/redo (`TABLES` registry) |
| `worker/webpush.js` | Web Push encryption and VAPID signing |
| `worker/apps/calendar/` | `events.js`, `polls.js`, `feed.js` (Google and iPhone Calendar subscription) |
| `worker/apps/resources/` | `resources.js`: list, add, edit, delete (A, B, C), missed searches |
| `worker/apps/dodgebeer/` | `dodgebeer.js`: roster (auto-link to accounts, claim, unlink), games, shoeys and naked miles, player notifications |
| `worker/apps/deltadie/` | `deltadie.js`: league data, answers to game times (auto-confirm), captain score reports, availability notes, photos, claim/unlink; commissioner routes for season, bracket, teams, roster, games, results and History; pushes; the Home badge count |
| `web/src/main.jsx`, `App.jsx` | Entry point; main app shell (gates, tab bar, app switching, deep links, inbox, `useApp`) |
| `web/src/apps.jsx`, `Home.jsx` | App registry; Home screen |
| `web/src/Auth.jsx` | Log in, create account, join-link sign-up, forgot password, waiting screens, profile setup, notification gate |
| `web/src/Profile.jsx` | Profile, test push, "Your calendar" sync link, password, log out |
| `web/src/Admin.jsx` | Every admin screen plus the undo preview |
| `web/src/ui.jsx`, `lib.js`, `styles.css`, `native.css` | UI kit, API client and helpers, look and iOS behaviors |
| `web/src/apps/calendar/` | `Calendar.jsx`, `Events.jsx`, `Polls.jsx` |
| `web/src/apps/resources/` | `Resources.jsx` (search, browse, detail, editor), `search.js` (the search engine), `synonyms.js` (built-in "same idea" word groups) |
| `web/src/apps/deltadie/` | `League.jsx` (League tab: your team, Standings, Bracket, Players, History, How it runs), `Games.jsx` (Games tab: your week's availability, coming up, results), `parts.jsx` (page stack, game/team/player pages, result and game sheets), `Commish.jsx` (commissioner queue, season, teams, roster, everyone's availability), `data.js` (shared loading) |
| `web/src/apps/dodgebeer/` | `Rankings.jsx` (Rankings tab, Hall of Fame, roster), `Games.jsx` (Games tab), `parts.jsx` (game card and page, brother page, pickers, log-a-game sheet), `data.js` (shared loading) |
| `web/public/` | Manifest, `sw.js` (cache `dc-shell-v2`), icons, `_headers` |
| `scripts/` | `smoke.mjs` (end-to-end API checks), `invite.mjs`, `vapid.mjs`, `icons.mjs`, `load-resources.mjs` (bulk-loads Resources entries from JSON; refuses if entries exist unless `--replace`), `import-deltadie.mjs` (loads an export of the old Delta Die site and checks counts and totals match exactly) |

Not in the repo on purpose: `node_modules/`, `web/dist/`, `.dev.vars`, `vapid-keys.json` (the push private key), and `*-qr.png` (QR codes hold the secret join link).

## Data model

There are 66 tables (counted on production Dec 7; the table below lists the main ones). Tables used by every app belong to the main app; each app adds its own tables.

| Table | Holds | Owner |
| --- | --- | --- |
| `users` | Email, password hash, name, photo, grad year, pledge class (name in `pledge_class`, list id in `pledge_class_id`), phone, `status` (active/deactivated = can log in), `member` (active/inactive/alumni), `setup_round` | Main app |
| `pledge_classes` | The one official pledge class list (name, `sort`: newest highest) | Main app |
| `link_requests` | "Link your old account" requests waiting for A, B or C (new account → old account) | Main app |
| `roles`, `user_roles` | Positions with `is_admin`, `can_poll`, `enabled`, `is_exec`; who holds which | Main app |
| `sessions` | SHA-256 of each login token, last seen, expiry (1 year, sliding) | Main app |
| `invites` | Emails invited ahead of time, with pre-approved roles | Main app |
| `join_requests` | Sign-ups waiting for approval (used only while the approval switch is on) | Main app |
| `role_requests` | Positions picked through the exec link, waiting for approval | Main app |
| `reset_requests` | Forgot-password requests (new hash held until approved) | Main app |
| `push_subscriptions` | Each registered phone | Main app |
| `notifications`, `notification_recipients` | Sent and scheduled notifications, the inbox and read state | Main app |
| `groups`, `group_members` | Named groups used as notification audiences | Main app |
| `audit_log` | Every change with a plain-English summary; before and after rows for undo | Main app |
| `rate_limits`, `settings` | Lockouts; settings, switches and join-link tokens | Main app |
| `categories`, `role_categories` | The 10 colored event categories (School events, added Dec 20, is orange and blue) and which roles edit which | Calendar |
| `events`, `event_series` | Events (UTC times, soft-deleted; `people` = JSON list of user ids for people-only events) and repeat rules | Calendar |
| `school_days` | No-class, reading and finals days | Calendar |
| `polls`, `poll_options`, `poll_votes` | Question and pick-a-time polls | Calendar |
| `availability_requests`, `availability_slots`, `availability_responses` | Full-week availability grids | Calendar |
| `calendar_feeds` | Each brother's secret calendar-subscription token | Calendar |
| `event_types` | Saved event types per category (a JSON template that fills in the event form) | Calendar |
| `event_checklist` | Checklist items on an event (text, due date, done by); the owner gets a push the morning one is due | Calendar |
| `event_sober`, `event_rsvps` | Sober monitors on an event (with reminder stamp) and "Can you make it?" answers | Calendar |
| `event_photos` | Event photos (JPEG data URL plus a small thumbnail) | Calendar |
| `attendance`, `event_runners` | Who checked in to an event (present or late, minutes late, scan/code/by hand, distance, who marked him) and the brothers running its check-in. `events.checkin` turns it on; `checkin_secret` makes the changing code; `checkin_lat/lng` is a spot set for that event (otherwise the `house_location` setting) | Calendar |
| `class_schedules` | Each brother's weekly class times (day, start, end, class), imported by A from a CSV or entered by him in Profile | Main app |
| `linked_calendars`, `busy_blocks`, `exams` | Calendar links a brother pasted (Google/iCloud/Outlook for busy times, Canvas for exams; the link is secret and never sent back), the busy times read from them (no names) and Canvas exam titles and dates | Main app |
| `cleaning_months`, `cleaning_days`, `cleaning_signups` | Cleaning sign-ups: each posted month (days each brother picks, times), each day (cap, its House event, leader) and who picked it | Housing |
| `alarms` | Emergency alarms: who sounded it and when, the latest instruction, who gave the all clear (only one open at a time) | Main app |
| `posts`, `post_photos`, `post_seen`, `bulletin_posters` | Announcements posts (board important/bulletin, title, message, link, poll, photo, Got it, newsletter, pin, soft delete), their photos, who saw and tapped Got it on Important posts, and brothers A or B let post on the Bulletin. `users.bulletin_seen_at` / `bulletin_nudged_at` drive the Bulletin red dot and reminder | Announcements |
| `resources_items`, `resources_members` | Resources entries (people, form or info; section, link, details, hidden search words, exec-only, order) and who holds each position or sits on each committee | Resources |
| `resources_misses` | Searches that found nothing (text and count only, no names) | Resources |
| `dodgebeer_players` | The roster (146 names copied from the old site), optionally linked to an account (`user_id`); `autolink = 0` after a hand unlink | Dodgebeer |
| `dodgebeer_games`, `dodgebeer_game_players` | Games (1v1, 2v2, 3v3; winner Red or Buff) and each brother's knocks, got-knocked and finished beer. Ratings are not stored; they're replayed from these. | Dodgebeer |
| `dodgebeer_feats` | Old shoeys and naked miles added from profiles before Nov 11 (5 rows on production). Read-only: nothing adds to it anymore. | Dodgebeer |
| `deltadie_config` | The season (one row): name, start, weeks, current week, playoff size, divisions, locations, locked bracket seeds | Delta Die |
| `deltadie_teams`, `deltadie_players` | Teams (colors, captain) and the roster (team, `role` 'admin' = commissioner, active, `user_id` link to an account, `autolink`). Ids are the old site's uuids | Delta Die |
| `deltadie_games`, `deltadie_game_stats` | Games (week or playoff round/spot, time, status, score, captain's reported score) and each player's points, assists, errors and FIFAs (`legacy` keeps the old tally columns) | Delta Die |
| `deltadie_approvals`, `deltadie_notes` | "Can you make this time?" answers (with a suggested time) and each brother's availability note per week | Delta Die |
| `deltadie_photos`, `deltadie_history` | Player and team photos; frozen copies of finished seasons | Delta Die |
| `pool_players` | Guest names typed in search (random text id), plus a saved name for each brother who has played (`user-<account id>`, `user_id` set) so his matches keep a name if his account is deactivated. Active brothers themselves come straight from `users`. | Pool |
| `pool_matches` | Pool match log: time (ms), season index, sides (JSON arrays of player ids), winner `a`/`b`, balls the loser had left (0–7). Elo, ranks and skill are never stored; every phone replays them from these. | Pool |
| `pool_meta` | One row: current season name and index, finished seasons as JSON | Pool |
| `deltadie_votes`, `deltadie_old_availability` | Kept from the old site for the record (old power-ranking ballots and half-hour grids); nothing shows them | Delta Die |

Migrations, applied in order (never edit one that has run; add a new number):

| File | Change |
| --- | --- |
| `0020`–`0031` | Spring 2027 update (live on production since Dec 8; 0027 = rush night: stars, contacts, bid room, pre-rush ratings, the action log; 0028 = fines and dues: `fines`, `fine_batches`, `excuses`, `fine_appeals`, `money_reports`, `money_payments`, `money_balances`, `money_extensions`, `money_deadlines`, `users.in_house`; 0029 = Requests: `budgets`, `receipts`, `receipt_photos`, `receipt_approvals`, `concerns`, `housing_repair_photos`; 0030 = family tree: `tree_people`, `tree_changes`; 0031 = Rush outreach: `rush_outreach_team`, `rush_leads`). Details per phase in CLAUDE.md |
| `0032` | Round 2 (live Dec 8): `frat_families` (the four frat families: name, patriarch, background color or photo), `frat_family_photos` (every background photo, kept for undo), `tree_people.family_id` (a line's frat family, read on the top person only) |
| `0033` | Tree layout (live Dec 8): `tree_layout` (A, B and C's hand tuning of the drawing, one row per brother: moved sideways, space between his littles, line length, order) |
| `0034` | Rides and Late Plate (live Dec 10): `rides` (requests from the public form: name, party, pickup, phone, status, driver), `ride_drivers` (who is driving and until when), `late_plates` (one per brother per day per meal) |
| `0037` | School events calendar category (id 10, orange and blue), edited by A, B and C (Dec 20) |
| `0036` | Budgets (Dec 11, live on production Dec 13): `budget_approvers` (who the D lets approve purchases), `bank_txns` (Wells Fargo rows from MyGreek, matched to purchases), `bank_rules` (bills the D always expects), `receipts.paid_how` and `receipts.bank_ok_*`, setting `bank_check_from` |
| `0019_pool.sql` | Pool tables (`pool_players`, `pool_matches`, `pool_meta` with its one season row) |
| `0016`–`0018` | Housing tables (team, repairs, cleaning) |
| `0014`–`0015` | Rush tables and flags |
| `0013_deltadie.sql` | Delta Die tables (filled by `scripts/import-deltadie.mjs`) |
| `0012_event_people.sql` | `events.people` for events made for specific people |
| `0011_dodgebeer_game_feats.sql` | `shoeys` and `miles` columns on `dodgebeer_game_players` |
| `0010_dodgebeer.sql` | Dodgebeer tables plus the starting roster |
| `0009_resources.sql` | Resources app tables |
| `0008_join_requests.sql` | `join_requests` table for sign-up approval |
| `0007_calendar_feeds.sql` | `calendar_feeds` for Google and iPhone Calendar sync |
| `0006_exec_edit_rights.sql` | Turned on edit rights for C and every exec position that has a category (D and F stay off) |
| `0005_non_exec_roles.sql` | `roles.is_exec`; Social Editor role |
| `0004_join_links.sql` | `role_requests` |
| `0003_time_polls.sql` | Pick-a-time polls |
| `0002_seed.sql` | Categories, roles, role-to-category rights, Social Committee group |
| `0001_init.sql` | All original tables |

Settings keys in `settings`:

- `join_brother` and `join_exec`: the join-link tokens.
- `exec_can_start_availability`: a switch, default off.
- `signup_needs_approval`: a switch, on in production since Dec 4 (stays on).
- `concerns_on`: a switch, default off (Dec 20): shows the Concerns app. Admin › People › Concern forms.
- Spring update: `setup_round`, `fines_from` (2027-01-18), `mygreek_url`, `bulletin_nudge_hours` (48), `checkin_radius` (150 m), `house_location`, `legacy_redirect`, and the Rush keys (`rush_*`, see CLAUDE.md).

## Accounts, roles and security

**Ways to get an account**

| Route | Result | Approval |
| --- | --- | --- |
| **Create your account** on the login screen | Account with name, no roles, any email | **Admin › People › Approve new sign-ups** is on in production (since Dec 4, for good): the person waits in `join_requests`, A, B and C get a push and approve (picking Active, Inactive or Alumni) or deny. |
| Brother join link (`/?join=<token>`, also printed as a QR code) | Account with name, no roles | None |
| Exec join link | Account plus a requested position | A, B or C approves the position |
| Email invite (Admin › People) | Account with roles picked in advance | None |
| `npm run invite -- <email> A production` | Bootstrap invite for the first admin | None |

Join links are 24-character random tokens. Admin › People can share them, make a new one (which kills the old link and any QR code made from it), or turn them off. The app never sends email.

**Getting in on an iPhone:**

1. The brother creates his account in Safari.
2. The app then has him add it to the Home Screen and log in there. iPhones only allow push from Home Screen apps, and Safari and the Home Screen app keep separate logins.
3. The app stays locked until notifications are allowed, and locks again if they're turned off.

**Fresh setup:** when `/api/me` says `setup.needed` (his `setup_round` is below the `setup_round` setting, or phone, grad year or pledge class is missing), the app shows setup and stays locked until he finishes: photo (optional), name, phone, grad year, pledge class from the list (`POST /api/me/setup`). The spring 2027 update sets the round to 1, so every brother redoes setup once.

**Member status** (`users.member`): Active, Inactive, Alumni. Only A and B change it (Admin › People › a brother, or **Graduating class** to move a whole grad year to Alumni). Inactive and Alumni can log in and see members and profiles (no phone numbers), but get no calendar (the API refuses `/api/events`, polls, availability, school days and the calendar link; the feed stops), no notifications (nothing is delivered to them, bell included) and skip the notifications screen. Later phases also leave them off expected lists and fines.

**Editing a brother's profile (round 2):** A, B, C and D (by position) open Admin › People › a brother › **Edit profile** to change his name, photo, pledge class (from the list), grad year and phone (`PUT /api/admin/users/:id/profile`). No push to him; Edit history row `user.profile`, undoable (old photo included). Email, password and member status are not on that screen. From the **Incomplete profile** filter, **Fix them one by one** steps through everyone missing something.

**Linking an old account:** a brother who made a second account goes to setup › *Already had an account? Link it* or Profile › Account › *Link an old account*. With the old account's email and password it links at once; otherwise he picks his name and A, B or C approve it in Admin › People (both accounts side by side). `mergeAccounts()` in `worker/members.js` moves every row that points at the new account onto the old one (the list `USER_REFS`; add new user columns there), keeps the old account's history, gives it the new email and password, and closes the new account.

**Sessions:** a random 256-bit token is kept in the `__Secure-dc_session` cookie (HttpOnly, Secure, SameSite=Lax). It lasts a year and renews on use, and only its SHA-256 is stored. Deactivating a user deletes all of his sessions.

**Forgot password:** the brother picks a new password, which is held as a hash while his old one keeps working. A, B and C get a push. Approving swaps the hash and signs out his other devices. He can have one open request at a time; it expires after 7 days and is rate-limited.

**Roles** (production; position rights updated Dec 8). Roles belong to the position, so a new exec member takes over by having the role reassigned. Each role's `enabled` switch (Admin › Roles) turns all of its rights on or off.

| Role | Can add and edit | Extra | Exec? |
| --- | --- | --- | --- |
| A, B, C | Every category | Admin tab, edit history with undo, notifications, all approvals | Yes |
| G (Brotherhood), H (House), E (Alumni and family), Rush Chair (Recruitment), AMC (Associate members), Director of Philanthropy (Philanthropy), Internal and External Social Chair (Social) | Only their own category | Polls | Yes |
| D (Treasurer) | Nothing (no Calendar categories) | Admin tab, edit history with undo, notifications, all approvals (admin since Dec 11, migration 0035); approves purchases and names other approvers, pays back, sees the bank discrepancy queue, uploads MyGreek reports, marks payments, gives extensions | Yes |
| F | Calendar switch off on purpose, but rights tied to the position work: edits every event, picks sober monitors, sounds the alarm | Yes |
| Social Editor | Social only | None | No |
| Brother (no role) | Nothing | View, vote, fill in availability, inbox | No |

Exec status decides who sees exec-only events and phone numbers, and who is in the "Exec" notification audience. `loadPerms()` builds `admin` (role `is_admin` AND `enabled`), `editCats` (categories from enabled roles) and `pos` (every position key held, whatever its switch). Rights tied to a position (A and B set member status; later F edits any event, C runs fines, D sees budgets) check `pos` with `holds(ctx, …)` from `worker/members.js`, like Pool moderators, because F's Calendar switch is off in production.

**Security measures**

- **Passwords:** PBKDF2-SHA256 at 100,000 iterations (the Workers maximum, about 22 ms of CPU per login) with a 16-byte salt. Minimum 8 characters, and common passwords are blocked.
- **CSRF:** every write needs the `x-dc-csrf: 1` header and a matching `Origin`.
- **Rate limits:**
  - Logins: 5 failed per email and 100 failed per IP every 15 minutes (raised so a whole chapter on the house Wi-Fi can log in at once).
  - Sign-ups and join links: 40 per IP per hour.
  - Check-in: 30 tries per brother every 10 minutes.
  - Password changes and resets are limited too.
- **No account hints:** login errors never reveal whether an account exists. The one exception: someone waiting for approval who enters their own correct password is told they're still waiting.
- **Exec-only and people-only data:** exec-only events and events for specific people are filtered in SQL (`visFilter` in `worker/apps/calendar/events.js`), and the calendar feed applies the same rule.
- **Headers, SQL and input:** CSP, HSTS and no framing on every response. The one exception is `/pool`, which gets its own policy: its two inline scripts run only with a fresh per-request nonce, and its fonts are embedded (`font-src data:`). Every other page keeps the main policy. All SQL is parameterized, and input is validated on the server.
- **Secrets:** only `VAPID_PRIVATE_JWK`, stored as a Worker secret and never in the repo.

## Features

| Area | As built |
| --- | --- |
| Main app | **Home** (since Dec 8): search bar (events + Resources), Scan button and bell top right, app icons in rows of 5 (Calendar, Announcements, Resources, Rush once launched, Housing, Requests, Family tree, a **Games** folder: Pool, Dodgebeer, Delta Die, a **More** folder: Rides, and **Late Plate** last), then the Emergency alarm card and event-day banners when active, Important and Bulletin, Your week, and one week of events with ‹ › (This week, Next week, Last week…). Keeps the last 6 weeks and the latest announcements on the phone for offline use. One install, login and notification permission for every app; ΔΧ icon |
| Calendar | Month (default), week, day and list views; weeks start Monday; swipe between periods; Today button; category chips that filter and double as the legend; light and dark mode |
| Events | 9 color-coded categories; mandatory events shown solid, optional ones tinted; fine amounts; deadlines; who can see it: Everyone, Exec only, or **Pick people** (single brothers or whole committees from Resources; only they, the brother who made it, and exec see it); weekly, every-other-week or monthly repeats with "this event" or "this and all future" edits; soft delete |
| Calendar sync | Profile › Your calendar gives each brother a secret `.ics` link with "Add to Google Calendar" and "Add to iPhone Calendar" buttons. It covers 60 days back and 400 days ahead, exec-only events go only to exec, it refreshes about hourly, the brother can reset it, and it stops working if he's deactivated. |
| Edit history | Every change logged in plain English; undo and redo with a preview and conflict warning |
| Event extras (phase 4) | **Event types** per category fill in the form (title, time and length, place, mandatory and fine, reminder, banner, Can you make it, sober monitors, checklist); **Duplicate**; tap the place to open Maps; **Reminder** push (15 min to 2 days before); **Banner on the day** (a card on Home and a bar on every screen from a set time until it starts, plus a push then); **Can you make it?** (yes/no; the owner sees who hasn't answered; also on Important posts); **Sober monitors** (A, B, F pick them on Brotherhood, Social and Recruitment events; push when picked and 2 hours before); **Checklist & notes** (exec only; the owner and category editors check items off; the master checklist adds GatorConnect permit 21 business days ahead, risk plan to SFL a week ahead, sober monitors 3 days ahead; push to the owner the morning an item is due); **Photos** (any brother adds; exec or the uploader deletes); **Add to my calendar**; **Search** in Calendar |
| Attendance (phase 5) | **Check-in** switch on any event. Brothers tap the scan button on Home (the camera scans the QR code, or they type the 4 digits) or Check in on the event; their phone must be within 150 m of the house or the event's spot. The code changes every 30 seconds. Late check-ins are flagged with minutes. **Run check-in** (the creator, runners he or A/B/C/D pick, A, B, C, D): QR code, digits, live list, mark by hand, set the spot; A or B save the house's location. **Who's expected**: mandatory events' audience, a cleaning's sign-ups; statuses for the creator, runners, A, B, C, D, F. Scanning with the phone's camera app shows "open the app" |
| Cleaning sign-ups (phase 5) | Housing › Cleaning: the housing team, A or B post a month's days (cap 25 and 2 days each by default, both editable; times); each day is a mandatory House event with check-in. Brothers pick and drop days; full days close; a leader per day runs its check-in; the team sees who hasn't picked enough |
| Availability (phase 6) | Profile › Schedule and linked calendars: his classes (add and remove by hand), Google, iPhone or Outlook calendar links (busy times only, re-read about every 12 hours) and Canvas (exams). Fresh setup offers linking as an optional step. Admin › Class schedules: A imports a CSV (`name,day,start,end,class`) with a name-matching preview; everyone in Admin sees who has no schedule. Admin › Availability heatmap: a week of half hours, 8 AM to midnight, showing how many brothers are free (classes, linked calendars and mandatory events count as busy), tap for names, plus exam load for 8 weeks |
| My events | Calendar's second tab: mandatory events meant for you, events you were picked for, sober monitor shifts, events you said Yes to, your cleaning, and Polls. A red underline on a month day means you're required there. Calendar sync can carry only these ("My events only") and an alert before each |
| Polls | Inside My events (Calendar › My events › Polls). Question and pick-a-time polls; single or multiple choice; named or anonymous; end time; the winning time can become an event; badge counts unanswered polls |
| Availability | Full-week grids in 30-minute slots with a heatmap |
| Notifications | Written by A, B or C to everyone, exec, a group, a role or picked people; send now or schedule; push plus a bell inbox; recipients are fixed when it sends |
| Profiles | Photo, grad year, pledge class, phone (visible to exec only), role badges, committees (from Resources), Appearance (Automatic, Light or Dark, saved on that phone), test push, change password, calendar link |
| Admin | People and invites, join links, the Approve new sign-ups switch, join and position approvals, roles and edit-rights switches, password resets, groups, history, school-calendar shading |
| Resources | Tile on Home (`/resources`, one tab). Three kinds of entry: **People** (an exec position or committee, with brothers from the app or typed names; committees take app accounts only, and their chair can edit the members, each with an optional role like "Chair". A linked brother can show a full name that differs from his account name, e.g. "Erik Sandler" for the account "Erik"; both are searchable), **Form** (a link plus instructions) and **Info**. Grouped by section in browse view, with All/People/Forms/Info filters. Only A, B and C add, edit and delete (undo in Edit history); entries can be exec-only. |
| Resources search | Runs on the phone, updates as you type. Matches word endings, unfinished words and small typos; built-in "same idea" groups (`synonyms.js`) link wording like "give me my money back" and "refund" to reimbursement; each entry also has hidden **Search words**. Title hits count most, then search words and people, then section, then details. The top result shows as a "Best match" card with an Open Form button. Searches that find nothing are saved without names, and A, B and C see them under Resources › Searches that found nothing. Details hold up to 10,000 characters, and indented lines (4 spaces per level) keep their indent. |
| Resources content (Nov 10) | Sections: Exec Board, Committees, Forms, Chapter Info, Bylaws. Bylaws from `Delta-Chi-Bylaws 09.14.2026.docx.pdf`; each section's title is `Art. IX §F · Fines` style and its search words include every way to write the reference. The app is now the source of truth: edit there, not in the loader file. |
| Pool | Under **Games** on Home (`/pool`), Erik Sandler's single-file ranked pool ladder, 1v1 or **2v2** (Ranks · New match · History, Siege-style ranks Copper to Champion, placements, recaps, seasons), live since Dec 7. The page itself is served unchanged from `worker/apps/pool/pool.html` by `servePool()` in `worker/apps/pool/pool.js`, which adds the logged-in brother and server storage (`GET /api/pool`, `POST /api/pool/changes`; phones refresh every 15 s and keep unsent changes until the server takes them). Its back button goes Home. **Every brother with an active, named account is on the ladder as himself from the start** (`user-<id>`, named from his profile, listed under Placements until 5 matches), so nobody joins or adds himself, and anyone can be picked as an opponent. **2v2** (Dec 8): a 1v1 / 2v2 switch on New match; same ladder and ranks, counts toward placements; team strength is the two players' average hidden skill, each player's expected result blends his own rating half and half with his team's average (so the stronger partner gains a little less for a win and loses a little more for a loss), and a 2v2 moves ratings ¾ as much as a 1v1 (about ±19 Elo for an even match). History and match cards show both names on each side. Any brother can log matches and add guest names from search (a typed name can't copy a brother's account name). **Moderators = whoever holds A, B, C or D** (the Admin › Roles switch is ignored here): edit or delete matches, rename or remove players, rename and start or undo seasons (`season.undo`), import. All checked on the server; every change is in Edit history. No push notifications. |
| Dodgebeer | Under **Games** on Home (`/dodgebeer`, tabs Rankings and Games). Same rules as the old site: Elo from 1000, K = 32, team rating = players' average, a loser who finished his beer gains 25% of the winners' gain, +5 per beer knocked and −4 per time knocked (each counted up to 4 a game); boards Overall, 1v1, 2v2, 3v3; tiers Chapter Legend (1080+), Exec Board (1030+), Brother (970+), Associate; Hall of Fame (Sharpshooter, Iron Liver, Shoey King, Naked Mile Legend). New: a brother's roster name links to his account automatically when the names match (or he taps This Is Me), so no "Who are you?"; a "You" card with rank and streak; rating-over-time line; fixing a game, not just deleting it; recent brothers first when picking; undo in Edit history. Any brother logs games and adds roster names. Shoeys and naked miles are logged only inside a game (0–5 each per brother, shown on the game card), so they change only when a game is logged or fixed; profiles just show the totals. Only the brother who logged a game, or A, B or C, can fix or delete it. Only A, B and C rename or remove names (not ones with games). Each brother in a new game (except whoever logged it) gets a push like "1v1 vs Liam B. · +26 Elo, now #1", linking to `?dodgegame=ID`. |
| Delta Die | Under **Games** on Home (`/deltadie`, tabs League and Games). Moved in from deltadie.netlify.app with every record (teams, roster, games, scores, stat lines, bracket seeds, game-time answers, availability notes, photos); standings, Elo, strength of schedule, player totals and the bracket are computed exactly as the old site did (checked against it). Games to 21, win by 2, three a side; playoff rounds best of 3. Brothers: answer "can you make this time?" (six yeses confirm the game, a no sends it back, or suggest another time), write their availability each week, set their own and their team's photo; captains report scores. Commissioners (roster players with the commissioner switch, plus A, B and C): season settings, teams, roster, add/edit/cancel games, enter results with stat lines, forfeits, lock bracket seeds, schedule series games from the bracket, save the season to History. A brother's roster name links to his account by email, then by name, or with "Which player are you?". Pushes: new game or new time (players), someone can't make it or a score was reported (commissioners), final score (players). Home badge: his games waiting on his answer. Links: `?diegame=ID`. Left out from the old site: the shared hour-blocking with the Huck Tuah league (Zack OK'd dropping it), the Excel stats import, the paste-a-slate scheduler and the stand-alone offline scorer page. Old site's Supabase project `wtsbseyqkyesptswtpfe` belongs to an account Zack doesn't know; the export was read through the site while signed in as commissioner. |
| Announcements | Tile on Home (`/announcements`), active brothers only. **Important** (A and B post; every post pushes; Got it; seen counts for A and B; Monday newsletter) and **Bulletin** (positions plus brothers A or B add; no pushes except one reminder after 3 unseen posts sit 48 hours; Load more past 14 days). Posts: headline, message, link, photo, optional poll. Pins: A and B, 3 per board. Looks like a chapter newspaper. |
| Housing | Icon on Home (`/housing`; was under the More folder until the spring update), built by Daniel Perez (PR #1), live since Nov 30. Tabs **Cleaning** (main tab) and **Repairs**. **Cleaning:** everyone sees every pledge class and the rooms it cleans ("Nothing this time" if none) for 24 hours after it's posted, then "No cleaning posted right now". The H, Internal H and External H tap **Edit** to assign rooms to pledge classes (starting from the last posting; a room can go to several classes), keep the pledge class and room lists (**Lists**), and **Post**, which notifies everyone. Access: the **H** (from his position) has full access and picks the team; he appoints one **Internal H** and one **External H** (full access) and any number of **Housing Committee** members; the **A** gets committee access; B, C and every other brother get the least. **Repairs:** anyone sends "What broke and where" (120 characters) and sees only his own pending requests plus the repair list, and can cancel his own before it's approved. The committee and A approve, deny (the brother is told who to contact) and press Done. The H, Internal H and External H also get a push for every new request, assign repairs to anyone on the team (themselves too, with a push to the assignee) and see History: finished and denied repairs from the last 21 days, with who did it, and Bring back. Migrations `0016_housing.sql`, `0017_housing_repairs.sql`, `0018_housing_cleaning.sql`; details in CLAUDE.md › Housing app. |
| Rush (rebuilt Dec 7–8) | Tile hidden from brothers until a top admin taps Launch. Pre-rush: admins rate (kept as pre-rush ratings), top admins star PNMs and set a contact. Rush night: dark scoreboard screens, scheduled start behind the top admin's own password, bells that start with rush (pause, resume, ring now, ±5 min, set a time; rings itself at zero), screening/tiebreak rooms plus waiting room and bid room, bid giver picks Accepted or Holding (Holding until Saturday), Action needed panel, Undo on every decision, activity log, end-of-night recap. Notes stay private to the writer and admins. Outreach lists (phase 12, for summer/fall 2027): an outreach committee with its own lists, pool, import, duplicate check by Instagram/phone, desk sign-ins linked to the list owner |
| Fines and dues (Dec 8) | Profile › Fines and dues for every brother (fines with reasons, 7-day Appeal, MyGreek balance with "Updated" date, Pay in MyGreek). Fines draft themselves 3 hours after a mandatory check-in event (and cleanings) ends, from Jan 18, 2027 on; the C reviews, posts and decides excuses (Excuse button open until the event starts); 15+ min late = half; first chapter miss and first tardy each semester free. MyGreek has no import or API, so the app gives the C a "who to charge" list per amount and reads MyGreek's Payments/Balances/Charges exports (D or C uploads). Flags in Admin › People: yellow owes, red 30+ days or past due. Monday 10 AM fines reminder; due-date reminders |
| Money (Dec 11; its own tile since Dec 13) | Tile **Money** (`/money`) with tabs **Budgets** and **Refunds** (was Requests › Reimbursements). **Concerns** is its own tile (`/concerns`), hidden since Dec 20 until an admin turns it on. **Log a purchase**: what it was for, cost, **budget (required)**, date, and **chapter card or my own money**; own money **needs a receipt photo**. **Any one of A, B, C or D, or an extra approver the D names**, approves or denies (Who approves, D only; **only the D gets the push** for a new purchase, since Dec 20); one decision settles it, nobody decides his own, **nothing is ever approved automatically**. Own-money purchases go to the D's To pay back; he marks **Paid back by Zelle, check, Venmo, cash or other**, and the brother sees "Approved, D to pay you" then "Paid back". **Everyone** sees each budget's progress bar and the public spending list: **date, amount, budget and what it was for, never who**. A, B, D add and change budgets and see every purchase with names and the CSV. **Discrepancies (D only)**: Wells Fargo rows from MyGreek, sent every two days by a scheduled Claude check with the D's bank feed key (`POST /api/bank/ingest`, see worker/apps/requests/bank.js) or uploaded as a CSV, matched to purchases; flags bank charges with no purchase, charges whose purchase isn't approved, and approved purchases or paybacks missing from the bank after 7 days. The D matches by hand, clears with a reason, or sets aside expected bills (mortgage, lawn care). A push when the queue grows, and one when the check stops for 4+ days. Concerns: brotherhood and exec forms, named, only the G reads them, no text in pushes |
| Family tree (Dec 8) | Tile at `/family`, one tab with **Families** (lines drawn top-down, each named after its top brother) and **Pledge classes**. Anyone builds a draft (set a brother's big, add a little, add typed names for alumni not in the app, fix or remove typed names) and taps Send for review; A, B, C and D get one push when changes start waiting (more sends while some wait add none) and one reminder a day at 10 AM while any have waited 20+ hours, and approve or deny in Changes to review; the sender gets a push either way (nobody else). Approvals are undoable from Edit history. Every drawn tree puts **each pledge class on its own row** (oldest on top, Greek letters like ΑΛ down the left), so a big with littles from several years has them on different rows, each joined by one line. Typed names (older brothers not in the app) can get any pledge class back to Alpha Alpha; profiles keep the official list (Alpha Epsilon and newer). **Round 2:** his draft is drawn on his own tree (dashed lines, Pending tags; only he sees it), typed names in his draft can be tapped to keep building, a **Your changes (N)** bar stays at the bottom, no cap per draft and 30 sends an hour. A, B, C and D get **Save to tree** (applies at once, undoable, no push) and may approve their own waiting batches. A third tab, **Frat families** (Tau Rho Beta, Bullseye, Target, BDB): family cards with background, patriarch and count; **Add yourself** (family, big, littles); on anyone: add his big, add a little, put someone between, move under another big, move the whole line; a line's family is set on its top brother. Patriarch: A, B, C or D choose, the patriarch passes it down (one push to the new patriarch only). Background (photo, one of 8 colors or any color from the phone's color picker): patriarch or A/B/C/D, at once, undoable; A, B, C and D also have **Change family colors** under the cards on the Frat families tab. **⤢ Full screen** on a family page: pinch to zoom, Fit shows the whole family, tap the background to hide the buttons, **Sideways** turns the drawing for a landscape screenshot. **Arrange** (A, B, C, D; also ··· › Arrange the tree): drag a brother left or right (he snaps right under his big) or tap him to move him and his line, **line him up** under his big or over one of his littles, spread his littles or change their order; Save applies it for everyone (all tree drawings), undoable in History, no push |
| Rides (Dec 10) | In the **More** folder (`/rides`). Anyone who needs a ride (no account) fills the public form at **/ride**: name, how many people, pickup spot, phone (optional); the page then shows Waiting, "<name> is on the way", or Dropped off, and has Cancel. Brothers: **Requests** tab (who needs a ride, with "I'll get them"; who is on the way), a **Driving** switch (a push for every new request for 8 hours; the tile badge counts waiting requests while it's on), **Form link** to share the form, and Remove for fake requests. **My Car**: his rides with Maps, Call, Text and Dropped off, or Give it back. Requests nobody takes drop off after 8 hours |
| Late Plate (Dec 10) | Last app icon on Home, right before the folders (`/lateplate`). Lunch / Dinner switch; **+ Request a Late Plate** with an optional note ("no onions"). Everyone sees who needs a plate today; whoever is in the kitchen taps **Plate saved** (he gets a push), and he taps **Got it** when he picks it up. He can change or cancel his own. Each day starts empty |
| Attendance, events, alarm (Dec 8) | See the Event extras, Attendance and Cleaning rows. **Emergency alarm** in Profile for A, B and F: hold 2 s, push to every active brother, red bar everywhere, follow-up message, All clear. **A's dashboard** at the top of Admin for A and B |
| Feel | Native iPhone motion (`motion.js`): springs that keep the finger's speed, swipe back from anywhere on a page (the screen under it slides and dims), sheets that follow the finger and close on a flick, calendar pages that track the finger, folders grow out of their icon, squircle icons, haptics through `<Tap>`. Kept short and with no bounce (Dec 20): apps open instantly, nothing scales when pressed |

Change log, newest first:

| Date | Change | Why |
| --- | --- | --- |
| Dec 20 (evening) | **School events** calendar category in Gator orange and blue (migration 0037; A, B, C and the F add them); the 12 Gator football games of fall 2027 added as all-day School events (kickoff times TBA, no reminders). **AMC Committee** added to Resources › Committees as two entries, Retention (lead Jordan Heller) and Education (warden Oliver Schad), with the AMC on both; Ryan Ramirez's app name changed to "Sir" at Zack's request. **Family tree** from Nathan Slotnick's text: Jacob Leifer (Alpha Gamma) under Nathan; Aaron Niazi and Nolan MacLear (Alpha Epsilon) under Jacob; Jack Lobeck (Alpha Eta) under Nolan; Ben Brown (Alpha Zeta) and Rafeh Khan under Aaron; a duplicate Nathan with no class removed (undoable in Edit history). **Weekly backup** to the exec Gmail's Google Drive now runs from Zack's desktop (`scripts/weekly-backup.mjs` + Task Scheduler, Mondays 6:13 AM) into Google Drive for desktop signed in as the exec Gmail; no GitHub secrets. | Zack |
| Dec 20 (later) | **Purchases**: any one of A, B, C or D approves again (plus the D's extra approvers); only the D gets the push. **Password resets** go to the A only (push and Admin › Password resets); after 2 wrong passwords the login screen shows **Ask to be let in**. **Old calendar address** now sends everyone to the main app (`legacy_redirect` on). **Automatic tests on GitHub** for every push and pull request. Live on production Dec 20 | Zack |
| Dec 20 | **Concerns hidden**: the Concerns app is hidden from everyone, the G included, and the server refuses forms until an admin turns on Admin › People › Concern forms (setting `concerns_on`). **Home icons**: Late Plate now comes right before the Games and More folders, so the folders are always the last two icons. **Bell inbox cleared**: every old notification was deleted (681 of them, from Nov 4 on), keeping only Zack's Dec 20 "Please open, need you to put profile info". **Docs caught up** with the Money split, migrations 0035–0036 and the motion files. Live on production Dec 20 | Zack: the G (Matt Hillman) isn't ready for the forms; folders in the middle of the icons don't look symmetrical |
| Dec 20 | Smoother tab swipes: the tabs one swipe away stay drawn just off screen (`.screen.parked` in App.jsx/native.css) instead of hidden, so a swipe moves screens that are already built. | Erik said swiping between Home pages was glitchy. |
| Dec 20 | Home fixes: pressing one app icon no longer dims the whole icon box; the "Delta Chi · Florida Chapter" line at the bottom of Home is gone; Home sits in the middle of the bottom bar (Profile · Home · Admin) for A/B/C/D; swipe left or right to move between tabs everywhere, like Pool (Home, Profile, Admin and every two-tab app except Calendar and Rush). | Erik's list of things that felt off. |
| Dec 20 | Folders (Games, More) open a bit above the middle of the screen (22% down plus the safe area) instead of centered. | Erik said centered sat too low and 12% was too high. |
| Dec 20 | **Calmer motion**: every spring is shorter (0.24–0.34 s) with no bounce; apps open instantly (the zoom from the Home icon is gone); cards, buttons, Money rows and the segmented control no longer shrink when pressed (they dim); no toast spring, switch-knob stretch or large-title stretch; calendar pages slide in a short way; lighter folder blur and push-page dim; Announcements posts no longer fade in one by one. Finger-following sheets, swipe back, folders from their icon, haptics and squircles stay. | Erik found the Dec 19 motion too distracting; Apple's guidance is to keep motion brief and avoid it on things people do often. |
| Dec 19 | **Native motion** (Erik's plan): new `web/src/motion.js` (springs with Apple's duration/bounce, flick projection, rubber band, `attachDrag`, View Transitions helper). Sheets, action sheets and pushed pages move on springs, follow the finger, close on a flick and can be caught mid-close; swipe back works anywhere on a page. Calendar month/week/day pages track the finger. Opening an app zooms it out of its Home icon (Apps zooms it back); folders open as an iPhone-style panel from the folder icon instead of a bottom sheet. Haptics: `<Tap>` in ui.jsx (Toggle, Segmented, tab bar) renders a label for a hidden native switch. Squircle mask on app icons, `corner-shape` on cards where supported, Reduce Motion respected everywhere. Pool: the player picker is a tall sheet with the search pinned on top. | Make the app feel like a native iPhone app. iOS 26.5 stopped script-triggered haptics, so only a real tap on a switch ticks. In Pool the iPhone keyboard covered the search results. |
| Dec 11 | **Budgets** replaces Requests › Reimbursements (branch `budgets-feature`, not live yet). Purchases need a budget and chapter card or own money (own money needs a receipt). Approval moves from any of A, B, C, D to **the D plus approvers he names**; nothing auto-approves. Public budget bars and spending list (date, amount, budget, what it was for). Reimbursement tracking with how he was paid back. D-only **discrepancy queue** fed by a scheduled MyGreek check of the Wells Fargo account every two days. Migration `0036_budgets.sql` | Erik (D) |
| Dec 11 | The D also reviews and saves family tree changes (and gets those pushes), arranges the tree, picks patriarchs and backgrounds, edits brothers' profiles, runs check-in and picks runners on any event, and sees fines excuse photos, like A, B and C. No database change. | Zack asked for the D to have every A, B and C approval |
| Dec 11 | The D is an admin (Admin tab, edit history, notifications, approvals), like A, B and C. Still no Calendar edit rights. Migration 0035. |  |
| Dec 11 | Tab bar: an app with only one tab (Late Plate, Resources, Family tree and others) no longer shows its big red tab button at the bottom; only Apps, Profile and Admin show. Apps with two tabs keep both buttons. | Zack: "It only needs to be there if there's multiple options" |
| Dec 10 | **Rides** (in a new **More** folder) and **Late Plate** (last icon), rebuilt in the main app from the chapter's old Rides and Late Plate apps; public ride form at `/ride`; Home icons now 5 across. Migration `0034_rides_lateplates.sql`; live on production Dec 10 | Zack: "make this app and add it to delta app" |
| Dec 9 | Family tree (live on production Dec 9): pledge class suggestions for typed names go back to **Alpha Alpha** (Alpha Alpha, Alpha Beta … Alpha Nu; the chapter's classes are always two words), and those older classes get their own rows. Profiles keep the official list. | Older brothers who aren't in the app need their real class |
| Dec 9 | Family tree (live on production Dec 9): **one row per pledge class** on every drawing, oldest on top, rows shaded and labeled in Greek letters at the left; littles from later years sit lower with one long line each, rounded corners. Arrange loses "Lines down to his littles" (rows set that now). Every active brother now has a pledge class (set from the brother masterfile and the accepted bids list; Alpha Epsilon added). No database change. | Zack: "each pledge class is row by row" |
| Dec 8 | Family tree (live on production Dec 8): A, B and C get **one** push when changes start waiting, not one per send, then one 10 AM reminder a day while any have waited 20+ hours. **Pool 2v2** (live): 1v1 / 2v2 switch on New match, team rating math (average skill, stronger partner gains a little less, 2v2 counts ¾). No database change. |  |
| Dec 8 | Family tree Arrange (live on production): drag a brother sideways (snaps right under his big) and **Line him up** buttons (under his big, or over one of his littles), so lines can be made exactly straight. |  |
| Dec 8 | Tab bar (live): inside an app, its own tabs are big buttons on their own row, with Apps, Profile and Admin smaller underneath, so it's clear which tabs belong to the app. Home is unchanged. |  |
| Dec 8 | Reimbursements (live): any one of **A, B, C or D** approves or denies a request on his own, any amount (was B and D, plus A over $100). All four get the new-request push; the first decision wins. Everything stays in the app (no MyGreek link). |  |
| Dec 8 | Family tree (live): **full screen** frat family view with pinch zoom, Fit, hide-the-buttons and **Sideways** for landscape screenshots; **Arrange** for A, B and C (move a brother and his line, spread his littles, lengthen lines, reorder). Migration `0033_tree_layout.sql`. |  |
| Dec 8 | Family tree: **Change family colors** button on the Frat families tab for A, B and C, and an "any color" picker in every family's background sheet (no database change). |  |
| Dec 8 | **Round 2 released to production** (migration 0032 applied, both main app Workers deployed). |  |
| Dec 8 | **Round 2 on staging**: Family tree draft preview on his own tree, unlimited changes, A/B/C **Save to tree** and approve their own; **Frat families** tab (Tau Rho Beta, Bullseye, Target, BDB) with Add yourself, insert and move, patriarchs and backgrounds; A, B and C **edit brothers' profiles** in Admin › People with a fix-up mode for incomplete profiles; Requests **Reimbursements** with an optional receipt photo. Migration `0032_frat_families.sql`. Phone steps in `docs/update/TESTING.md` › Round 2 | `docs/update/round2.md`, sections 1–7 |
| Dec 8 | **Spring 2027 update released to production**: migrations 0020–0031 applied and the main app plus the old address deployed. Every brother gets the fresh setup on his next open; fines start Jan 18; Rush stays hidden until launched | Zack approved the release |
| Dec 8 | Load test on staging (`npm run test:load`): 150 brothers logging in, opening the app and checking in from one address, over 60 seconds and over 10 seconds. All 150 succeeded both times (slowest check-in 2.3 s). | Spring update plan, load test |
| Dec 8 | Spring 2027 update, phase 13: the App Store app steps written up in `docs/update/app-store.md` (Capacitor wrapper loading the live site, native push next to web push, App Review checklist). Nothing built: it needs a Mac with Xcode and the developer account | Spring update plan, section 6 |
| Dec 8 | Spring 2027 update, phase 12 (staging; for summer/fall 2027): **Rush outreach lists**. Top admins pick an outreach committee, import a list into the pool, give PNMs to members (one push), star them. Members open Rush to their own list (Followed, Contacted, GroupMe, lead quality, comments), see everyone's lists, and add PNMs with an instant duplicate check (same Instagram or phone refused). A PNM who signs in at the desk is linked to his lead and the list owner becomes his contact. Rules and reminders still to confirm with Zack. Migration `0031_rush_outreach.sql` | Rush notes, outreach section |
| Dec 8 | Spring 2027 update, phase 11 (staging): **A's dashboard** at the top of Admin for A and B (app use this week, notifications on, read rates, fines owed and brothers in arrears, attendance at recent mandatory events, open repairs, receipts, reimbursements and family tree changes, who hasn't seen each Important post, budget bars; each tile opens the names). Send a notification shows an **iPhone lock-screen preview** with a cut-off warning. Resources missed searches get **Answer it** (starts an entry from the missed words). No migration | Spring update plan, sections 18 and 22 |
| Dec 8 | Spring 2027 update, phase 10 (staging): new **Family tree** app on Home. Families drawn top-down from big/little lines, a Pledge classes list and search. Anyone suggests changes (his big, a little, typed names for brothers not in the app); they wait in his draft until he sends them, then A, B or C approve or deny them in the app (push both ways, undo in History). Migration `0030_family_tree.sql` | Spring update plan, section 19 |
| Dec 8 | Spring 2027 update, phase 9 (staging): new **Requests** app (tile after Housing) with two tabs. **Receipts**: any brother sends a receipt with a photo, budget and how he paid; the B and D approve (the A too over $100; the A stands in for the brother's own position), a denial needs a reason, the D marks personal ones Paid back; pushes at each step. Budgets per semester with spent, waiting and left (A, B, D add, change, archive, copy last semester), every receipt and a CSV. **Concerns**: Brotherhood concern and Exec complaint forms, named, read only by the G (reply, close), kept out of Edit history; pushes never carry the text. Housing repairs take an optional photo, and Done takes an after photo and tells the reporter. Migration `0029_requests.sql` | Spring update plan, phase 9 |
| Dec 8 | Spring 2027 update, phase 8 (staging): **Fines and dues**. Profile › Fines and dues for every brother (what he owes, MyGreek balance, Pay in MyGreek, appeal within a week, due dates, payments). Excuses on mandatory events and cleanings before they start (class, test, other; photo proof); the C decides. Fines are drafted 3 hours after mandatory check-in events and cleanings (from Jan 18, 2027; chapter's first miss and tardy per semester free; late = half), the C reviews and posts them (push to each brother). The Finance Committee decides appeals. MyGreek has no import or API, so each posting lists who to charge per amount, and the C or D uploads MyGreek's Member Charges, Member Balances or Payments export to mark fines paid. Red and yellow flags for A, B, C and D (also in Admin › People), extensions from the D, Monday and due-date reminders at 10 AM. Also fixed Announcements failing with more than about 100 ids in one query. Migration `0028_fines.sql` | Fines, excuses and MyGreek in one place (spring update plan, phase 8) |
| Dec 7 | Spring 2027 update, phase 7 (staging): **Rush night**. New dark rush screens per the approved designs. Top admins schedule the start (password, setup check, date and time; it starts by itself), run the **bells** (auto-ring, −5/+5, pause, set, ring now), send PNMs to rooms (drag onto a room tile, or Send him in a profile on a phone), handle **Action needed** (decisions, chapter, suggestions, slow bids; first tap wins) and **undo** anything from Activity. Runners get He's in the room / Can't find him; a bid runner covers the bid and waiting rooms; the bid giver marks **Accepted** (waiting room until the bell) or **Holding** (until Saturday). Stars, contacts, pre-rush ratings (admins, before night 1), Where they landed, night recap. Migration `0027_rush_night.sql` | Rush notes and approved screens for spring 2027 rush |
| Dec 7 | Spring 2027 update, phase 6 (staging): **availability heatmap**. Class schedules (A imports a CSV in Admin with name matching; brothers fix theirs in Profile), linked Google/iPhone/Outlook calendars (busy times only) and Canvas (exam names and dates), an optional calendar step in fresh setup, and Admin › Availability heatmap (free brothers per half hour, who's free or busy, exam load by week). Migration `0026_availability.sql` | Spring update plan, section 15 |
| Dec 7 | Spring 2027 update, phase 5 (staging): **attendance** (Check-in switch on events, scan button on Home, a QR code and 4 digits that change every 30 seconds, location check against the house or the event's spot, late flag, check-in runners, mark by hand, who's expected, "open the app" page for the camera app) and **cleaning sign-ups** in Housing (post days with caps, pick and drop, leaders, who hasn't picked). Login and sign-up limits raised for launch night. Camera scanning uses the browser's QR reader or the `jsqr` library. Migration `0025_attendance.sql` | Spring update plan, sections 13 and 14 |
| Dec 7 | Spring 2027 update, phase 4 (staging): **events**. Event types, Duplicate, Maps link, reminders, event-day banners, Can you make it (events and Important posts), sober monitors, Checklist & notes with the master checklist and due-date pushes, photos, Calendar search, **My events** tab (replaces the Polls tab; Polls opens from it), calendar sync with My events only and alerts, Add to my calendar for one event. Nightly backups split big photo tables. Migration `0024_events_more.sql` | Spring update plan, sections 5, 7, 9, 9b, 10c, 16, 17, 22 |
| Dec 7 | Spring 2027 update, phase 3b (staging): **new Home** (the mockup: search, icons in rows of 4 with only a Games folder, Important and Bulletin, Your week card, one week of events with ‹ ›; keeps the last loaded week on the phone for offline), **Home search** (events with the calendar's visibility rules, plus Resources), **Your week** (Home card and Profile row: mandatory and picked-for-you events, your class's cleaning rooms, polls waiting, repairs assigned to you) and the **Emergency alarm** (A, B or F hold the button in Profile; every active brother gets a push and a red bar on every screen; follow-up instructions and All clear; all in the notification log). Migration `0023_alarm.sql` | Spring update plan, sections 3, 7, 10b and 23 |
| Dec 7 | Spring 2027 update, phase 3a (staging): **Announcements** app (`/announcements`, tabs Important and Bulletin). Important: only A and B post; every post pushes every active brother; optional Got it button and a seen count for A and B; Monday newsletter flag keeps a post on top that day. Bulletin: anyone holding a position, plus brothers A or B add, posts without pushes; red dot for unseen posts and one reminder push after 3 unseen sit for 48 hours. Posts can have a link, a photo and a poll; A and B pin (3 per board), edit and delete anything. Migration `0022_announcements.sql` | Spring update plan, section 4 |
| Dec 7 | Spring 2027 update, phase 2b (staging): **committees** take accounts only and their **chair** (label Chair/President/Lead) edits members (Edit members, drag to reorder); notifications can go to **one committee**; **F** edits events in every category from his position; Admin › People **filters** for A and B (no notifications, not opened in 14 days, incomplete profile, member status, pledge class); Admin › **Committee cleanup**; the **old calendar address** shows a "This app moved" bar, records who still uses it (Admin › Old calendar address) and can send everyone to the main app (`legacy_redirect`). Migration `0021_old_address.sql` | Spring update plan, phase 2 |
| Dec 7 | Spring 2027 update, phase 2a (staging): **member status** (Active, Inactive, Alumni; A and B set it, Graduating class moves a grad year to Alumni; approving a sign-up picks it), **fresh setup** for everyone (phone, grad year and pledge class required), the official **pledge class list** (Admin › Pledge classes, with matching of typed values), and **Link your old account** (old password, or A/B/C approval). Migration `0020_members_setup.sql` | Spring update plan, sections 11, 14 and 22 |
| Dec 7 | Spring 2027 update, phase 1: plan, build instructions, Rush notes and approved Rush screens added to `docs/update/`; phone checks start in `docs/update/TESTING.md`. Checked production: it already runs `main` with Pool and the iPhone zoom fix. On production: Rush practice ended (12 pretend PNMs deleted) with Rush kept hidden until the new Rush launches; UF spring 2027 school days entered (MLK Day Jan 18, spring break Mar 13–20, reading days Apr 22–23, finals Apr 24–30), also on staging | Start of the spring update |
| Dec 7 | **Pool**: every brother's account is on the ladder as himself (no more "Join the ladder" or typing your own name); brothers' names come from their profiles and can't be renamed in Pool; removed the typed "Zack Farbstein" test name | Zack wanted everyone linked like Dodgebeer |
| Dec 7 | **Pool** app live on production (`/pool`, migration 0019): Erik Sandler's pool ladder hooked up to the server with A/B/C/D as moderators, its own nonce-based CSP, and a service worker cache of its own (`dc-shell-v3`). Home now has a **Games** folder (Pool, Dodgebeer, Delta Die) next to **More** (Housing). Also shipped: Resources label inputs at 16px so iPhone no longer zooms in on them | Zack asked for Pool and a Games folder; the zoom fix was waiting in `styles.css` |
| Nov 30 | **Housing** moved into the **More** folder on Home (same address, tabs and access) | Zack asked for it there |
| Nov 30 | Housing released to production (PR #1). Fixed a brother showing twice on the housing team when someone appointed later becomes the H or A, and two API checks that failed on a brand-new local database | Zack checked staging on his phone and approved the release |
| Nov 30 | Housing **Cleaning**: pledge classes and rooms lists, room assignments (Edit button on the Cleaning tab, H/Internal H/External H only), Post shows them to everyone for 24 hours with a push to everyone. Housing team picker moved into Edit. Migration `0018_housing_cleaning.sql` | Daniel's housing spec: the housing team posts who cleans what |
| Nov 30 | Housing **Repairs** tab (report, approve/deny, assign, Done, 21-day History with Bring back) and a **Cleaning** main tab placeholder; the A now gets committee access instead of full access and only the H picks the team. Migration `0017_housing_repairs.sql` | Daniel's housing spec: brothers report what broke, the housing team runs the fixes |
| Nov 30 | **Housing** app started (`/housing`) by Daniel Perez on branch `danny-changes`: access levels (H, A, Internal H, External H, Housing Committee, brother), the housing team list, and the H's screen to appoint the team. Migration `0016_housing.sql` | First step of a housing app; everything else in it will build on who can do what |
| Nov 17 | Calendar: a new event's "End repeat" date now moves with its start date (8 weeks after while untouched, never before the start) | Repeating events more than 8 weeks out (e.g. Jan 23, 2027) failed with "Repeat end date is before the event" |
| Nov 13 | Rush board redone: one PNM list (sort by highest, most or lowest rated) with the house map and room queues filling the rest of the screen. Admins now suggest with a green flag (send to interview) or red flag (walk out) and only top admins queue, walk out or send to a chapter decision. Chapter decisions moved to their own list behind a button. Practice mode has one-tap role buttons. Migration `0015_rush_flags.sql` | Zack needed a bigger map to see queues and drag onto rooms, and a final say over admins' picks |
| Nov 12 | **Rush** app (`/rush`, public sign-up form at `/desk`): PNM sign-up with photo, brother ratings and notes, interests pulled from notes, rush roles (top admin, admin, interviewer, runner, walk-out committee, bid giver) set in Board › Setup, admin board with three PNM lists and a live house map (drag a PNM onto a room), interview rooms with Start/Done and star ratings, instant bid on 5+4 or 5+5+4, top-admin decisions, tiebreak room, holding room and bell, walk-out list, looks rating (admins only), 30-minute rating reminder, spreadsheet download. Private until a top admin launches it; the house map was set and Rush launched on production on Nov 12. **Practice mode** (Board › Setup): one top admin runs the night alone with 12 pretend PNMs, acting as any role, with Rush hidden from the chapter and no notifications; ending it deletes the pretend PNMs. Migration `0014_rush.sql`; details in CLAUDE.md › Rush app. Live on production. Push secret `VAPID_PRIVATE_JWK` set on `deltachi` and `deltachi-staging` | Replaces the 2026 Netlify/Supabase rush app; no PNMs moved, no Google Sheet |
| Nov 12 | **Delta Die** moved into the main app (`/deltadie`, in More), live on production after Zack checked staging. Every Delta Die record from the old site was imported (14 teams, 44 players, 53 games, 36 stat lines, 366 answers, 103 availability notes, 3 photos, the 8-team bracket, 3 old ballots, 39 old grids) and the import checks counts, score totals and stat totals match exactly; standings, Elo, bracket and player totals were checked identical to the old site's. Huck Tuah's 2 players and season row were left out. On production 36 of 44 names linked to accounts by email or name, and 7 more by hand (4 through their Dodgebeer links, plus Jake → Jake Davis, Nicholas Rame → Nicho Rame, ejang@ufl.edu → Edward Jang); only "eriksand@gmail" (a duplicate Erik Sandler sign-up with no team or stats, 2 availability notes) is unlinked. The old site (deltadie.netlify.app) is still up and still takes changes, which won't reach the main app | Zack wanted Delta Die inside the main app without losing any stats, games, scores or the bracket |
| Nov 11 | **Appearance** on Profile: Automatic (follows the phone), Light or Dark. Saved per phone in `localStorage` (`theme`); `data-theme` on `<html>` overrides the system setting in `styles.css` | Brothers wanted dark mode without changing their whole phone |
| Nov 11 | Events for specific people: the event form's Who can see it has **Pick people**, with a Committees section (from the Resources app, yours first) that adds a whole committee in one tap. Those brothers, the brother who made it and exec see it, in the app and in synced calendars. Profiles list the brother's committees | Exec wanted events for one person or their committee without showing them to the whole chapter |
| Nov 11 | Dodgebeer shoeys and naked miles moved into games: each brother's line in a game has Shoeys and Naked miles (0–5); the profile +1/−1 buttons and the `/api/dodgebeer/feats` routes are gone. On production, 124 profile-added naked miles were deleted (118 on Garrett Ingram, 6 on Luke Caiano); the 5 believable single ones were kept as frozen counts | Brothers were spamming other brothers' profiles (Garrett got 118 naked miles in about 2 hours) |
| Nov 10 | Home apps shrunk to one row of small icons; the More list became a **More** folder icon that opens a sheet | Most brothers open the app for "Up next", which now shows about 8 events on a phone instead of 2 |
| Nov 10 | **Dodgebeer** app (rebuilt from dchi-dodgebeer.netlify.app, which had the roster but no games yet) and a **More** list on Home holding Dodgebeer and a link to Delta Die. On production all 139 accounts were linked to roster names (exact names, nicknames like Andy/Andrew, small spelling differences, first-name-only accounts; "James" → James Townsend and "RK" → Rafeh Khan by elimination), and Garrett Ingram was added | Fun apps live in the main app without crowding the main tiles |
| Nov 10 | Resources shows people's full names (linked brothers keep their account link); N. Ta corrected to Brady Ta; people load in one query (D1 allows only 100 bound values per query) | Account names like "Erik" or "Jordan" were too short |
| Nov 10 | Resources loaded on production: 2027 exec board, committees (Internal and External Social, Rush, Assistant H's, J Board, Finance), 6 forms, alumni database, and the full bylaws split into 66 searchable sections, each with a plain summary on top | Brothers can look up any bylaw by number ("Article IX Section F", "art 9 f") or by question ("fine for missing chapter") |
| Nov 10 | **Resources** app: exec, committees, forms and info with smart search; deep link `?resource=ID` | One place to find every form and who to ask, by any wording |
| Nov 8 | Brother sign-up QR code (`brother-signup-qr.png`, kept out of Git) | Easy sign-up in person |
| Nov 5 | **Approve new sign-ups** switch, turned off | Zack wants everyone in without approval until the whole chapter has signed up; he'll turn it back on later |
| Nov 5 | Create your account works with any email (it used to require an email invite) | Brothers sent the plain link were told they needed an invite |
| Nov 4 | Handoff docs (`CLAUDE.md`, `docs/adding-an-app.md`); `calendar_feeds` added to backups | So any Claude Code session can continue the work |
| Nov 4 | Up next shows 10 events over the next two months | Only 3 showed before |
| Nov 4 | Google and iPhone Calendar sync; the app is called "Delta Chi" everywhere with a ΔΧ icon | Brothers wanted events in their own calendar |
| Nov 4 | Edit rights on for C and every exec position with a category; D and F view-only | A, B and C have full rights; each chair edits only their own category |
| Nov 4 | Calendar became the main app (hub); weeks start Monday; old addresses serve the same build | One link and one install for every future app |
| Nov 4 | Non-exec Social Editor role | One brother needed to add social events without exec access |
| Nov 4 | Pages render outside scroll areas; push fix; join links with position approval; notifications required; pick-a-time polls; iOS-style navigation | Problems found in real use |
| Nov 3 | First launch of Delta Chi Calendar | |

Still out of scope: email of any kind, card payments, Face ID.

## Operating it

Release order: run locally and test, then staging, then check on a phone, then production, then commit, then push. Zack has said Claude should run production migrations and deploys itself once staging passes. Commit and push only when Zack asks.

**Run it locally** (on Zack's PC, Node is portable, so in Git Bash first run `export PATH="$LOCALAPPDATA/Programs/node-v26.13.0-win-x64:$PATH"`):

1. `npm install`
2. `.dev.vars` (gitignored) holds `VAPID_PRIVATE_JWK`, `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT`.
3. `npm run migrate:local`
4. `npm run dev`, or `npx vite build` then `npx wrangler dev --env staging --port 8787`. The app runs at http://127.0.0.1:8787, and the notification gate is skipped on localhost.
5. `BASE=http://127.0.0.1:8787 npm run test:api` runs about 680 end-to-end checks (GitHub also runs them on every push and pull request: `.github/workflows/api-checks.yml`; a red X means something broke) covering permissions, exec-only events, resets, undo, polls, join links, sign-up approval and the calendar feed.

**Deploy**

1. `npm run migrate:staging`, then `npm run deploy:staging`
2. Check on a phone against the staging URL.
3. `npm run migrate:prod`, then `npm run deploy:prod`
4. `git commit`, then `GCM_INTERACTIVE=always git push`

**Backups:** every night at 07:00 UTC, each table is saved to KV as `backup/YYYY-MM-DD/<table>.json` and kept 31 days. D1 Time Travel can restore the database to any minute in the last 7 days: `npx wrangler d1 time-travel restore DB --env production --timestamp=<ISO time>`.

**Cost:** Workers Paid at $5/month covers 10 million requests and 30 million CPU-ms. The chapter uses far less than that, so expect $5 a month flat. GitHub is free.

**Common tasks**

| Task | How |
| --- | --- |
| Add brothers | Share the main app link (Create your account), the brother join link, or the QR code |
| Require approval again | Admin › People & invites › New sign-ups › turn on Approve new sign-ups |
| Add exec | Send the exec link, then approve each position |
| New exec on Jan 1 | Admin › People: switch roles per person. Housing follows the H and A; committee chairs follow the Chair label in Resources; Rush roles are separate (Rush › Board › Setup › Roles); concern forms follow the G |
| Remove someone | Admin › People › Deactivate (signs him out everywhere and kills his calendar link; history is kept) |
| Approve a password reset | Admin › Password resets (only the A sees it, since Dec 20), after confirming it's really him. A brother who types a wrong password twice sees an **Ask to be let in** button that sends the request |
| Undo a bad change | Admin › Edit history › Undo |
| Kill a leaked join link | Admin › People › New link or Turn off (then make a new QR code) |
| Look at live data | `npx wrangler d1 execute DB --remote --env production --command "SELECT …"` |

**Gotchas learned the hard way**

- **Push secret:**
  - Set `VAPID_PRIVATE_JWK` from Git Bash using the `privateJwk` field of `vapid-keys.json` (command at the top of this file). Windows PowerShell adds an invisible byte-order mark, which once broke all push.
  - Never run `npm run vapid` again: new keys break every phone's notifications.
- **Two Workers per database:** the main app and the old address share it, and only the main app runs cron. Every deploy script deploys both.
- **Transient Cloudflare errors:** wrangler sometimes fails with Cloudflare error 7403 ("account is not valid or not authorized"). It's temporary; just run the command again.
- **Editing files:** PowerShell `Get-Content`/`Set-Content` garbles · – Δ. Use Git Bash, Python or the editor.
- **Command quirks:**
  - `git push` from a non-interactive shell needs `GCM_INTERACTIVE=always`.
  - `wrangler d1 migrations apply` has no `-y`; it runs without asking when not interactive.
  - If `localhost` hangs for the API checks, use `127.0.0.1`.
- **iPhone behavior:**
  - A fixed overlay inside a scrolling list moves with the list, so pages and sheets render into a per-tab layer (`LayerContext` in `ui.jsx`).
  - iPhone locks a web app's name and icon at install time.
  - Since iOS 26.5, `haptic()` from script is silent on iPhone. Controls that should tick use `<Tap>` (ui.jsx), which renders a `<label>` for the hidden switch so the finger's own tap fires it.
  - Gestures in sheets and pages skip anything with `touch-action: none` or `data-nodrag`, and any list that isn't scrolled to its edge (`atEdge()` in motion.js). Give a custom drag area one of those so it isn't taken over.
  - When changing `sw.js`, bump its `CACHE` name.
- **The URL is permanent:** don't change the main app's address. Every brother would have to reinstall, log in again and re-allow notifications.

## Reference

| Item | Value |
| --- | --- |
| GitHub | `Delta-Chi-UF/chapter-apps`, pushed as `execdeltachi` |
| Cloudflare account ID | `027460c7db2b767ed41def2f119c8634` |
| workers.dev subdomain | `delta-chi-calendar.workers.dev` |
| Workers | `deltachi`, `deltachi-staging` (main app); `dc-calendar`, `dc-calendar-staging` (old addresses, cron off) |
| D1 staging / production | `dc-calendar-staging` `91adb6e9-225a-461d-afab-2318f4a91711` / `dc-calendar` `bb172e30-c171-4c85-8b62-b03aee6fb088` |
| KV backups staging / production | `2990163f8ccd4867a4ef0a35e28cf6c5` / `ffc4b69bcf1d4652951f511374180fdf` |
| VAPID | Public key in `wrangler.jsonc` vars; private key = Worker secret `VAPID_PRIVATE_JWK` plus local `vapid-keys.json`; subject `https://github.com/Delta-Chi-UF/chapter-apps` |
| Cron | `* * * * *` on the main app only; backup at 07:00 UTC |
| Compatibility date | `2025-06-01` |
| Stack | React 18.3, Vite 6, Wrangler 4, Node 26 |

**Commands**

| Do this | Command |
| --- | --- |
| Install | `npm install` |
| Run locally | `npm run dev` |
| API checks | `BASE=http://127.0.0.1:8787 npm run test:api` |
| Migrations | `npm run migrate:local` · `migrate:staging` · `migrate:prod` |
| Deploy (main app plus old address) | `npm run deploy:staging` · `npm run deploy:prod` |
| Bootstrap an admin | `npm run invite -- <email> A production` |
| Icons | `npm run icons` |
| Log in to Cloudflare | `npx wrangler login` |
| Live logs | `npx wrangler tail --env production` |
| List secrets (names only) | `npx wrangler secret list --env production` |
| Query production | `npx wrangler d1 execute DB --remote --env production --command "…"` |
| Restore to a time | `npx wrangler d1 time-travel restore DB --env production --timestamp=<ISO>` |
