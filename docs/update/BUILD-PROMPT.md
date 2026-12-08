# Spring 2027 update — instructions for Claude Code

You're building the spring 2027 update to the Delta Chi main app. Zack (role A, the owner) planned every part of it with Claude in planning chats; the plan is final. Zack is not a professional developer: explain in plain language and give exact commands whenever he has to run something.

## Read first

1. `CLAUDE.md` and `docs/handbook.md`: how the app works today and its rules.
2. `docs/update/plan.md`: every decision for this update. Items marked **Decided** or **Leaning** are both decided (Zack approved every Leaning item on Dec 7). Its **Build order** is your phase list.
3. Rush (phase 7): `docs/update/rush-notes.md` and the approved screens `docs/update/rush-night-screens.pdf`. Match the screens. Where the notes and plan.md section 1 differ, the notes win.
4. Design: `docs/update/design-prompt.md` for each app's own look; Home follows the Home mockup tokens in plan.md.

## Current state (Dec 7)

- On `main`. Pool is already hooked up and pushed (commits 636006d, 8321f36, migration `0019_pool.sql`), which also carried the iPhone zoom fix. Check whether production has it (`deploy:prod` may not have run).
- `CLAUDE.md` and `docs/handbook.md` have uncommitted changes (the Dec 4/Dec 7 handbook refresh). The diff is 560 lines in and 560 out, so first check whether it's only line endings; if real, commit it in phase 1.
- Rush practice mode is still on in production.

## How to work

- **Run straight through the phases, in build order, without stopping for approval.** Don't ask questions whose answer you can reasonably decide; pick the sensible option, note it, and keep going. Stop only for something truly blocking or risky (anything that could break production or lose data).
- **Each phase:** build locally → `npm run test:api` (add checks for every new route to `scripts/smoke.mjs`) → `npm run migrate:staging` and `npm run deploy:staging` → add that phase's phone checks to `docs/update/TESTING.md` (short, exact steps at the staging URL, plus every choice you made on your own) → commit to `main` and push (`GCM_INTERACTIVE=always git push`) → start the next phase. Zack approves committing and pushing after each phase.
- **Production only when Zack says.** Never run `migrate:prod` or `deploy:prod` until Zack tells you he tested staging. Expected batches: phases 1–6 before Mon Jan 11; Rush before the first rush night. Production still needs each migration applied before its code is deployed.
- **Exception, phase 1 quick fixes:** ending Rush practice mode is a production data change; do it only when Zack confirms.
- **Keep the app's rules:** permission checks on the server; new numbered migrations only (never edit one that has run); an audit row for every change; new tables added to `BACKUP_TABLES`; at most 2 tabs per app; no email; inputs 16 px or larger; designed for a 390 px iPhone first, and Android must fully work.
- **Never run `npm run vapid`.** If a secret is ever needed, give Zack the exact command to run himself from Git Bash.
- **After each phase,** update `docs/handbook.md` and `CLAUDE.md` for what changed, and mark the phase "On staging [date]" (and later "Live [date]") in `docs/update/plan.md`.
- **Deadlines:** phases 1–6 live by Mon Jan 11, 2027 (first spring chapter). Rush (phase 7) live by the first rush night in late January. If a phase gets big, split it and say so.
- **Load test before launch:** a script against staging that acts like 150 brothers logging in and scanning one check-in code within a minute. Fix the login limit (30 per internet address every 15 minutes; the whole house shares one Wi-Fi address).

## Things Zack still owes (ask when the phase needs it, not before)

- Phase 1: look up UF's spring 2027 no-class, reading and finals days yourself and confirm them with Zack. Spring chapter events whenever he has them.
- Phase 6: nothing. Class schedules come in through the Admin CSV import (see plan.md section 15); Zack supplies the CSV later.
- Phase 8: whether MyGreek can import charges in bulk, and a sample MyGreek payments report.
- Phase 9: nothing (budget allocations are editable in the app).

Start now: read everything above, check the current state, give Zack a short overview of the whole run (one line per phase), then build.
