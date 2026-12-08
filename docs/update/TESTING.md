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
