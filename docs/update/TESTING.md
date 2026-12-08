# Spring 2027 update — phone checks

One section per phase. Test at the staging address unless a step says otherwise:
https://deltachi-staging.delta-chi-calendar.workers.dev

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

Phase 2 was split in two because it got big. 2a is on staging; 2b (committees, F/C/D rights, admin filters, old address) comes next.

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
