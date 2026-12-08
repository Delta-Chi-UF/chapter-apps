# Delta App — Round 2 changes

Started Dec 8, 2026 · @Zack · The spring update (phases 1–12) went live on production on Dec 8. This doc holds the fixes and additions after launch. `claude/Delta App Update.md` is the original build plan (history now); how the app works today is in `Delta Chi Calendar — Technical Handbook.md`.

Status key: **Decided** (Zack said it) · **Leaning** (Claude's recommendation, build it unless Zack changes it) · **Open** (needs Zack).

## 1. Family tree: unlimited changes (Decided Dec 8)

**What's wrong today:** the server already takes any number of changes in one draft, and he can send batch after batch. But the tree only draws approved lines, so his own changes don't show up after he makes them, and a new typed name (an alumnus he just added) can't be tapped to give him a big or littles. So it feels like you get one change.

**Fix:**
- His draft shows **on the tree right away** as a preview: dashed lines and a small "Pending" tag on anything he changed. Only he sees his own preview.
- Every person in the preview can be tapped, including typed names he just added, so he can build a whole line in one go (add his big, his big's big, his littles, and so on).
- A "Your changes (12)" bar stays at the bottom of the Family tree while he has a draft; tap to review the list and send.
- No cap on changes per draft. He can send a batch and start the next one while the first waits. Raise the send limit from 10 to 30 an hour (Leaning).

## 2. A, B and C save their own changes (Decided Dec 8)

- When A, B or C builds changes, the button says **Save to tree** instead of Send for review. They apply right away.
- Still logged in Edit history and undoable, like any approval.
- A, B or C can also approve their own batches already waiting in Changes to review.
- No notification to anyone when A, B or C saves his own changes.

## 3. Family tree notifications (Decided Dec 8; already how it works)

Checked in the code: a brother sending changes pushes **only A, B and C** (never himself); approving or denying pushes **only the brother who sent them**. Nobody else gets anything. Keep it that way, and add: when one of A, B or C decides a batch, the badge clears for the other two with no push.

## 4. Frat families: a third tab (Decided Dec 8)

The Family tree page gets three tabs: **Families** (the individual big/little lines, as today) · **Frat families** · **Pledge classes**.

**The four frat families:** Tau Rho Beta, Bullseye, Target, BDB (spelled exactly like this).

**How it works:**
- **Frat families tab:** four cards, each with its background, patriarch and number of brothers. Tap a card to open that family's full tree drawn over its background.
- **A line belongs to a frat family** through the brother at the top of the line. Everyone under him is in that family automatically, so nobody has to tag each brother (Leaning).
- **"Add yourself"** button at the top of the tab, three steps:
  1. Pick your frat family.
  2. Pick your big from that family's brothers (search). "My big isn't here" lets him pick any brother or type a name (for alumni not in the app).
  3. Optional: add your littles.
- **Inserting people where they want:** tap anyone on a frat family tree for **Add his big**, **Add a little**, **Put someone between him and his big**, **Move him (and his littles) under another big**, and **Move this whole line to another frat family**. Drag isn't needed; these taps work one-handed on a phone.
- **Conflicts:** if he picks Bullseye but his big's line is in Target, the app says so and offers "Move the whole line to Bullseye" (that goes in his changes for review) or "Use Target".
- Everything goes through the same draft and review as section 1 (A, B and C save their own right away).
- A line with no frat family yet shows under "Not in a frat family" at the bottom of the tab, so the AMC or anyone can sort it.

## 5. Patriarchs and family backgrounds (Decided Dec 8)

- **One patriarch per frat family** (a brother's account). Shown on the family's card and at the top of its tree.
- **A, B or C choose the patriarch** (on the family page, ··· › Choose patriarch).
- **The patriarch can pass it down** himself to any brother in that family's tree (··· › Pass it down, then a confirm step). A, B or C can also change it anytime.
- The new patriarch gets one push ("You're now the patriarch of Bullseye"). Nobody else is notified.
- **Background:** the patriarch (and A, B, C) can change his family's background from his phone: ··· › Change background › take or pick a photo (cropped and shrunk like profile photos), or pick a plain color. It shows behind that family's tree and on its card. It changes right away, no review. Every change is in Edit history.
- Leaning: names on the tree sit on white chips with a shadow so they stay readable over any photo.

## 6. A, B and C edit brothers' profiles (Decided Dec 8)

- Admin › People › a brother › **Edit profile**: name, photo, pledge class (from the list), grad year, phone. A, B and C. (Member status stays A and B, as now.)
- Logged in Edit history and undoable. No push to the brother (Leaning).
- **Fix-up mode (Leaning):** from the "Incomplete profile" filter, a Next button steps through every brother missing something, so Zack can clear the list in one sitting.
- Email and password stay his own; password resets work as today.

## 7. Reimbursement requests: receipt optional (Decided Dec 8)

- The Requests app's first tab becomes **Reimbursements** (was Receipts). The form is **Request a reimbursement**: what it was for, cost, date, budget, how he paid, note.
- **The receipt photo is one optional field inside the form** ("Receipt photo, if you have one"). No photo needed to send it.
- Approvers see a "No receipt" tag on requests without one. He can add the photo later while it's still waiting.
- Approvals stay the same: B and D, plus A over $100. Budgets and the D's To pay back stay the same.

## 8. As built: things that work a bit differently than planned (for Zack to OK or change)

From Claude Code's notes (`docs/update/TESTING.md` in the repo). Each is live now; say the word to change any.
- Rush notes are private (the writer and admins), not visible to all brothers.
- The Emergency alarm button lives in **Profile** (hold 2 seconds), since F has no Admin tab.
- Polls moved inside Calendar › My events (an app can only have 2 tabs).
- Concern forms are **named**, not anonymous, and only the G reads them (not A or B).
- Chapter: the first unexcused miss and first tardy each semester are free (recorded, not charged).
- Fines draft 3 hours after an event ends, starting with events on Jan 18, 2027.
- MyGreek has no import or API: the app gives the C a "who to charge" list per amount, and the C or D uploads MyGreek's exports to mark fines paid. Name fines with "Fine" in MyGreek.
- The availability heatmap is in Admin (A, B, C); class schedule import is A only. Re-import schedules each semester.
- Brothers with no schedule or calendar count as **free** on the heatmap.
- Everyone (148 brothers) redoes the profile setup the next time they open the app.
- The bulletin reminder is 48 hours after the 3rd unseen post.
- Rush outreach lists are built but the rules and reminders still need Zack's input (summer).

## Build order for Claude Code

One batch on staging, then Zack tests on his phone, then production:
1. Family tree: draft preview on the tree, unlimited changes, A/B/C save their own (sections 1–3).
2. Frat families tab, Add yourself, insert and move, patriarchs, backgrounds (sections 4–5). New migration for the four families (name, patriarch, background) and a frat family on the top person of each line.
3. Admin edit profile with fix-up mode (section 6).
4. Reimbursements with the optional receipt (section 7).

## Change log

| Date | Change |
| --- | --- |
| Dec 8 | Doc started after the Dec 8 launch: unlimited family tree changes, A/B/C self-approve, frat families tab (Tau Rho Beta, Bullseye, Target, BDB) with Add yourself, patriarchs and backgrounds, A/B/C edit profiles, reimbursements with an optional receipt. |
