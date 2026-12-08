# Delta App Update — Plan

Started Dec 4, 2026 · Updated Dec 7, 2026 (evening) · @Zack · Home mockup: https://claude.ai/artifact/WPCnCEdUgf9GfhgTmAWNt4 · Working plan for the next big update to the Delta Chi main app. We plan here, then hand Claude Code the build, phase by phase. Read with `Delta Chi Calendar — Technical Handbook.md` (how the app works today) and `claude/Flare — Feature Handbook.md` (what we're replacing).

**Where the details live:** Rush details are in the **Rush App — Change Notes** doc (https://claude.ai/artifact/FypfCfZD3q73qoE5udhf4D; pointer in `claude/Rush change notes.md`) and the Rush night screens (canvas https://claude.ai/artifact/KLcbVyWpaELwbzvvajLeTP; PDF in the project: `Rush App — Rush Night Screens.pdf`). Pool details are in `claude/Pool app review.md`. Everything else is here. As of Dec 7 this doc has been cleaned: older decisions that were replaced are gone, so what's written below is current. The change log at the bottom is history only.

Status key: **Decided** (build it this way) · **Leaning** (Claude's recommendation) · **Open** (needs Zack's answer).

**Dec 7, 5:10 PM: Zack approved every Leaning item in this doc as written. Build them as decided.** (His changes that day are already written in: bulletin load-more, family tree on Home, family tree review by A, B and C.)

## Zack's to-do (things only Zack can do)

- [x] **MyGreek:** checked in MyGreek on Dec 8: no charge import and no API. Charges are made per amount (Create Charge, then Charge Members); the app lists who to charge per amount. Reports: Balances › Member Charges export (best), Member Balances or Payments. The C or the D uploads.
- [ ] **Class schedules:** collect every brother's schedule screenshot and send them to Claude in a planning chat. Claude reads them and makes the import file (section 15). No Anthropic API key needed.
- [ ] **Copy `.dev.vars` and `vapid-keys.json`** to the desktop (from the Florida PC; it lives in OneDrive, so check OneDrive first). Only needed for testing push locally; production already has its push secret. Never make new push keys.
- [ ] **Bulletin reminder timer length** (start: 2 days after 3 unseen posts).
- [ ] **Spring 2027 chapter events** for the calendar (Claude can look up UF's no-class, reading and finals days).
- [ ] **Spring budget allocations:** typed into the app by A, B or D once receipts ship (they're editable settings, not needed to build).
- [ ] **Later, only if we do the App Store app:** the other brother's Apple developer account (section 6).
- [x] Rush night screens reviewed and approved (Dec 7).
- [x] Pool hooked up at `/pool` with a Games folder on Home, committed and pushed to `main` (Dec 7, commits 636006d and 8321f36, migration `0019_pool.sql`). Checked Dec 7: production runs this code (deployed 1:08 PM, all 19 migrations applied).
- [x] Sign-up approval turned on in production (Claude, Dec 4). Stays on for good (Dec 7).
- [x] iPhone zoom fix made in the code (Resources editor label field, 13 → 16 px). Committed in 636006d and live on production since Dec 7.

## Rules for the whole update

- **Web app first (Decided Dec 7).** The whole update ships on the current app (Cloudflare, installed from the website). Nothing waits on Apple. A real App Store app is a later, optional step (section 6); if it never happens, nothing is lost. Parts that only work in a real app (Live Activities, widgets, Time Sensitive notifications, screenshot hiding) are not built in this update.
- **iPhone first.** Every screen is designed for an iPhone held in one hand (about 390 px wide). Android must fully work too (check-in especially). Desktop and iPad only need to not break, except the Rush top-admin board, which is built for a computer too.
- Keep the app's rules from the handbook: max 2 tabs per app, permission checks on the server, new tables through new migrations, every change in Edit history, no email.
- **Edit history stays as it is (Decided Dec 7).** New apps log their changes the same way current apps do. No hiding or redacting.
- **Every new sign-up needs approval (Decided Dec 7).** The Approve new sign-ups switch stays on permanently. Approving a sign-up also sets his status (Active, Inactive, Alumni).
- **Notifications (Decided Dec 4, alarm added Dec 7):**
  - **Everyone** gets only: Important announcements, the Bulletin reminder, custom notifications from A and B, event-day banners/reminders, and the Emergency alarm.
  - **Only the people involved** get: Rush-night pushes (runners, interviewers, bid givers, admins), approvals (password resets, sign-ups) to A/B/C, repair requests to the housing team, check-in runner assignments.
  - **No game pushes at all** (Dodgebeer, Delta Die, Pool), and nothing unimportant.
- Step 0 for Claude Code: copy the updated handbook, this doc, the Rush notes and the Rush screens PDF into `docs/`, and check this desktop has Node.

## Look and feel (Decided Dec 7)

- **Home keeps the Home mockup look:** https://claude.ai/artifact/WPCnCEdUgf9GfhgTmAWNt4
- **Every app gets its own design,** based on Zack's design prompt (`claude/Rush design prompt.md`) and Claude's judgment. It should feel like one app holding many separate apps.
- **Rush uses the approved Rush night screens** (dark "scoreboard" look; Big Shoulders Display for numbers and headings, Barlow Semi Condensed for text; green Accepted, blue Holding, amber decision, red walk-out, always with a word label).
- Home mockup tokens (Home, and the default for shared screens like Profile, Admin and sheets — Leaning): background `#f2f2f7`; cards white, 16 px corners, no shadows; text `#1c1c1e`, secondary `#6e6e73`, separators `#e5e5ea`; accent ΔΧ red `#b3122e`; alert red `#ff3b30` only for badges; iOS system font (large title 32 px heavy, section headers 20 px bold, body 15 px, meta 13 px); section header row with "See all" on the right; tap targets at least 44 px; pill-shaped ‹ › week buttons; event rows with day/date block, thin category color bar, title, then time · place · Mandatory. Dark mode uses the same structure with the app's existing dark colors.

## 1. Rush (Decided Dec 7; full detail in the Rush App — Change Notes doc)

**Must be live by the first spring rush night (late January; the screens use Mon Jan 25).** The Rush notes doc and the approved Rush night screens win on every detail. Screens not drawn yet (house map view, activity and undo log, walk-out committee view, full-screen photo, end-of-night recap) follow the same look. Summary:

- **Two modes.** Pre-rush (the normal state): everyone sees PNMs who've been here; ratings hidden from brothers; admins and top admins can rate; admins can toggle a profile to its pre-rush version; top admins can star a PNM and set an informal contact (shows on the profile, sends nothing). Rush: rush-night screens stay locked until rush starts.
- **Starting rush:** a top admin enters a password, checks setup, then sets the start time; it starts on its own at that time. Several clicks, no second approver. Time can change until it starts; 30 minutes before, it warns about empty rooms or missing roles.
- **Brother view:** big photo cards (3 per row on iPhone), his own stars only, no @Instagram or hometown on the card. The All list holds only active PNMs in the house. A ··· button opens a full page with tabs Accepted · Holding · Walked out, color coded. Tap a profile photo for full screen. Remove the AI-sounding note hint.
- **Top admin board:** dense PNM grid (3 per row on phone, as many as fit on a computer); room tiles in 3 rows of 2 (Screening 1 | 2, Screening 3 | Tiebreak, Waiting room | Bid room); an **Action needed** panel (Decisions needed + Walk-out list) that never pushes the PNM list down; Accepted / Holding / Walked out open as full lists; Undo on every decision.
- **Flow:** the holding room is now the **waiting room**; new **bid room** where the Rush Chair waits; one runner per interview room plus one for the bid and waiting rooms; the bid giver has only **Accepted** or **Holding** (no declined); Holding = has his bid, deciding until the end of the week. The bell only clears the waiting room.
- **Walk-out committee** sees ratings (with who gave each) and can suggest walk-outs. **Looks:** admins pick 1–10, the average shows.
- **Bells:** start when rush starts, not on the wall clock. Top admins can Pause, Resume, Ring now, set the next bell to any time, and use −5 / +5 min. Every phone shows the same countdown (save the bell as a clock time). Top admins get a notification at zero.
- **Spring outreach** is a Google Sheet (built Dec 7: DX Recruitment Mastersheet Spring 2027). **In-app outreach** (summer/fall 2027) is a late phase; layout not confirmed.

## 3. Home screen

**Decided**
- **Icons on Home (Dec 7):** Calendar, Announcements, Resources, Rush, Housing, Family tree, plus a **Games** folder (Dodgebeer, Delta Die, Pool). No More folder. Icons sit in rows of 4 (two rows), on phone and computer.
- "Up next" is replaced by one week of events with ‹ › arrows on either side of the label (Last week, 2 weeks ago… / This week / Next week, In 2 weeks…). Tapping an event opens it.
- Important announcements show on Home; tapping the area opens Announcements.
- One search bar at the top (section 7). A small "Your week" card (section 10b).
- **Keep the last-loaded week on the phone** so Home works without signal.

**Leaning**
- Order, top to bottom: search → app icons → active banners (Emergency alarm, then event-day banner) → announcements → Your week card → This week.
- Announcements area: **Important** newest one full width plus any unread; **Bulletin** as a compact row under it (pinned post(s) plus a "3 new" count). Side by side on iPad or desktop.

## 4. Announcements app: Important + Bulletin

**Decided**
- **One app with two tabs:** Important · Bulletin.
- **Important:** only A (Zack) and B (Michael Lieberman) post. Every one sends a push. For where to be and when, things everyone must do, and sign-ups everyone should do. About 5 a week, never more than 8.
- **Bulletin:** every exec member and director, plus anyone A or B gives access, posts freely (no approval). **No pushes** except the reminder below. Only A and B change who has access and can edit or delete anyone's post; posters can edit or delete their own. Posts can be pinned.
- **Bulletin reminder:** red dot for unseen posts. Once a brother has 3+ unseen posts a timer starts; if he still hasn't opened the Bulletin when it runs out, one push ("3 new on the bulletin"). Opening the Bulletin clears it; a push restarts the timer. Timer length decided later (start 2 days).
- **Monday newsletter** is the Monday Important post, pinned to the top of Important that day.
- **Polls move here:** a poll attaches to a post.
- Flare cutover: Zack picks the day the chapter switches from Flare's Important Announcements chat to the app.

**Leaning**
- Posting rights follow the A and B **positions**, not names.
- Important posts: optional **Got it** button and a "seen by 112 / 148" count only A and B see.
- Pins: A and B pin anything; posters can't pin their own; max 3 pins.
- **Bulletin posts never expire (Decided Dec 7).** The Bulletin loads the last 14 days (pinned posts always on top), with a **Load more** button for older posts.
- Posts can have a link and an optional photo.
- No comments or reactions on bulletin posts.

## 5. Event reminders and banners (Decided)

- The event form gets **Reminder** (time before) and **Banner from** (time of day).
- On the day, an in-app banner shows at the top of Home and every app from the set time until the event starts or he dismisses it, plus a push at the same time.
- Not possible in the web app: keeping a notification on the lock screen. Whether banners stay is each brother's iPhone setting (Temporary or Persistent). Live Activities and Time Sensitive notifications come only with the App Store app (section 6).

## 6. App Store app (later, optional; Decided Dec 7)

- **Not part of the spring launch.** The web app is the app. Try the App Store version after launch; if Apple rejects it, nothing changes for the chapter.
- **Main reason to do it later:** the Emergency alarm (and event reminders) could break through Focus mode as Time Sensitive notifications. Web-app pushes already show on the lock screen like any notification, but Focus and silent mode hold them.
- **Account:** another brother's existing Apple developer enrollment (Dec 7). His name shows as the seller and he controls the listing; if that changes, Apple's App Transfer moves the app to another account.
- **Name:** "Delta App", with no Delta Chi branding if that's what avoids trademark trouble.
- **Data:** chapter data stays on Cloudflare either way; Apple doesn't get the database. The difference is push text: web push is encrypted so Apple's servers can't read it; native push text passes through Apple readable.
- **How:** wrap the same React app with Capacitor; it loads from Cloudflare so normal updates stay instant. Needs a Mac with Xcode. Distribute by TestFlight, then an unlisted App Store listing. Android stays on the web app.
- **What it would add:** Time Sensitive notifications, Live Activities, a home-screen widget, the phone's own camera opening check-in links straight in the app, and hiding photos from screenshots.
- **Known technical check:** Apple's push service needs HTTP/2; test whether the Cloudflare Worker can send to it directly, or send through Firebase. Web push keeps running for Android and the web app either way.
- **App Review checklist (when it happens):** native features in the first version (Apple rejects website-only wrappers); a demo login with sample data; note that it's for unlisted distribution, then file the unlisted request; privacy details (location at check-in, photos, class schedules, calendar busy times); allow 1–2 weeks for a rejection and resubmit.

## 7. Search on Home and Calendar (Decided)

- One search bar on Home that searches **events and Resources** together; a search bar on Calendar (events only).
- Leaning: Home loads the same Resources list and search engine as Resources. Events use a small server search (title, location, past and future) with the calendar's visibility rules. Results in sections: Events, Resources (best match card with Open Form).

## 8. Receipts, reimbursements, budgets (Decided Dec 4)

- Built into the app (replaces the Google Form). **Every brother** can submit a receipt. Budgets and totals are **A, B and D only**.
- Leaning: lives in a **Requests** app. Photo, budget, item, cost, purchase method. Real approval per the bylaws (B and D; over $100 A, B and D). Personal Payment receipts become reimbursements tracked until the D marks them paid. Live budget totals (allocated, spent, remaining, % used) with a warning near the limit. CSV export.
- Budget allocations are editable in the app by A, B and D (Decided Dec 7), so building doesn't wait on the numbers.

## 9. Event checklist and notes (Decided Dec 4)

- Every event gets a **Checklist & notes** section, visible to exec, editable by the event's owner, A, B and **F**.
- **F can edit any event** (a new, separate F right, not his old category switch).
- Big events start from the master Event checklist, with reminders to the owner (GatorConnect permit 21 business days ahead, risk plan to SFL a week ahead).

## 9b. Event types, duplicate, Maps (Decided Dec 4)

- After picking a category, a menu shows that category's **saved event types** plus **Custom**. A type fills in title, mandatory, fine amount (from the bylaws table), usual time and place, check-in on/off, who's expected, sober monitors needed, checklist. Everything stays editable. Category owners and A/B manage types.
- **Duplicate:** opens the event form filled in, starting with the date and time; nothing saves until Save.
- Tap an event's location to open Maps.

## 10. Fines and dues (Decided Dec 4, updated Dec 7)

- Each brother's Profile shows what he owes, every fine with its reason, the 1-week appeal window, and the payment log.
- **The C runs fines start to finish:** the app drafts fines from attendance; the C checks each one against excuses, posts them, and handles appeals. Appeals: an Appeal button on each fine, open 1 week, decided by the Finance Committee.
- **Excuses (Dec 7):** an Excuse button on mandatory events, open **until the moment the event starts**. Excuses go to the C. The C decides every excuse himself, including reasons other than class or a test (this replaces the bylaws' exec vote). An approved excuse cancels the fine.
- **MyGreek: option B (Decided Dec 7).** The app shows each brother's fines and balance with a **Pay in MyGreek** link; payments happen only in MyGreek. Once a week the C or D downloads MyGreek's payments report and uploads it to the app, and balances update (paid fines drop off). Brothers see "Updated [date]" on their balance. If a fine in the app is wrong, it simply won't be there to pay in MyGreek.
- **Getting posted fines into MyGreek (Leaning):** when the C posts fines, the app makes a file of that week's fines (name, amount, reason) for MyGreek's bulk import, if MyGreek has one; otherwise they're typed into MyGreek from that list.
- **Reminders:** one reminder system for dues deadlines, fines owed, and rent and meal plan due dates for brothers in the house.
- **Flags (A, B, C, in the member list):** yellow = owes money but not in arrears; red = in arrears (any debt older than 30 days with no extension from the D). Tap the flag to see why.
- Fines go live a week after launch; attendance is tracked from day one.

## 10b. Your week (Decided Dec 4)

- **Your week** in Profile: cleanings picked, events expected at, fines due, sober monitor shifts. Home shows a small card that opens it.

## 10c. Event photos (Decided Dec 4)

- Any brother adds photos to any event; a photo count in the top corner opens them all. Any exec member can delete any photo; the uploader can delete his own.
- Blocking screenshots isn't possible in the web app (only hiding them in an App Store app). Brothers can save photos.

## 10d. Concern forms (Decided Dec 4, updated Dec 7)

- **Brotherhood concern form** and **Exec complaint form**: both go only to the **G** (whoever holds the G position), including complaints about the G himself. Old exec holders are removed at the start of spring, so it reaches the 2027 G.

## 11. Admin cleanup (Decided Dec 4)

- Admin shows which brothers have no phone registered for notifications.
- Approve new sign-ups stays on (see Rules).
- Retire the old Delta Die site (deltadie.netlify.app).
- End Rush practice mode on production.
- Retire the old calendar addresses (`dc-calendar…workers.dev`): count who's still on them, show those phones a "Move to the new app" banner for 1–2 weeks, then redirect to the main address. Accounts and history are in the shared database and aren't affected.
- **Jan 1 handoff:** reassign roles in Admin, Resources exec entries, the H's housing team, Rush roles, Delta Die commissioners, groups. Remove old exec.

## 12. Committees tied to accounts (Decided Dec 4)

- Every committee member is a real account. A and B edit every committee; each chair edits his own (search, tap to add; drag to reorder).
- One-time cleanup: match today's typed names in Resources to accounts (auto-match, then confirm by hand).
- Committees then work everywhere: event "Pick people", notification audiences, profiles, Resources.
- Later, not in this update: exec and directors notifying their own committee.

## 13. Attendance: QR check-in in the web app (Decided Dec 4, updated Dec 7)

Events move off Flare, so attendance does too. Flare keeps group chats only.

- **Works for every brother, iPhone and Android.** Brothers open the app and tap **Scan**, which opens the camera inside the app and reads the code on the runner's screen. Nothing depends on an App Store app.
- If someone scans with the phone's normal camera instead, the link opens a page that says to open the app and tap Scan (on iPhone the camera opens Safari, which has a separate login). Leaning: on Android the installed app may open the link directly.
- **Who runs check-in:** any admin (A, B, C) and the chair who made the event can run its check-in, and any of them can assign a brother as that event's **check-in runner**, who then gets the QR screen for that event (and a push saying so).
- **Location check:** a scan only counts if the phone is near the event. Default = the house, about 150 m; events elsewhere set their own spot.
- **Changing code:** the code on the runner's screen redraws every 30 seconds; the server also accepts the one before.
- No camera or no phone: the runner, the event's owner or an admin marks him present by hand.
- Check-ins after the start time are marked late (15+ min late to chapter is a half fine).
- Who checked in, who's missing and who's excused show on the event for the owner, the runner, A, B, C, D and F.
- Guardrails: a brother without location permission or setup is blocked with a clear message telling him what to do.

## 14. Who's expected + cleaning sign-ups (Decided Dec 4)

- Every mandatory event knows **who is expected**: chapter = all actives; a cleaning = the brothers signed up for that day; a committee event = that committee; picked people = those people. The event page lists them, with **you at the top**.
- After the event: expected − checked in − excused = missed. The app drafts fines at the bylaws amounts (cleaning: $10, $20, $30+ for 1st, 2nd, 3rd+) for the **C** to review and post.

**Cleaning sign-ups**
- Once a month the housing team posts that month's cleaning days (green on a month view). At the first chapter of the month everyone picks his days ("up to 2" or "up to 3").
- Each picked day goes on his calendar and that day's expected list. Picking fewer than required = fined per cleaning short; a no-show on a picked day = missed cleaning.
- **Each day has a cap; full days close.** The cap for each day and the number of days each brother must pick are **editable settings** (Decided Dec 7): the housing team, A and B set them when posting the month and can change them anytime. Start with a cap of 25 and 2 days; no numbers needed from Zack to build it.
- **Uncommit instead of swap:** dropping a day that leaves him short gets fined.
- **Rooms are assigned on the spot** by the brother leading the cleaning (replaces room-by-pledge-class posting; tell Danny, who built Housing).
- **Credit at the end:** the leader shows the QR code when the cleaning is done.
- Leaning: an "unpicked" list for the H after chapter; the leader can assign rooms in the app or out loud.

**Pledge classes tied to accounts:** one official list; every profile uses it; one-time match of today's typed values.

## 15. Availability heatmap (Decided Dec 4)

- Admin heatmap by week (darker = more brothers free), counting chapter events already on the calendar.
- **Class schedules come in by import, not in-app reading (Decided Dec 7).** Zack collects every brother's schedule screenshot and gives them to Claude in a planning chat; Claude makes one CSV. **A** uploads it in **Admin › Class schedules**: columns `name,day,start,end,class` (for example `Jake Smith,Mon,09:35,10:25,STA 2023`); names auto-match to accounts with a preview to confirm by hand (like the Dodgebeer match), and the screen lists brothers with no schedule yet. Re-uploading replaces those brothers' schedules. No Anthropic API key and no screenshot upload in the app.
- Each brother sees his own weekly grid in Profile and can fix it by hand.
- **Google or iPhone Calendar:** brothers paste their calendar's private link; only busy/free times are kept, never event names.
- **Canvas:** brothers paste their Canvas calendar feed for **exam load** by week; exam names and dates are kept (exec sees them).
- Brothers can unlink anytime.

## 16. Sober monitors (Decided Dec 4)

- The F adds sober monitors to events in Brotherhood, Social and Recruitment. Monitors see it on the event and get a reminder; exec sees who's assigned.

## 17. "Can you make it?" (Decided Dec 4)

- An optional Yes / No on an event or an Important post. Off by default, used rarely. The owner sees counts and who hasn't answered.

## 18. A's dashboard (Decided Dec 4)

- Top of Admin, A and B only. App use this week, who hasn't seen each Important post, notification read rates, fines and dues outstanding, attendance at mandatory events, budget use, brothers without notifications, open repairs and requests, brothers in arrears.

## 19. Family tree app (Decided Dec 4)

- Big/little lines drawn as family trees, built from pledge classes. **Anyone can edit (Dec 7):** his changes stay a draft until he taps **Submit**, which sends them to **A, B and C** to review inside the Family tree app (approve or deny); nothing shows until approved. Older brothers and alumni not in the app can be typed names. Icon on Home (section 3).

## 20. Games folder (Decided Dec 7)

- Home has a **Games** folder: Dodgebeer, Delta Die, Pool. (The More folder is gone for now; Housing sits on Home.)

## 21. Pool app (Decided Dec 7; details in `claude/Pool app review.md`)

- **Erik Sandler's app is the Pool app.** Keep its screens as they are. A, B, C and D can edit or delete matches. Lives in the Games folder. No pushes.
- **Hooked up Dec 7** (on `main`: `/pool`, migration `0019_pool.sql`, Games folder on Home, every brother on the ladder as himself). Launch to the chapter at the first spring chapter, with everything else.

## 22. Member status, setup and accounts (Decided Dec 4)

- **Status:** Active, Inactive, Alumni. Associate members are not in the app. Inactive and Alumni: no calendar, no notifications, not on expected lists, no fines; they can still see the member list and profiles (phones hidden). A and B set status; the May class moves to Alumni in one step.
- **Fresh setup for everyone:** every brother goes through setup again on first open (photo, pledge class from the list, phone, grad year, calendar links, notifications, location (no class schedule step; schedules come by import)), and the app stays locked until he finishes. Accounts are **kept**, so Dodgebeer, Delta Die, Resources and committee links survive. Required profile fields: phone, grad year, pledge class.
- **Linking an old account:** most brothers just log in to their existing account. A brother who made a new one gets "Link your old account": he enters the old account's password, or A, B or C approves the link (name, photo and email side by side). His history moves over and the duplicate closes.
- **Calendar:** second tab becomes **My events** (only what you're expected at, cleanings, sober shifts). A dot on a day means you're **required** there. Calendar sync both ways: chapter events out to Google/iPhone Calendar ("My events only" option, with alerts), and his busy times in for the heatmap. "Add to my calendar" on a single event.
- **Notification composer:** iPhone-style preview with a cut-off warning; Zack picks the exact send time. Read rates on the dashboard.
- **Admin People filters (A and B):** no notifications, not opened in 14 days, incomplete profile, by status, by pledge class.
- **Resources:** "Answer it" turns a search that found nothing into a new entry.
- **Repairs:** a photo on the request; when it's marked Done the reporter gets a push (with the after photo if added).

## 23. Emergency alarm (Decided Dec 7)

- **A, B and F** can press **Alarm**. Every phone gets a push right away: "Emergency. Wait for instructions." The app shows a red banner on every screen.
- Then he sends a **second message** saying what to do. Quick picks: "Leave the house now", "Go to [place]", plus anything typed. Then **All clear** ends it and removes the banner.
- Guard against an accidental press: hold to send, or a confirm step.
- Every alarm and follow-up is saved in the notification log (who, when, what).
- Works now with web push, as a normal lock-screen notification. Limit: on iPhone a web-app push can't break through silent mode, Focus or Do Not Disturb. An App Store app could use Time Sensitive (breaks through Focus); sounding through silent mode needs Apple's special "Critical Alerts" approval, which Apple rarely gives to groups like this.
- Leaning: goes to every active brother.

## 24. Launch plan

- **Timing:** the update launches on the web app at the **first spring chapter (Mon Jan 11)**, the day after the officer retreat (Sun Jan 10). **Rush must be live by the first rush night** (late January).
- **What has to be ready for Jan 11 (Leaning):** build order phases 1–6. Fines go live a week after launch anyway. Phases 7 on can follow in the first weeks of spring.
- **Testing:** Zack tests every phase himself with 2+ phones (family works) before it ships. Leaning: exec uses it at the officer retreat as a last check.
- **Load test (Decided):** Claude Code runs a script against staging that acts like 150 brothers logging in and scanning one check-in code within a minute. Known risk: the login limit is 30 per internet address every 15 minutes, and everyone at the house shares the house Wi-Fi's address. Raise or rework that limit before launch.
- **Guardrails (Decided):** anything a brother hasn't set up (setup checklist, location permission, notifications) blocks him with a clear message telling him what to do.
- **Important posts:** about 5 a week, never more than 8.
- **GitHub:** Danny (Housing) and Erik (Pool) contribute. Give each person his own GitHub account as a collaborator and require pull requests that Zack approves to change `main`.
- **Costs** (Presidential budget): Cloudflare $5/month. Apple only if the App Store step happens (another brother's account).
- **Jan 1:** Zack's reminder "Remove outgoing exec from the chapter app" is the day to assign 2027 roles (see section 11 handoff).

## 25. Ideas still not decided

- **Ferda / Star / Flail of the Week:** private nominations during the week, A screens, read at chapter. Concern: too many to screen.
- **Exec tasks:** one owner and one date per task, checked at Saturday check-ins.
- **Late plates and the weekly menu,** if the chapter switches food providers.
- **Second owner:** add Michael (B) to the Cloudflare account and GitHub so the app isn't stuck if Zack is unreachable.
- **Backup outside Cloudflare:** a weekly export to Google Drive or GitHub (nightly backups only stay in Cloudflare for 31 days).
- **Committee notifications:** exec and directors notifying their own committee (own committee only, weekly cap, A and B see the log).

Not doing: pledge tracking in the app (AMC), alumni role, date names / guest lists, officer manuals in the app, chapter meeting page, merch orders, birthdays, intramurals, "I'm safe" check-in, sign-up sheets (post a Google Sheet on the Bulletin), ride board, room picks, finals mode, games leaderboard, semester recap, "What's new" screen, quick send times, edit history filters, Share button on events. Later: elections; PNM referrals.

## Build order (Decided Dec 7: web first, Rush moved up)

Everything ships as one planned update, run by Claude Code in phases. **Claude Code runs straight through the phases on staging without stopping (Decided Dec 7).** Production deploys happen only when Zack says, after he tests staging on his phone, in batches (phases 1–6 before Jan 11; Rush before the first rush night).

1. **Done Dec 7** (no code changes; practice ended on production with Rush hidden, spring school days entered on staging and production). Step 0 (docs into repo, machine setup, commit the updated handbook and CLAUDE.md) + quick fixes: end Rush practice, spring school days, zoom fix (already in `main` via the Pool commit; just deploy)
2. **On staging Dec 7** (2a: member status, fresh setup, sign-up approval sets status, pledge classes, linking an old account; 2b: committees tied to accounts with chairs editing members, committee audience, F edits any event, admin People filters, the old address banner, count and redirect; C and D rights come with phases 8 and 9). Foundations: member status, fresh setup flow, sign-up approval sets status, committees and pledge classes tied to accounts, new F, C and D rights, admin cleanup, retire the old calendar address
3. **On staging Dec 7** (3a: Announcements with Important + Bulletin, polls on posts, Got it and seen counts, pins, who can post, Monday newsletter flag, Bulletin reminder; 3b: new Home per the mockup, Home search, Your week, Emergency alarm, offline Home). Home redesign + Announcements (Important + Bulletin, polls) + Home search + Monday newsletter + Your week + Emergency alarm
4. **On staging Dec 7** (busy-time import moved to phase 6 with the heatmap). Events: event types, duplicate, Maps link, reminders, in-app banners, checklists, sober monitors, Can you make it, photos, Calendar search, My events tab, two-way calendar sync
5. **On staging Dec 7**. Attendance (in-app Scan + location + check-in runners) + who's expected + cleaning sign-ups
6. **On staging Dec 7**. Availability heatmap (class schedule import in Admin, linked calendars, Canvas exams)
7. **On staging Dec 7** (7a: rush night server; 7b: the dark screens per the approved designs). Rush (pre-rush mode + rush night, per the Rush notes and approved screens); live by the first rush night
8. **On staging Dec 8**. Fines and dues (C runs fines, excuses, appeals, MyGreek report upload, reminders, flags)
9. **On staging Dec 8**. Requests: receipts and reimbursements; concern and complaint forms to the G
10. **On staging Dec 8**. Family tree (Games folder and Pool are already done)
11. **On staging Dec 8** (with the notification preview and Resources Answer it). A's dashboard
12. **On staging Dec 8** (first version built without the rules talk; see TESTING.md phase 12). Rush in-app outreach (summer 2027)
13. **Written up Dec 8** (steps in `docs/update/app-store.md`; needs a Mac with Xcode and the developer account, so nothing built). Later, optional: App Store app (section 6)

## Change log (history only; the sections above are current)

| Date | Change |
| --- | --- |
| Dec 7 (5:20 PM) | Class schedules: Zack collects screenshots, Claude makes a CSV, A imports it in Admin (no API key, no in-app reading). Budget allocations editable in the app. Claude Code runs straight through on staging; production in batches after Zack tests. |
| Dec 7 (5:15 PM) | Cleaning caps and required days are editable settings, not fixed numbers. |
| Dec 7 (5:10 PM) | Every Leaning item approved. Bulletin posts never expire (last 14 days load, then Load more). Family tree icon on Home (no More folder; icons in rows of 4); anyone edits the family tree and submits changes to A, B and C for review in the app. |
| Dec 7 (evening) | MyGreek option B (app shows fines with Pay in MyGreek; weekly report upload updates balances); excuses open until the event starts, the C decides all of them; the event's chair can run check-in and assign a runner; A, B and F can press the Emergency alarm; Rush night screens approved. |
| Dec 7 | Doc cleaned so only current decisions remain. Decisions: web app first, App Store app later and optional (another brother's Apple account; name "Delta App" without branding if needed); check-in through an in-app Scan button for iPhone and Android; any admin runs check-in and can assign a check-in runner; the C runs fines and reviews excuses; both concern forms go to the G, including complaints about the G; Edit history stays as is; every sign-up needs approval; Emergency alarm added. Merged in from the Rush notes and Pool review: Rush (two modes, waiting room, bid room, Accepted/Holding only), Home icons with a Games folder and no More folder, per-app designs, Erik's Pool app. Rush moved up the build order. |
| Dec 4 | Member status (Active, Inactive, Alumni); fresh setup for everyone with accounts kept; Polls into Announcements, Calendar gets My events; two-way calendar sync; notification preview; dashboard and filters for A and B; Answer it; repair photos; dues flags. |
| Dec 4 | Notification rules; Exec complaint form; Round 4 ideas. |
| Dec 4 | Changing QR code kept; payments through MyGreek; event types, duplicate and Maps; photos; concern forms; push rules. Sign-up approval on; zoom fix in code. |
| Dec 4 | QR attendance in the app; cleanings by sign-up with caps; exam names in the heatmap; C runs fines with appeals; Your week; audit of the app. |
| Dec 4 | Expected attendees; heatmap; sober monitors; Can you make it; A's dashboard; family tree. |
| Dec 4 | Mockup look; bulletin reminder timer; Monday newsletter; event checklists and F edit rights; fines on Profile. |
| Dec 4 | Settable bell timer; one Announcements app with two tabs; bulletin posters; receipts in the app; committees tied to accounts. |
| Dec 4 | Plan started. |
