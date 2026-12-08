# App Store app: step-by-step (spring update phase 13)

**Status Dec 8, 2026:** written up only, nothing built. Plan section 6 says this is later and optional, after the spring launch. It needs a Mac with Xcode and the other brother's Apple developer account, and neither is on this computer. The web app stays the app for everyone either way; if Apple says no, nothing changes for the chapter.

## What it adds over the web app

- **Time Sensitive notifications:** the Emergency alarm and event reminders can break through Focus. They still can't get through silent mode; that needs Apple's "Critical Alerts" approval, which Apple rarely gives to groups like ours.
- **Live Activities** (rush bell countdown, check-in open) and a **home-screen widget** (Your week).
- Check-in links from the phone's own Camera open straight in the app.
- Hiding photos in screenshots.
- Android stays on the web app.

## Before starting

1. **A Mac** with the latest Xcode (free from the Mac App Store), plus Node 20 or newer and Git.
2. **The Apple developer account** of the brother who is enrolled ($99 a year, already paid by him). He adds whoever builds it as an **App Manager** in App Store Connect › Users and Access. His name shows as the seller; Apple's App Transfer can move the app to another account later.
3. **Name:** "Delta App" (no Delta Chi marks in the listing, to avoid trademark trouble).
4. An **iPhone** to test on, signed in to TestFlight.

## Build steps (on the Mac)

Each command goes in Terminal, in the repo folder (`chapter-apps`).

1. Get the code and install:
   ```
   git clone https://github.com/Delta-Chi-UF/chapter-apps.git
   cd chapter-apps
   npm install
   ```
2. Add Capacitor (the wrapper that turns the web app into an iPhone app):
   ```
   npm install @capacitor/core @capacitor/ios @capacitor/push-notifications @capacitor/app
   npm install -D @capacitor/cli
   npx cap init "Delta App" org.deltachiuf.app --web-dir dist
   ```
3. Make the app **load the live site**, so normal updates keep showing up instantly without a new App Store version. In `capacitor.config.json` add:
   ```json
   "server": { "url": "https://deltachi.delta-chi-calendar.workers.dev", "cleartext": false },
   "ios": { "contentInset": "always" }
   ```
   The login cookie, Home, every app and the Worker stay exactly as they are.
4. Create the Xcode project and open it:
   ```
   npx vite build
   npx cap add ios
   npx cap open ios
   ```
5. In Xcode: pick the team (the brother's account), set the bundle ID `org.deltachiuf.app`, turn on **Push Notifications**, **Time Sensitive Notifications** and **Background Modes › Remote notifications** under Signing & Capabilities, and add the app icon (use `web/public/icons/icon-512.png` scaled to 1024).
6. Privacy text in `Info.plist` (Apple rejects the app without these):
   - Camera: "Scan the check-in code at chapter events."
   - Location When In Use: "Check that you're at the event when you check in."
   - Photo Library: "Add photos to events, receipts and repair requests."

## Code changes it needs (a Claude Code session can do these)

1. **Native push next to web push.** The app registers with Apple (APNs) through `@capacitor/push-notifications` and sends its device token to a new route, for example `POST /api/push/apns` (new table `apns_tokens`, added to `BACKUP_TABLES` and `USER_REFS`). `deliver()` in `worker/notify.js` sends to both: web push as now, plus APNs for app installs, with `interruption-level: time-sensitive` for the Emergency alarm and event reminders.
2. **Check first:** APNs needs HTTP/2 and a signed JWT (an `.p8` key from the developer account, stored as a Worker secret). Test whether a Cloudflare Worker can call `api.push.apple.com` directly. If not, send through Firebase Cloud Messaging. Web push keeps working for Android and the website either way.
3. **Skip the notifications gate** inside the app when native push is allowed (App.jsx checks web push today).
4. **At least one native feature in version 1** (Apple rejects "just a website"): native push with Time Sensitive is the main one; add the Your week widget or a rush bell Live Activity if review pushes back.
5. Universal links so `/?checkin=…` and `/?event=…` links open in the app (an `apple-app-site-association` file served by the Worker).

## Ship it

1. In Xcode: Product › Archive › Distribute App › App Store Connect.
2. **TestFlight:** add exec as testers first, then the chapter. TestFlight builds last 90 days.
3. **App Review notes:** say it's for one university chapter; give a **demo login** (a staging-style account with sample data, not a real brother); list what data is used (location only at check-in, photos people choose, class schedules, calendar busy times).
4. Ask for **unlisted distribution** (Apple's request form) so only people with the link find it.
5. Allow 1–2 weeks for a rejection and a resubmit.

## Rules that don't change

- Chapter data stays on Cloudflare. Apple never gets the database.
- Web push text is encrypted so Apple can't read it; native push text passes through Apple's servers readable. Keep push text short and never put concern forms or money details in it (already the rule).
- Never run `npm run vapid`: web push keys stay the same, so every web-app install keeps working.
