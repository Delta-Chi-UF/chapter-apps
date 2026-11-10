# chapter-apps

The **Delta Chi main app** for the Florida Chapter of Delta Chi: one phone-first, installable web app (PWA) on Cloudflare that holds every chapter app. Calendar is the first app inside it.

**Working on this repo (people or Claude Code): start with [CLAUDE.md](CLAUDE.md). To add an app, follow [docs/adding-an-app.md](docs/adding-an-app.md). The full handbook is [docs/handbook.md](docs/handbook.md).**

| Environment | URL |
| --- | --- |
| Staging (test here first) | https://deltachi-staging.delta-chi-calendar.workers.dev |
| Production | https://deltachi.delta-chi-calendar.workers.dev |
| Old calendar address (same app, kept for early installs) | https://dc-calendar.delta-chi-calendar.workers.dev |

## How it's built

- **Frontend:** React + Vite (`web/`), installable PWA with manifest, icons and a service worker (`web/public/sw.js`) for offline shell and Web Push.
- **Backend:** one Cloudflare Worker (`worker/`) that serves the API under `/api/*` and the static app for everything else. Every permission check happens here.
- **Database:** Cloudflare D1 with migrations in `migrations/`. Accounts, roles, sessions and notifications are shared by every app; each app adds its own tables.
- **Push:** standard Web Push (VAPID + aes128gcm), implemented with WebCrypto in `worker/webpush.js`.
- **Time:** events are stored in UTC and shown in America/New_York (`shared/time.js`, used by both the Worker and the app).
- **Cron:** runs every minute to send scheduled notifications; at 07:00 UTC it backs up every table to KV (kept 31 days) and cleans up expired sessions.

### Security notes
- Passwords: PBKDF2-SHA256, 100k iterations (the Workers maximum), 16-byte salt; common passwords blocked; min length 8.
- Sessions: random 256-bit token in a `Secure; HttpOnly; SameSite=Lax` cookie lasting a year and renewed on use; only the SHA-256 of the token is stored.
- CSRF: every change request needs the `x-dc-csrf` header (impossible cross-site without CORS, which is never allowed) and a matching `Origin`.
- Rate limits: logins (5 per email / 30 per IP per 15 min), signups, password changes and reset requests (per email, IP and device).
- Exec-only events are filtered in SQL and return 404 to brothers.
- CSP, HSTS, `X-Frame-Options: DENY`, nosniff and referrer policy on every response (`worker/lib.js`, `web/public/_headers`).

## Running it locally

Requires Node 20+.

```bash
npm install
npm run vapid                 # creates vapid-keys.json (gitignored)
```

Create `.dev.vars` (gitignored) with `VAPID_PRIVATE_JWK=...`, `VAPID_PUBLIC_KEY=...`, `VAPID_SUBJECT=http://localhost:8787`, then:

```bash
npm run migrate:local
npm run dev                   # builds the app and serves everything on http://localhost:8787
npm run test:api              # end-to-end API checks against the local server
```

## Deploying

Always deploy to staging first and test on a phone.

```bash
npm run migrate:staging && npm run deploy:staging
npm run migrate:prod && npm run deploy:prod
```

Secrets (never in the repo): `wrangler secret put VAPID_PRIVATE_JWK --env staging|production`.

## First admin / bootstrap

The app is invite-only. The very first admin is invited from the command line:

```bash
npm run invite -- someone@example.com A production
```

They open the app, tap **Create your account** with that email, and can invite everyone else from **Admin › People & invites**.

## Changing exec on Jan 1

Roles belong to the position. In **Admin › People**, open each brother and toggle roles. In **Admin › Roles & edit rights**, switch a role's edit rights on or off (the test phase starts with A, B and both social chairs on).

**Open question from the spec (availability):** handled as a switch. **Admin › Roles › Exec editors can start them** is off by default, so only A, B and C can start availability requests.

## Restoring a backup

Nightly backups live in the `BACKUPS` KV namespace as `backup/YYYY-MM-DD/<table>.json`. D1 Time Travel can also restore the database to any minute in the last 7 days on the free plan:

```bash
npx wrangler d1 time-travel restore DB --env production --timestamp=2026-11-03T12:00:00Z
```

## Adding a custom domain later

Add the domain in Cloudflare and attach it to the `deltachi` Worker (Settings › Domains & Routes). No code changes are needed. Moving brothers to a new address means they reinstall, log in again and re-allow notifications, so do it before the whole chapter installs.
