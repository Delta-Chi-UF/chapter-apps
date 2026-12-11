# Spring 2027 update — phone checks

One section per phase. Test at the staging address unless a step says otherwise:
https://deltachi-staging.delta-chi-calendar.workers.dev

**Released to production on Dec 8** (phases 1–12). The same checks now work at the main address too: https://deltachi.delta-chi-calendar.workers.dev. Try risky ones (alarm, pushes to everyone) on staging only.

Use 2+ phones (one iPhone, one Android if you can). Each section ends with the choices Claude made on its own, so you can veto any of them.

## Phase 1 — Step 0 and quick fixes

Nothing new to test on staging: phase 1 changed no app code. Production already runs the latest code (Pool, Games folder, iPhone zoom fix), so these are checks on **production**:

1. Open the main app on your iPhone. Home shows a **Games** folder; open it and tap **Pool**. The ladder opens; the back button returns to Home.
2. Open **Resources**, tap any entry, tap **Edit**, and tap the **label** field of a link or person. The page must **not** zoom in.
3. Rush practice is over (done Dec 7, you chose to keep Rush hidden): a brother's phone shows **no Rush tile** on Home. On your phone (A), Rush › Board has no yellow practice bar and no pretend PNMs.
4. Spring school days are in (done Dec 7, checked against UF's Dates and Deadlines page): open **Calendar**, go to Mon Jan 18, 2027; it's marked No class. Spring break (Mar 13–20), reading days (Apr 22–23) and finals (Apr 24–30) are marked too.

**Choices Claude made on its own**
- The handbook and CLAUDE.md showed no real changes on this computer (the 560-line diff was only line endings), so there was nothing to commit for them beyond small Dec 7 refreshes (status numbers, the push-secret note that was out of date, this computer's folder and Node).
- Committed the whole `docs/update/` folder, including the 2.5 MB Rush screens PDF, so every Claude session has the approved screens.
- Spring break is marked Sat Mar 13 – Sat Mar 20, exactly as UF lists it. Classes start Jan 11 (no mark needed). These marks were added by Claude straight into the database with Edit history rows, so they can be undone from Admin › History like any change.
- Ending practice deleted only the pretend PNMs (by their `practice:` tag), not "everything since practice started", so a real sign-up could never have been caught.

## Phase 2a — Member status, fresh setup, pledge classes, linking an old account (staging, Dec 7)

Phase 2 was split in two because it got big. Both halves are on staging.

**Fresh setup (any phone)**
1. Open the staging app and log in. You land on **Welcome back** (everyone redoes setup once). Tap **Start**.
2. Phone, grad year and pledge class are required; the pledge class is a list. Try **Continue** with one empty: it refuses. Fill all, Continue: you reach Home (or the notifications screen first on a phone that hasn't allowed them).
3. Close and reopen the app: no setup again.

**Linking an old account (2 accounts)**
4. On phone 2, create a new account at the staging address (it waits for approval: approve it on phone 1 in Admin › People, picking **Approve as Active**). Log in on phone 2: setup shows **Already had an account? Link it**.
5. Tap it › **I don't. Ask A, B or C** › search your test brother's name › tap him. Phone 1 gets a push; Admin › People shows both accounts side by side. **Approve**: phone 2 is now that old account (same history), and logs in with the new email from now on.
6. Profile › Account › **Link an old account** does the same from inside the app; **I know my old password** links instantly.

**Member status (A or B)**
7. Admin › People › tap a brother › **Member status**: set **Inactive**. On his phone: no Calendar tile, no Up next, no notifications screen, Profile shows Inactive and hides the notification and calendar rows. Set him back to **Active**.
8. Admin › People › **Graduating class**: type a grad year that only test accounts have, tap **Move this class to Alumni**, confirm. Undo it from Admin › Edit history.
9. Log in as a C (not A or B): member status shows but can't be changed.

**Pledge classes (A, B or C)**
10. Admin › **Pledge classes**: the list (Alpha Zeta → Alpha Nu, newest first). Add one (e.g. "Alpha Xi"); remove it again.
11. **Typed before the list** shows what brothers typed by hand (on production: "Nu", "AI", "Big mu" and so on) with a guess. Pick the right class and tap **Match**.

**Choices Claude made on its own**
- Member status is a new field next to the account switch: Deactivate still means "can't log in"; Inactive/Alumni can log in but get no calendar (no Calendar tile, events, polls, availability or calendar sync link) and no notifications (nothing is sent to them, bell included), and see the member list without phone numbers.
- Inactive and Alumni skip the notifications screen, since they get none.
- New position rights (A and B set member status; later F, C, D rights) follow the **position itself**, not its Admin › Roles switch, like Pool moderators. D's and F's switches are off in production, which would otherwise block them.
- Fresh setup asks for name, photo (optional), phone, grad year and pledge class. Calendar links and location get added to setup in phases 4–6, when those features exist. Everyone (148 brothers) will redo setup the first time they open the app after the production release; a new round can be forced later by raising the `setup_round` setting.
- The official pledge class list starts with Alpha Zeta through Alpha Nu (newest), since every typed value on production is one of those or a shorthand for one. Add older classes for alumni in Admin › Pledge classes. Exact matches were linked by the migration; "AI", "AL", "ΑΗ", "AΘ" and "Alpha theta" are suggested as sure matches; bare "Nu", "Mu", "Lambda", "Iota", "Theta" are suggested as Alpha ___ but flagged "check this guess"; "Big mu" has no guess.
- Linking keeps the **old** account (it has the history) and gives it the **new** account's email and password; the new account closes. Profile details he just entered win over old ones.
- Approving a sign-up asks for the member status right in the approve menu (Approve as Active / Inactive / Alumni).
- The setup screen isn't the final look yet: shared screens get the Home mockup look in phase 3.

## Phase 2b — Committees tied to accounts, F rights, admin filters, the old address (staging, Dec 7)

**Committees (2 phones: a chair and another brother)**
1. On phone 1 (A/B/C), Resources › Committees › open a committee, Edit: **Add a name (no account)** is gone for committees. Make the brother on phone 2 a member with the label **Chair**, Save.
2. On phone 2, open that committee: **Edit members** shows. Add a brother, drag one by the handle to reorder, Save. Try removing himself: it refuses.
3. A brother on the committee without the Chair label sees no Edit members.
4. Admin › Send notification › Audience: pick the committee (under **A committee**). Only its members get it.
5. Admin › **Committee cleanup**: on staging and production it says every member is linked (production had no typed names left). Nothing to do unless one shows up.

**F rights**
6. Give a test account the F position in Admin › People (the F switch in Admin › Roles can stay off). On his phone he can add and edit events in every category.

**People filters (A or B)**
7. Admin › People & invites: the chips under the search box (No notifications, Not opened in 14 days, Incomplete profile, Active, Inactive, Alumni) and the pledge class list each narrow the list, with counts. A C doesn't see them.

**The old address**
8. Open https://dc-calendar-staging.delta-chi-calendar.workers.dev in Safari, log in: a red bar above the tab bar says **This app moved**. Tap it: steps and **Open the new app**.
9. Admin › **Old calendar address** (on the main staging address) lists you as seen there. Turn on **Send everyone to the new app**, confirm, reload the old address: it opens the main staging app. Turn it off again.

**Choices Claude made on its own**
- A committee's **chair** is a member whose label says Chair, President or Lead (or the position key he holds, like "H" on the house committee). He and A/B/C edit its members; only A/B/C rename or delete the committee. A chair can't take himself off.
- Committee members must be accounts now. On production every committee was already linked, so Committee cleanup is there only in case a typed name comes back (e.g. from an undo).
- **F** gets every calendar category from his position, whatever his Admin › Roles switch says (the switch stays off in production, so D and F stay view-only elsewhere). **C** (fines) and **D** (budgets) rights come with phases 8 and 9, when fines and budgets exist.
- People filters count only accounts that can log in. "No notifications" counts only active members (inactive and alumni get none on purpose); "Not opened in 14 days" uses the last time any of his phones opened the app.
- The old address shows a red bar on every screen instead of blocking the app, so nobody is stuck. Turn on the redirect after a week or two, once Admin › Old calendar address is nearly empty. The redirect only moves page loads; once on, brothers still there log in again at the main address (Safari and the Home Screen app keep separate logins).

**Zack's own to-dos from phase 2**
- Retire deltadie.netlify.app whenever you're ready (Netlify dashboard; nothing in this app depends on it).
- Jan 1 handoff: in Admin › People, move each position to the new holder (A, B, C, D, F, H and the chairs). Housing follows the H automatically; committee chairs follow the Chair label in Resources.

## Phase 3a — Announcements: Important + Bulletin (staging, Dec 7)

Phase 3 is split in two: 3a is the Announcements app; 3b (new Home, Home search, Your week, Emergency alarm) comes next.

**Important (A or B, plus a second phone)**
1. Home › **Announcements** (new tile). Tabs: **Important** and **Bulletin**.
2. On phone 1 (A or B), Important › **+**: write a headline and message, turn on **Got it button**, add a poll with two options, **Post**. Phone 2 gets a push within a few seconds; tapping it opens the post, highlighted.
3. On phone 2: the Important tab had a red dot until opened. Vote on the poll (bars show), tap **Got it**.
4. On phone 1 the post shows "Seen by N of M · 1 got it". Brothers don't see that line.
5. ••• on a post: Edit, Pin to the top, Delete. Delete, then bring it back from Admin › Edit history.
6. Turn on **Monday newsletter** on a post: it shows on top of Important (labelled) for the rest of that day.
7. A brother with no position: no **+** on Important or the Bulletin.

**Bulletin**
8. Any position holder (exec, chairs, directors, Social Editor) posts with **+**: no push goes out. Other phones show a red dot on Bulletin and "New" on that card until they open it.
9. A or B: **Who can post** › Add brothers: that brother now sees **+** on the Bulletin. Remove him again.
10. Only A and B pin (max 3 per board). Posters edit and delete their own posts.
11. Posts older than 14 days drop off unless pinned; **Load more** brings them back.
12. Photos: add one to a post (it shrinks on the phone before uploading).

**Choices Claude made on its own**
- **Look:** Announcements is a chapter newspaper: the phone's own serif for headlines (New York on iPhone), ink on newsprint, ΔΧ red rules. The newest Important post is the lead story with a drop cap; the Bulletin is cards pinned to a dotted board. Follows dark mode.
- **Who posts on the Bulletin:** anyone holding any position (exec, chairs, directors, Social Editor), whatever its Admin › Roles switch, plus brothers A or B add.
- **Inactive and alumni** don't get Announcements, like the calendar.
- **Polls:** a post can carry one poll (made with the post, not changed after). Calendar's Polls tab stays for now with availability and its older polls; polls made in Announcements don't show there. Phase 4 reworks the Calendar tabs (My events).
- **Seen:** opening Important marks its last 14 days of posts as seen (that's the "Seen by" count); opening the Bulletin clears its red dot and the reminder timer.
- **Bulletin reminder:** checked every 15 minutes. Once a brother has 3 unseen posts, a 48-hour timer starts at the third one; if he still hasn't opened the Bulletin, one push ("4 new on the bulletin"). A push restarts the timer. Change the hours with the `bulletin_nudge_hours` setting.
- Important posts push everyone except the poster. Edits don't push again.
- Links can be web links or app links (starting with /). Photos are shrunk to 1200 px.

## Phase 3b — New Home, Home search, Your week, Emergency alarm (staging, Dec 7)

**Home (any phone)**
1. Home matches the mockup: search bar, app icons in rows of 4 (Calendar, Announce, Resources, Rush, Housing, then the **Games** folder; the More folder is gone), Important, Bulletin, **Your week**, then **This week** with ‹ ›.
2. ‹ › move a week at a time (Last week, Next week, In 2 weeks…); tap the label to jump back to this week. Tap an event: it opens in Calendar.
3. Important on Home: the newest post in full (red border while unseen) with **Got it** and **Open**, plus any others you haven't seen. Bulletin: pinned posts and the newest one, with "N new".
4. Turn on Airplane mode and reopen the app: Home still shows the last loaded week and announcements.
5. An inactive or alumni test account: Home shows only the icons and search (Resources only).

**Search**
6. Type "formal" (or any event name or place): **Events** (upcoming first, then past, marked Past) and **Resources** (best match with **Open form** for forms). Exec-only events don't show for brothers.

**Your week**
7. Home › **Your week** (also Profile › Your week): mandatory events and events picked for you this week, your pledge class's cleaning rooms when a cleaning is posted, polls waiting on you, repairs assigned to you.

**Emergency alarm (A, B or F; try it late at night on staging only)**
8. Profile › **Emergency alarm** › hold the red button 2 seconds. Every phone gets "Emergency. Wait for instructions." A red bar sits above the tab bar on every screen; Home shows a red card.
9. Tap the bar: **Leave the house now** or **Go to [place]** (finish the place), or type, then **Send to everyone**. Phones get the instruction; the bar updates within 15 seconds on open phones.
10. **Hold for All clear**: everyone gets "All clear" and the bar goes away. Admin › Notification log lists each one.
11. A brother without A, B or F: no Emergency alarm row in Profile; the bar has no controls.

**Choices Claude made on its own**
- **Family tree** isn't built yet (phase 10), so its icon isn't on Home yet. Housing moved out of the More folder, which is gone.
- The alarm button lives in **Profile** (A, B and F all have Profile; F has no Admin tab). Hold 2 seconds to send; the follow-up and All clear use the same red bar's sheet.
- The alarm reaches every **active** brother; the red bar shows for anyone logged in. It also shows over the old-address bar.
- On iPhone a web-app push can't ring through silent mode or Focus (that needs the App Store app, plan section 6).
- **Your week** has what exists today. Fines, cleaning sign-ups, expected events and sober monitor shifts join it in their phases. "Events you need to be at" = mandatory events plus events made for you, from now to Sunday.
- **Event-day banners** come in phase 4 with event reminders; the spot is under the app icons, after the alarm.
- Home search reuses the Resources search engine; events use a small server search (title or place, every word must match).
- Home keeps the last 6 weeks it loaded and the last announcements on the phone for offline use.

## Phase 4 — Events (staging, Dec 7)

**Event form (A, B, C, F or a category owner)**
1. Calendar › **+**: after the category, **Event type** shows Custom plus that category's saved types. Fill in a form, tap **Save as an event type** at the bottom, give it a name. Start a new event, pick the type: title, time and length, place, mandatory and fine, reminder, banner, Can you make it, sober monitors and checklist fill in. Everything stays editable.
2. Same sheet: tap a type name and **Update** to replace it, or the trash icon to delete it.
3. **Reminder** (e.g. 1 hour before): at that time everyone the event is for gets a push (not those who said No).
4. **Banner on the day** from e.g. 12:00: from noon Home shows a red card and every other screen a red bar above the tab bar until the event starts; ✕ hides it on that phone. A push goes out at noon too.
5. **Ask "Can you make it?"**: brothers see Yes / No on the event; you see "N yes · N no" and tap it for who hasn't answered.
6. Brotherhood, Social or Recruitment event: **Sober monitors needed**.
7. New event: **Start from the master checklist** adds GatorConnect permit (21 business days before), risk plan to SFL (7 days), sober monitors picked (3 days).

**Event page**
8. The camera count in the top corner and the **Photos** row: add photos (several at once), tap one to see it full size and press and hold to save. The uploader and exec see **Delete photo**.
9. Tap the place: Maps opens (Apple Maps on iPhone, Google Maps on Android).
10. **Add to my calendar**: iPhone Calendar (opens the event to add) or Google Calendar.
11. **Duplicate** (editors): the form opens filled in on the date; nothing saves until Add.
12. As A, B or F on a Brotherhood/Social/Recruitment event: **Pick sober monitors**. The monitor gets a push now and 2 hours before; he sees "You're a sober monitor" on the event; a regular brother sees nothing about monitors.
13. **Checklist & notes** (exec only): check items off, add one with a due date, **Add the master checklist**, write notes (they save when you leave the box). A, B and F can edit **Master checklist**. The event's creator gets a push around 9 AM the day an item is due.

**Calendar**
14. The magnifying glass searches events (title or place, upcoming and past).
15. A red underline under a day number = you're required there (a mandatory event meant for you or your sober shift).
16. Second tab is now **My events**: your mandatory events, events you were picked for, sober shifts and Yes answers for 4 weeks (Show more), your cleaning, and **Polls** (with the waiting count). A poll notification opens Polls there.
17. Profile › Your calendar: **My events only** and **Alert** (iPhone shows alerts only if Remove Alerts is off for the calendar).

**Important posts**
18. A or B: new Important post with **Can you make it?** on. Brothers answer Yes/No under the post; A and B tap "N yes · N no" for who hasn't answered.

**Choices Claude made on its own**
- **Polls moved inside My events** (a row at the top) instead of getting their own tab, since an app can only have 2 tabs. New polls can still be made there; polls on Announcements posts stay in their posts.
- **Two-way sync, the "in" half** (busy times from Google/iPhone/Canvas) is part of the availability heatmap, so it comes in phase 6. Phase 4 did the "out" half: My events only, alerts, and Add to my calendar for one event.
- **Fine amount** in types uses the event's existing fine field. Check-in and "who's expected" come with attendance in phase 5 and will be added to types then.
- **Who owns an event** for the checklist = the brother who made it plus anyone who edits its category (A, B, C and F edit all). Exec see the checklist; brothers don't.
- **Sober monitors** can be picked by the F, and also A and B. They apply to categories named Brotherhood, Social and Recruitment.
- **Reminders and banners** go to everyone the event is for (picked people, exec for exec-only events, otherwise every active member), minus anyone who answered No. A push is never sent more than 10 minutes late (if staging was asleep, it skips). Moving an event sends them again at the new time.
- Business days for the master checklist skip weekends only, not holidays.
- **Photos**: JPEG only (phones convert), up to 300 per event, 60 per brother an hour. Anyone can save them (blocking screenshots isn't possible in a web app).
- **Nightly backup** now reads tables in pages and splits photo tables into parts, so a large photo table can't break the backup.

## Phase 5 — Attendance, who's expected, cleaning sign-ups (staging, Dec 7)

**First, once: save the house's location** (A or B, standing at the house)
1. Make any event with **Check-in** on (Calendar › + › Check-in). Open it › **Run check-in** › **Location check** › **Save where I am standing as the house**. Allow Location when asked. Until this is done, check-in skips the location check.

**Check-in (any event with Check-in on)**
2. Event form: new **Check-in** switch (event types remember it too).
3. On the event, a **Check-in** section: before it opens (1 hour before the start) it says when it opens; then a red **Check in** button; afterwards "You're checked in" (orange if late, with the minutes) or "You didn't check in".
4. **Run check-in** (the event's creator, its runners, A, B, C): a big QR code and 4 digits that change every 30 seconds with a countdown bar, the screen stays on, and the list underneath updates every 5 seconds: **Not in** / **Here**. Tap a brother to **Mark here**, **Mark late** or **Take away check-in**. **Mark someone here by hand** adds anyone.
5. Second phone, brother account: Home › the **scan button** (top right, next to the bell). The camera opens (allow it the first time); point it at the runner's QR code and it checks you in. Typing the 4 digits works too. Try it on an iPhone **and** an Android phone. You can also tap **Check in** on the event.
6. Check in after the start: it says "Checked in, N min late" and the runner's list shows Late.
7. Turn Location off for the app and try again: it explains how to turn it on (iPhone: Settings › Privacy & Security › Location Services › Safari Websites › While Using the App). Walk ~200 m away: "Your phone says you're about … away".
8. Scan the QR code with the phone's normal **Camera app**: the page says to open the app and tap the scan button (the camera app can't check you in).
9. **Check-in runners** row (creator, A, B, C): pick brothers; each gets a push "You're running check-in". A runner sees the event under "You're running check-in" when he taps the scan button.
10. **Location check** row on Run check-in: **Where I am standing (this event only)** for events away from the house; **The house** to switch back.
11. **Who's expected** row: brothers see the list (you first). The creator, runners, A, B, C, D and F see "N of M checked in" and who's missing; after the event ends, missing brothers show as Missed.

**Cleaning sign-ups (Housing › Cleaning)**
12. As H, Internal H, External H, A or B: **Post cleaning days** › pick the month, tap the days, cap (25), days each (2), start and end time › **Post**. Everyone gets a push the first time a month is posted. Each day appears on the calendar as a mandatory **House cleaning** event with check-in on.
13. Brother: **Pick** a day (green with a check); after picking the month's number, the other Pick buttons turn off. **Drop** frees the spot. A full day shows **Full**.
14. Tap a day: who's signed up. Housing team: change the cap, pick a **Leader** from the brothers signed up (he gets a push and can run that day's check-in), or **Hold to cancel this day** (signed-up brothers get a push).
15. **Haven't picked enough** (housing team): brothers short of the month's number.
16. Cleaning check-in: only the brothers signed up are expected, it's never "late", and the code still works up to 1 hour after the cleaning ends.
17. My events and Your week show the cleanings you picked.

**Choices Claude made on its own**
- **QR scanning:** the phone's own QR reader where the browser has one (Android Chrome), otherwise the `jsqr` library (Zack OK'd installing it), which is downloaded only when the camera opens. The QR code itself is drawn by a small QR maker written into the app (`web/src/qr.js`); jsQR reads every code it makes.
- **The 4 digits alone are enough:** typed digits find the open event they belong to, so brothers don't pick the event first.
- **Location:** within 150 m of the house (setting `checkin_radius`) or of the spot a runner set for that event; the phone's accuracy counts up to 75 m in his favor. Location is read only at the moment he checks in.
- **Late** = any check-in after the start time (minutes recorded for fines in phase 8). Cleanings are never late.
- **Who's expected:** a mandatory event's audience (picked people, exec for exec-only events, else all active members); optional events expect no one (check-in still records who came); a cleaning day expects its sign-ups.
- **Who sees attendance:** everyone sees the expected list; statuses go to the creator, runners, A, B, C, D and F (each brother sees his own).
- **Cleaning sign-ups** live in Housing above the pledge-class room posting, which stays as it was (now titled "Room assignments"). The leader is picked from the brothers signed up that day.
- **Login limits raised for launch night:** failed logins per IP 30 → 100 every 15 minutes (only failures count, so 150 brothers on the house Wi-Fi can log in), sign-ups and join links 10 → 40 per IP per hour. Per-email limits are unchanged.

## Phase 6 — Availability heatmap: class schedules, linked calendars, Canvas exams (staging, Dec 7)

**Your schedule (any brother)**
1. Profile › **Schedule and linked calendars**: **Add a class** (tap the days, start, end, class name). Tap a class to remove it.
2. **Link Google Calendar**: follow the steps on the sheet (the "Secret address in iCal format" from calendar.google.com on a computer), paste, **Link**. It shows "N busy times". Tap it to unlink.
3. **Link iPhone Calendar**: Calendar app › Calendars › ⓘ › Public Calendar › Share Link › Copy, paste, **Link**.
4. **Link Canvas (exams)**: Canvas › Calendar › Calendar Feed, copy, paste. It shows "N exams found", and your exams list appears below.
5. A wrong link (e.g. a normal website) gets a plain message and isn't saved.

**Fresh setup**
6. After the profile step there's an optional **Link your calendars** step (Skip for now works). To see it on staging, raise the `setup_round` setting or use a new account.

**Admin › Class schedules (A imports; A, B, C see the list)**
7. Tap **Paste CSV text** (or **Upload a CSV file**) with lines like `Jake Smith,MWF,9:35,10:25,STA 2023`. The preview matches each name to an account; pick by hand where it says Skip, then **Import**. Lines it couldn't read are listed with the reason.
8. **No schedule yet** lists active brothers with neither a schedule nor a linked calendar.

**Admin › Availability heatmap**
9. One week (‹ › to move), 8 AM to midnight in half hours. Each square = how many brothers are free (greener = more). Squares with a red outline have a mandatory event, gray outline another event. Crossed-out day = no-class day.
10. Tap a square: **Free** and **Busy** names (busy says Class, His calendar or Chapter event, never what his event was).
11. **Exam load**: exams per week for 8 weeks (tap a bar to jump there) and the list of this week's exams with names.

**Choices Claude made on its own**
- **Who sees the heatmap:** A, B and C in Admin (the server also allows the rest of exec, for later). Brothers count as **free when the app knows nothing about them**; the top line says how many have a schedule or calendar.
- **Mandatory events** count as busy for everyone they're for; other events are only outlined.
- **Classes repeat every week** and are skipped on the school calendar's no-class, reading and finals days. There are no semester start/end dates, so **A should re-import schedules each semester** (re-importing replaces those brothers' classes).
- **CSV times:** "2:00" with no AM/PM means 2 PM (1:00–6:59 are read as afternoon); "9:35" stays morning. Days: Mon, Monday, MWF, TR, Tue/Thu, etc.
- **Name matching:** exact name, then first + last name, then last name + first initial, then a unique first name. A name that fits two accounts is never matched automatically.
- **Import is A only** (as the plan says); everyone else in Admin sees the list.
- **Linked calendars:** only Google, iCloud, Outlook and Canvas links are accepted; up to 3 calendars plus 1 Canvas each. Each is re-read about every 12 hours (4 a minute from the main app's cron), 120 days ahead. Event names are never stored, all-day events and events marked "free" don't count as busy, and the link is never shown again (not even to him).
- **iPhone calendars** only offer a Public Calendar link (Apple has no private one), so the sheet warns not to share it anywhere else.
- **Canvas exams** = titles with exam, midterm, final or test (not quizzes, and not "review" or "practice"). Exec sees exam names and who has them.
- **Setup:** calendar linking was added to fresh setup as an optional step. Location wasn't added to setup; the phone asks the first time he checks in.


## Phase 7 — Rush night: dark screens, scheduled start, bells, bid and waiting rooms, undo (staging, Dec 7)

Easiest way to try every screen alone: make yourself a top admin (Board › Setup › Roles), then Setup › **Start practice**. The yellow bar switches you between roles; nothing is sent to anyone.

**Brothers (the PNMs tab)**
1. Dark screen with the night and "next bell in" at the top. Before the first night it says Pre-rush and brothers can't rate yet ("Rating opens when rush starts").
2. Tap a PNM: big photo (tap it for full screen), your stars, your note (only you and admins see it), his contact if one is set.
3. ··· › **Where they landed**: Accepted, Holding and Walked out lists.

**Top admin board (the Board tab)**
4. **Start rush** (on the board): type your own app password, see the setup check (rooms, interviewers, runners, bid giver, walk-out committee), pick the date and time, **Schedule**. A countdown shows on the board with Change time, Cancel and Start now. Top admins get a push 30 minutes before; rush starts by itself at that time.
5. **Bell strip**: −5 / +5 minutes, ··· for Pause, Set the next bell, Ring now. At zero it rings by itself (a chime on the board) and everyone in the waiting room becomes Accepted.
6. **Send a PNM to a room:** on a computer, drag his card onto a room tile (or onto a room on House map). On a phone, tap him and use the **Send him** room buttons. Both need rush to be on.
7. Room tiles show who's in each room with a timer; a room turns red when an interview runs past the time in Rules. Tap a tile for its queue.
8. **Action needed**: decisions after interviews (Bid / Interview / Floor), chapter decisions, interview and walk-out suggestions, bids not in the bid room after a few minutes. If two top admins tap at once, the second gets "already decided by …".
9. **Activity & undo**: every change tonight, with Undo. Undoing a bid that already pushed someone sends them "Never mind".
10. In a profile: **Star him**, **Pre-rush view** (pre-rush ratings), **Contact** (a brother who'll meet him), Looks (admins).
11. **Recap** after the night: sign-ins, new PNMs, interviews, bids, accepted, holding, walked out.

**Jobs (act as each in practice)**
12. **Runner**: "Bring him in" card with the next PNM, **He's in the room** (starts the interview clock) and **Can't find him · skip**; "In the room now" with a timer.
13. **Interviewer**: green Start, full-screen red DONE, then stars (the tiebreak lead gets Bid / Walk out / Chapter decision).
14. **Bid runner** (runner of "Bid and waiting rooms"): who earned a bid, **He's in the bid room**, and the waiting room count.
15. **Bid giver**: who's in the bid room with a timer, **Accepted** (to the waiting room until the bell) or **Holding** (has the bid, deciding by Saturday), who's next, **Undo last**.
16. **Walk-out committee**: a "Walk out now" panel on the PNMs tab with averages; they can flag a walk-out.

**Choices Claude made on its own**
- **Notes stay private** (only the brother who wrote it and admins see them), not "visible to brothers" as one screen showed. Say if you want them shared.
- **Pre-rush** = before the first night. Admins can rate then (kept apart as pre-rush ratings); brothers rate from night 1.
- **The Start rush password is your own app password** (8 tries an hour; good for 15 minutes).
- **The bell rings by itself at zero**, and the first bell is "Minutes between bells" after rush starts (Rules, 20 by default).
- **Accepted vs Holding:** Accepted waits in the waiting room until the bell, then becomes Accepted for everyone. Holding has until Saturday of that week.
- **Undo** puts the PNM back where he was; it doesn't put back a queue spot that was skipped or removed.
- **Fonts:** the design's two fonts (Big Shoulders Display, Barlow Semi Condensed; free OFL fonts from the @fontsource npm packages, Zack OK'd Dec 7) are served by the app itself, Latin letters only, 8 files, about 157 KB; a phone downloads a file only when a rush screen uses it.

## Phase 8 — Fines and dues: drafts, excuses, appeals, MyGreek, reminders, flags (staging, Dec 8)

Fines are only drafted for events on or after **Jan 18, 2027** (Manage › More › Fines start). To try it now, the C or D sets that date to today, then makes a mandatory event with check-in and a fine amount that ends at least 3 hours ago (or taps Review › Draft now after it ends).

**Every brother (Profile › Fines and dues, also from Your week)**
1. Big "$ owed" card, your MyGreek balance and the date of the last report, and **Pay in MyGreek** (opens app.mygreek.us).
2. Your fines with their status. **Appeal** shows for a week after a fine is posted; write why, Send. The Finance Committee decides and you get a push.
3. Coming due (spring dues Mar 3 and Apr 21; rent reminders only if you're marked as living in the house), your excuses, payments from MyGreek.
4. On a mandatory event (or a cleaning you signed up for) before it starts: **Can't make it? Send an excuse**: Class / Test or quiz / Other, a note, an optional photo of proof. Change it or **Take back** while it's waiting. After the C decides you get a push, and an approved excuse shows "Excused" in check-in.

**The C (Manage fines › Review)**
5. Excuses waiting: See proof, **Approve** (cancels the fine for that event), **Deny** with a note.
6. Drafted fines by event (a push "Fines to review" comes 3 hours after each event ends). Uncheck any you don't want; ones with an excuse waiting start unchecked. Tap one to change the amount or reason, or remove it. **Post N fines · $X** pushes each brother.
7. **Add a fine** by hand (goes to drafts) and **Draft now**.

**MyGreek (Manage fines › MyGreek; C and D)**
8. **Open in MyGreek** rows go straight to MyGreek's Balances, Charges and Payments pages.
9. Tap a posting: **Charge in MyGreek** lists who owes what, one group per amount, with **Copy these names** and the charge name to use (like "12/7 Fine"). In MyGreek: Charges › Create Charge (that name, that amount), then Charge Members and pick them.
10. **Upload MyGreek report**: in MyGreek, Balances › Member Charges › Export (best), or Member Balances or Payments › Export. Upload the CSV, check the columns (guessed for you), the report date, and each brother's match, then **Import**. Failed payments are left out. Importing the same file twice changes nothing.

**Appeals (Finance Committee: the Resources committee with "Finance" in its name; the C if there is none)**
11. Manage fines › Appeals: tap one, **Keep / Lower / Remove**, a note. You can't decide your own.

**Owed and flags (A, B, C, D)**
12. Owed: everyone with unpaid fines or a MyGreek balance, red first. Tap a brother: why he's flagged, **Mark paid** (C or D) or **Remove fine** (C), **Give an extension** (D: red turns yellow until that day), **Look him up in MyGreek**.
13. Admin › People shows a red or yellow dot next to flagged brothers; his page lists the reasons.
14. More: due date reminders (C or D add, change, remove), **Who lives in the house** (A, B, D or the H), extensions, settings.

**Choices Claude made on its own**
- **Who does what:** the C posts fines and decides excuses (cleanings too); the D uploads reports, marks payments and gives extensions (the C can upload and mark paid too); A and B see everything but only read; appeals go to the Finance Committee.
- **What gets fined:** only mandatory events with check-in and a fine amount, and cleanings. Missing = the event's fine; cleanings $10, $20, $30 by the semester count; 15+ minutes late = half the fine (rounded up). Not signing up for enough cleanings in a month is fined after the month ends.
- **Chapter:** an event whose type or title says "chapter": the first unexcused absence and the first tardy each semester are free (recorded, not charged).
- **Drafts wait 3 hours** after an event ends, so runners can fix check-ins first. Marking someone present by hand drops his draft.
- **Appeals:** one per fine, within 7 days of posting. A fine isn't doubled when the window closes.
- **Reminders** at 10 AM: unpaid fines every Monday; each due date 3 days before and on the day. Spring dues dates were added (Mar 3, Apr 21).
- **Flags:** red = a fine unpaid more than 30 days, or anything past due in MyGreek; yellow = owes anything; an extension turns red to yellow.
- **MyGreek has no file import and no API** (checked in MyGreek on Dec 8), so the app makes the "who to charge" list per amount and reads MyGreek's exports. Name fines with "Fine" in MyGreek so the report can tell them apart. A $0 balance marks fines paid only if they were posted before the report's day (they may not be charged in MyGreek yet). With the Member Charges export, his oldest fines are marked paid until what's left matches his open fine charges. Leftover payment credit doesn't carry to later fines.
- **Pay in MyGreek** links to app.mygreek.us; the C or D can change it in More › Settings.

## Phase 9 — Requests: receipts, reimbursements, budgets, concern forms, repair photos (staging, Dec 8)

New tile **Requests** (after Housing). Two tabs: **Receipts** and **Concerns**. Someone has to hold B, D and G (and A for big receipts) for the flows to finish.

**Every brother (Receipts)**
1. **Send a receipt**: take a photo of it (required), what you bought, the cost, the budget, how you paid (chapter card, my own money, other), the day, a note. Send. The approvers get a push "Receipt to approve".
2. Your receipts show who still has to approve (B and D; A too over $100). **Take back** while nobody has decided yet.
3. Approved and paid with your own money: the D gets "Reimbursement to pay". When the D taps **Paid back** you get a push.

**Approvers (B, D, and A over $100)**
4. **Waiting on you**: tap one, see the photo, the budget and how much is left (a warning if it goes over), **Approve** or **Deny** (a reason is required; the brother gets a push with it).
5. If you hold two of the needed spots you approve for both at once. You can't approve your own receipt: your spot goes to the A.

**Budgets and payback (A, B, D)**
6. Budgets for this semester with a bar each (spent, waiting, left). **Add a budget**, tap one to change the name or amount, or Remove it (archived; old receipts keep it). **Copy last semester** starts a new semester from the last one.
7. **To pay back** (D): approved personal receipts, **Paid back** with an optional note (like "Venmo").
8. **Every receipt** for the semester, and **Download CSV**.

**Concerns (every brother)**
9. Two forms: **Brotherhood concern** and **Exec complaint**. What it's about and what happened. Send. Only the G can read them; your name goes with it. If nobody holds G yet the app says so.
10. **Your forms** shows each one and the G's answer; you get a push "The G answered your form".

**The G (Concerns)**
11. Push "New brotherhood concern" or "New exec complaint" (the push never shows the text). **Forms sent to you**: opening one marks it seen; **Reply**, **Close**, **Reopen**. The red count on the tab is new forms.

**Housing repairs**
12. Sending a repair can include a photo of what broke. Whoever taps **Done** can add an after photo; the brother who reported it gets a push "Fixed: …".

**Choices Claude made on its own**
- **Approvals:** every receipt needs the B and the D; over $100 also the A. If the brother holds one of those spots himself, the A approves in his place (or it's skipped if the A is already needed). One person holding two spots approves both with one tap. A denial needs a reason. The receipt photo is required.
- **Budgets** are per semester (spring = Jan–Jul, fall = Aug–Dec). Spent = approved + paid back; waiting receipts show separately. Going over a budget only warns.
- **Who's paid back:** only receipts paid with the brother's own money show in To pay back. The chapter card needs no payback.
- **Concern forms are named, not anonymous**, go to the G only (not A or B), are kept out of Edit history, and the pushes never carry the text. 5 forms an hour.
- **Repair photos are optional**, one before and one after per repair.

## Phase 10 — Family tree (staging, Dec 8)

New tile **Family tree** on Home (after Requests). Empty to start: brothers fill it in.

**Every brother**
1. **Families**: each family (named after the brother at the top) with its size. Tap one: the family drawn top-down, bigs above littles, lines between. Swipe sideways when it's wide. Your own box is shaded; dashed boxes are typed names.
2. **Pledge classes**: every brother by pledge class (newest first) with his big, or "No big yet". **Find a brother** searches everyone.
3. Tap any brother: his pledge class, big, littles, **See his family**, and **Suggest a change**: Add or Change his big, Add a little, He has no big. For typed names: Fix the name or pledge class, Take this name off the tree.
4. Picking a big or little: type a name. If he isn't in the app, **Add "name", not in the app** with an optional pledge class.
5. Changes don't show on the tree. A brown **Your changes** card appears: look them over, remove any, add a note, **Send for review**. Changes you sent show at the bottom (Waiting, Approved, Not approved with the reason); **Take back to change it** while it waits.

**A, B and C**
6. Push "Family tree changes to review" and a count on the tab. **Changes to review** at the top: who sent them, the note, each change in plain words (with what it was before). **Approve** puts it on the tree; **Deny** with an optional reason. The brother gets a push either way.
7. Your own changes need another of A, B or C. An approval can be undone in Admin › History.

**Choices Claude made on its own**
- One big per brother; any number of littles. A change that would make someone his own big's big is refused.
- The tree starts empty (no data to import). Brothers with accounts show with their profile name and pledge class; typed names are for older brothers and alumni not in the app, and only typed names can be renamed or removed.
- Alumni and inactive brothers show only once they're part of a line, so the Pledge classes list stays mostly active brothers.
- Reviewing is A, B and C; the reason for a denial is optional. Approving writes one Edit history entry that undo reverses.
- Anyone with an account can suggest changes, alumni included. 10 sends an hour.

## Phase 11 — A's dashboard, notification preview, Answer it (staging, Dec 8)

**A and B (Admin)**
1. **Dashboard** at the top of Admin (only A and B see it). Six tiles: **Opened this week**, **Notifications on**, **Read rate** (notifications sent by hand in the last 30 days), **Fines owed**, **Last mandatory event** (attendance), **Open requests**. Red text means something needs a look. Tap a tile for the names behind it (who hasn't opened the app in 14 days, who has no notifications, brothers in arrears and why, who missed each recent mandatory event).
2. **Important posts seen**: the last 5 Important posts with a bar; tap one for who hasn't seen it.
3. **Budgets this semester**: a bar per budget (orange near the limit, red over).

**Anyone who sends notifications (Admin › Send notification)**
4. Under the title and message, a **preview of how it looks on a locked iPhone**. If the title is too long or the message runs past 4 lines, an orange warning says it will be cut off. Schedule for later still picks the exact send time.

**A, B and C (Resources › Missed searches)**
5. Each missed search has **Answer it**: it opens a new Info entry with those words as the title and search words. Saving it clears that missed search.

**Choices Claude made on its own**
- The dashboard counts active members only. "Opened" uses the last time the app was opened on any of his phones (updated at most once an hour).
- Read rate only counts notifications sent by hand from Admin (not the automatic ones like reminders), and "read" means opened in the bell.
- Attendance covers mandatory events with check-in in the last 30 days (up to 6), on time and late both count as there.
- Concern forms never show on the dashboard; only the G sees them.
- The C doesn't see the dashboard (the plan says A and B); fines detail stays in Fines and dues › Manage.

## Phase 12 — Rush outreach lists (staging, Dec 8; for summer and fall 2027)

The plan said the outreach rules, reminders and layout were to be confirmed with Zack before this phase. He said to build straight through, so this is a first version to react to. Spring outreach stays on the Google Sheet.

**Top admins (Rush › Outreach lists, or Rush opens there for committee members)**
1. **Committee**: check the brothers on the outreach committee. Each gets a push. They see the Rush tile even before Rush is launched to the chapter, and it opens to their own list.
2. **Import a list**: copy rows from the Google Sheet (header row included) and paste. It reads Name, Instagram, Phone, Hometown, High school, Lead quality, Comments, adds them to the **Pool**, and skips anyone already on a list.
3. **Pool**: check PNMs, pick a member under **Give to…**, **Move**. He gets one push ("3 new PNMs are on your outreach list").
4. Tap any PNM: change anything, **On whose list**, **☆ Star him**, **Remove from outreach**.

**Committee members**
5. Rush opens to **Mine**: your PNMs with **Followed / Contacted / GroupMe** buttons to tap off, lead quality (hot, warm, cold) and a star if a top admin starred him. Header: how many you've contacted.
6. **+ Add**: name, Instagram, phone, hometown, high school, the checks, lead quality, comments. While you type, a red box shows if he's **already added** (same Instagram or phone, with whose list) and Save stays off; an amber box shows the same name on another list.
7. **Everyone** and each member's name along the top: look at other lists (you can only change your own).
8. **PNMs** (top right) goes to the normal rush screen when Rush is launched.

**Rush night**
9. When a PNM signs in at the desk with a phone or Instagram that's on someone's outreach list, the lead shows **SIGNED IN** and that brother becomes his contact on his rush profile (if he had none).

**Choices Claude made on its own**
- **Who:** the committee is a list top admins keep (Committee button); top admins are rush leadership and the only ones who use the pool, assign, import and star. Any committee member can add to his own list, see every list, and change only his own; he can remove only PNMs he added himself.
- **Duplicates:** same Instagram or same phone = refused; same name = a warning only. No cap per member.
- **Lead quality** is Hot, Warm or Cold. No reminders yet (waiting on Zack's rules).
- Committee members open to Outreach except during a rush night; everyone else's Rush is unchanged.

## Load test (staging, Dec 8)

`npm run test:load` (scripts/load.mjs) makes 150 throwaway accounts and one hidden check-in event straight in the staging database (no pushes), has them all log in, open the app and check in with the same code from one internet address, then deletes everything.

| Run | Log in | Open app | Check in | Saved |
| --- | --- | --- | --- | --- |
| 150 brothers over 60 s | 150/150 ok, p95 0.55 s | 150/150, p95 0.52 s | 150/150, p95 0.82 s | 150 of 150 |
| 150 brothers over 10 s | 150/150 ok, p95 1.3 s | 150/150, p95 1.3 s | 150/150, p95 2.2 s | 150 of 150 |

No errors. The login limit counts only failed logins (100 per address every 15 minutes since phase 2), so the shared house Wi-Fi is fine. Run it again before launch night if anything about login or check-in changes.

## Round 2 — post-launch fixes (staging, Dec 8)

Plan: `docs/update/round2.md`. Built on staging only; production is untouched until Zack says so. Migration `0032_frat_families.sql`. API checks: the phase 10 block and the three "round 2" blocks of `scripts/smoke.mjs` (604 checks pass on a fresh local database).

Use two phones (or one phone and a laptop): one logged in as **you (A)**, one as an **ordinary brother** with no position.

### Part 1 — Family tree: unlimited changes, A/B/C save their own

**As the brother**
1. Open **Family tree**. Search your name, tap yourself › **Add your big** › type a name that isn't in the app (e.g. "Test Alumnus") › **Add "Test Alumnus", not in the app** › Add.
2. A **Your changes (1)** bar appears at the bottom and stays there while you scroll. Tap **See your family**: your new big sits above you with a **dashed** line and a **Pending** tag.
3. Tap **Test Alumnus** on the drawn tree (a name that only exists in your changes) › **Add his big** › type another new name › Add. Then **Add a little** on yourself. The bar counts up; everything new is dashed.
4. Tap the bar › the list shows every change in plain words › **Send for review**. Only A, B and C get a push ("Family tree changes to review"); you get none.
5. Start a second batch right away (any change) and send it too. No limit on changes; up to 30 sends an hour.
6. Ask someone else to look at the tree: your dashed changes are **not** on their screen.

**As A (or B, C)**
7. Your **Changes to review** badge shows the brother's batch. Approve it. The brother gets "Family tree updated"; the badge clears on B's and C's phones with **no** push to them.
8. Make your own change (e.g. give someone a big). The bar says "Tap to save them" and the button on the list is **Save to tree**. Tap it: it's on the tree for everyone at once, nobody gets a push, and **Admin › History** has the row with Undo.
9. If you have an older batch of your own waiting in Changes to review, you can **Approve** it yourself (or **Drop them**). No push to you.

### Part 2 — Frat families, patriarchs, backgrounds

10. Family tree now has three tabs: **Families · Frat families · Pledge classes**. Frat families shows four cards: **Tau Rho Beta, Bullseye, Target, BDB** (each a plain color to start), with brother counts and patriarchs, then **Not in a frat family** (lines with no family yet).
11. **As the brother:** **Add yourself** › 1 of 3 pick **Bullseye** › 2 of 3 the list is Bullseye's brothers (empty at first) › **My big isn't here** › pick any brother or type a name › 3 of 3 **Add a little** (optional) › **Done, look over and send**. A and B/C approve as in part 1.
12. **Conflict:** do Add yourself again, pick **Target**, then pick a big whose line is already in **Bullseye**. The app asks: **Move the whole line to Target** or **Use Bullseye**. Either choice goes into your changes.
13. Tap anyone on a family's tree: **Add his big** (if he has none), **Add a little**, **Put someone between him and his big**, **Move him (and his littles) under another big**, **He has no big**, **Move this whole line to another frat family**. Each one goes into your changes (dashed until approved; A/B/C Save to tree).
14. Open **Bullseye**: the patriarch and count sit on top; the lines are drawn over the background on white name chips.
15. **As A:** ··· › **Choose patriarch** › pick the brother › confirm. Only he gets "You're now the patriarch of Bullseye."
16. **As that patriarch:** ··· › **Pass it down** lists only brothers on the Bullseye tree › pick one › confirm. Only the new one gets the push. ··· › **Change background** › take a photo (it's cropped square like a profile photo) or tap a color. It changes for everyone at once. Admin › History has both rows with Undo.

### Part 3 — A, B and C edit brothers' profiles

17. **Admin › People** › tap a brother › **Edit profile**: change his photo, name, pledge class (from the list), grad year and phone › Save. He gets no push. Email, password and member status are not on this screen.
18. Admin › History shows "… edited …'s profile: phone, photo"; Undo puts the old values (and old photo) back.
19. Tap the **Incomplete profile** chip › **Fix them one by one (N)**. The sheet says "1 of N" and what's still missing; **Save & next** or **Skip him**; **Stop** ends it. The C sees the filters and this button too.

### Part 4 — Reimbursements with an optional receipt

20. Open **Requests**: the first tab is **Reimbursements**; the button is **Request a reimbursement**. Fill in what it was for, cost, budget, date and how you paid, leave **Receipt photo, if you have one** empty › Send. It goes through.
21. As B or D: the request shows a **No receipt** tag. Approval works as before (B and D, A too over $100).
22. As the sender, open your waiting request › **Add the receipt photo** › pick one. The tag disappears for the approvers. Once it's decided the button is gone.

### Choices Claude made on its own (round 2)

- **Draft preview:** only he sees his dashed preview (it's built on the phone from his own draft). Typed names that exist only in his draft can be tapped, renamed and taken out.
- **No cap per draft:** the server takes up to 1,000 items in one draft (a whole family); sends are limited to 30 an hour.
- **A, B and C** always get **Save to tree** (no Send for review). A save writes Edit history row `tree.save` (undoable) and no push. Approving or dropping their own waiting batch sends them no push either.
- **Frat family on the top person:** giving the top of a line a big clears his own family; if the new big's line has no family it takes his, and if it's in another family the app asks (same question as Add yourself). "He has no big" keeps his line in the family it was in.
- **Add yourself, step 2** also offers **I have no big** (start your line at the top of that family), for founders and patriarchs.
- **Patriarch:** A, B or C can pick any active brother (not only ones on the tree) and can change it anytime; the patriarch can pass it only to a brother with an account on his family's tree. The four families start with plain colors (brown, red, blue, green).
- **Background photos** are square JPEGs at 720 px (profile photos are 320 px) so they stay sharp behind the tree. Old photos are kept so Undo can put one back.
- **Profile edits by A, B, C:** grad year, phone and pledge class may be left blank (A may not know them); a pledge class typed before the official list is kept unless one is picked. Photo changes are undoable (Edit history keeps the old photo).
- **Reimbursements:** pushes are the same ones to the same people, now titled "Reimbursement to approve / approved / denied". Adding a photo later sends no push.

### Family tree full screen and Arrange (staging, Dec 8)

Migration `0033_tree_layout.sql`. API checks at the end of the "round 2: frat families" block of `scripts/smoke.mjs`.

1. Family tree › Frat families › a family with brothers › **⤢ Full screen** (on the top of the family's picture). The whole family fits the screen and the tab bar is gone.
2. Pinch to zoom in and out, drag to move around. **Fit** shows the whole family again.
3. Tap the background: every button disappears. Take a screenshot. Tap again to get the buttons back.
4. **Sideways**: the drawing turns. Turn the phone sideways (left side down), tap Fit if needed, tap the background, screenshot. **Upright** turns it back.
5. **As A, B or C: Arrange** (or ··· › Arrange the tree on the family page). Tap a brother (orange outline): **Left / Right** moves him and everyone under him; **Closer / Wider** changes the space between his littles; **Earlier / Later** changes his spot among his big's littles. Drag a brother left or right with one finger: he and his line move, and he snaps right under his big when you get close. Tap him: **Line him up** › Under his big, or Over one of his littles (only he moves). **Save**: everyone sees it (also on the Families tab), Admin › History has "… arranged N brothers on the … tree" with Undo. **Cancel** throws it away. "Put him back" / "Put this family back" return to the app's own drawing.
6. As a brother: no Arrange button; full screen, zoom and Sideways work.

Choices Claude made: Arrange is A, B and C (the same people who run the tree; Zack asked for "the A"). The app itself stays portrait (changing the installed app's orientation would need every brother to reinstall), so Sideways turns the picture instead. Steps: 20 px sideways, 16 px for spacing and line length.

### Tree push once a day and Pool 2v2 (staging, Dec 8)

1. **Tree pushes:** have a brother send family tree changes. A, B and C each get one "New family tree changes" push. Have him (or another brother) send more before anyone reviews: no new push.
2. Leave them waiting overnight: the next day at 10 AM each of A, B and C gets one "Family tree changes waiting" push, and again each day until they are reviewed. Approve or deny them all, then a new send gets a fresh push.
3. **Pool 2v2:** open Games › Pool › New match and tap **2v2**. Each side shows two spots; pick four different brothers, tap the winning side and the balls left, Save. All four get the result screen.
4. In History the match shows both names on each side with their own change. Ranks: all four moved one match. A moderator tapping it sees "Name & Name" on each side.
5. Tap **1v1** again: one spot per side, and 1v1 works as before.

### Family tree rows by pledge class (live, Dec 9)

1. Open Family tree › a family (or Frat families › a family). Each pledge class is its own row, oldest at the top, every other row shaded, with Greek letters (ΑΗ, ΑΘ, ΑΙ…) down the left.
2. Find a big with littles from different years: each little sits on his own class's row and the line drops straight down to him, even past empty rows. Lines have rounded corners.
3. Scroll the tree sideways: the letters stay at the left edge.
4. ⤢ Full screen and Sideways: the rows and letters show there too, white on the family background.
5. As A, B or C: Arrange no longer has "Lines down to his littles"; Left / Right, Closer / Wider, Earlier / Later and Line him up still work.
6. Older classes: on any brother, Add a little › type a new name › "not in the app". The pledge class box suggests every class back to Alpha Alpha (type "Alpha G" to see Alpha Gamma), all two words. An older brother given, say, Alpha Gamma gets his own ΑΓ row above Alpha Epsilon. Profiles (Admin › People › Edit profile) still list only Alpha Epsilon and newer.

### Rides and Late Plate (live, Dec 10)

1. **Home:** icons are 5 across. After Family tree come Games, **More** and **Late Plate** last. More opens with Rides inside.
2. **Ride form:** on another phone (or a private Safari tab, not logged in) open https://deltachi-staging.delta-chi-calendar.workers.dev/ride. Fill in a name, how many people, a pickup spot and (optionally) a phone number, Submit. The page says "Waiting for a driver".
3. **Rides › Requests:** turn on **Driving as <you>** first, then send another request from the form: you get a "Ride needed" push and the Rides icon shows a badge. Both requests are listed under Needs a ride.
4. Tap **I'll get them**: the rider's page changes to "<your first name> is on the way" within 10 seconds. A second brother tapping I'll get them on the same ride is told you have it.
5. **My Car:** Maps opens the pickup spot; Call and Text show when the rider gave a phone. Tap **Dropped off**: the rider's page says Dropped off and the ride moves to Dropped off tonight. ··· › Give it back puts a ride back on Requests.
6. On Requests, ··· › **Remove this request** takes down a fake one. On the form, **Cancel my ride** removes it from the list (the driver gets a push if someone had it).
7. **Form link** (top right) shares or copies the /ride address.
8. **Late Plate:** tap **+ Request a Late Plate**, pick Dinner, type "No onions", send: you're under Needs a plate and the pill says 1 waiting. On another brother's phone tap **Plate saved**: you get "Your late plate is saved", and your plate moves to Saved. Tap **Got it**: it leaves the list. ··· on your own plate cancels it.
