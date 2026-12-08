# Rush App — Change Notes

Dec 7, 2026 · Zack. Copied from the Claude doc "Rush App — Change Notes" (https://claude.ai/artifact/FypfCfZD3q73qoE5udhf4D). Zack's changes to the Rush app, from testing the simulator. None of these are built yet. "Today" notes describe the current app code. The approved screens are in `rush-night-screens.pdf` next to this file; match them.

## Top admin and admin board

Goal: far more PNMs visible at once, much less scrolling.

- Phone: 3 PNMs per row. Computer: as many per row as fit while staying well formatted (the old DX Rush app shows about 11 on a wide screen). Only Zack and about 2 others use computers, so density beats big sizing.
- Condense the room tiles on the right into 3 rows of 2:

| Left | Right |
| --- | --- |
| Screening 1 | Screening 2 |
| Screening 3 | Tiebreak |
| Waiting room | Bid room (new) |

- Waiting room shows each PNM's name and a bigger photo.
- Under the tiles, in the empty bottom right: a panel with Decisions needed and the Walk-out list. The panel is named Action needed.
- Nothing queued may push the PNM list down. Today every decision, flag, bid and walk-out stacks above the list.
- On phones, condense the House view the same way.
- Map: only UCR, LCR, Chapter Room, Back Hall and the front of the house are needed. Idea: back hall on the left, rush rooms on the right, in a view Zack can customize (design later). The full layout is `defaultLayout()` in `shared/rush.js`.
- Top admins can open Accepted, Holding and Walked out as full lists. Today the board only shows counts.
- Removing a queued PNM from a room and dragging him again works fine. No change.

## Rush night flow

**Undo**
- An undo button for every decision, especially a mistaken Chapter decision. Today a PNM sent to chapter leaves the board list, and that screen only offers Bid and Walk out.

**Suggestions**
- A suggestion shows the admin's name, for example "Max suggests an interview". The app already does this.

**Bids**
- After an interview the PNM goes back to the floor. Then he is brought on for his bid and ends up in the waiting room (renamed from holding room, Dec 7).
- Runners are assigned to rooms in setup, one room each: a runner for each interview room, plus one runner who covers both the bid room and the waiting room and walks PNMs to the bid.
- The Rush Chair waits in the bid room.
- New bid room on the board.
- The bid giver has only two outcomes: Accepted or Holding. No declined button (today there is "He declined").
- Holding means he has his bid, hasn't accepted, and is considering other houses. He has until the end of the week.
- Interviews will likely run 3 to 5 minutes. The app should work at any length.

**Walk-outs**
- The walk-out queue sits in the bottom-right panel.
- Walk-out committee can see ratings and suggest walk-outs. Today they can do neither. Everyone who sees ratings also sees who gave each one.

**Looks**
- Admins pick 1 to 10 and the average shows, laid out as Claude sees fit. Today this exists on the admin's view of a profile and as small text in the list.

**Bells**
- Every phone shows the same countdown.
- Top admins get a notification when the bell timer hits zero.
- Top admins can Pause, Resume, Ring now, set the next bell to any time (type the time or minutes left), and use −5 / +5 min. The bell clock starts when rush starts, not on the wall clock. Default: first bell 20 min after start, then every 20 min.

## Brother screens and profiles

- Brothers get three tabs: Accepted, Holding and Walked out.
- The ··· button opens a full page, not a pop-up list, with tabs side by side (Accepted, Holding, Walked out).
- Accepted and walked out are color coded.
- The All list holds only active PNMs in the house, the ones brothers should be rating. Accepted, holding and walked out move to their tabs.
- Remove the note box hint ("What is he into? Sports, hobbies… fills in his Interests for every brother"). It reads as AI filler.
- Everyone, brothers and admins, can tap the photo on a profile to see it full screen.
- Cards: photo, name and his own stars only. No @Instagram or hometown on the card (those stay on the profile).

## Two modes: pre-rush and rush

**Pre-rush (the normal state)**
- Everyone sees the PNMs who have been here, in the normal brother view.
- Ratings are hidden from brothers. All admins and top admins can rate PNMs in pre-rush.
- Admins can toggle a profile to its pre-rush version. Pre-rush ratings show only with that toggle on.
- Top admins see ratings and can star a PNM ("we want this guy").
- A contact can be assigned informally: it shows on the PNM's profile, sends nothing, and Zack texts the brother himself. Today's "Assign a brother" sends a push, so this is a separate field.

**Matching returning PNMs**
- When a PNM signs in again with matching or near-matching info, he links to his pre-rush profile automatically.
- Today the sign-up form already does this for people in the Rush list: phone, then Instagram, then a very close name.

**Starting rush (top admins only)**
- Rush-night screens stay locked for everyone until rush starts.
- Steps: enter a password to prepare rush, check rules and setup, then set the start time last. The time can be changed until the moment rush starts. Several clicks to prevent an accidental start; no second approver, no triple authentication.
- It starts on its own. Nobody has to remember to press Start.
- Countdown on the board with Change time, Cancel and Start now. 30 minutes before, it warns about empty rooms or missing roles.
- Today there is Prepare for Rush and a hold-to-start button, with no scheduling.

## Rush outreach (later phase, summer 2027; not part of the spring build)

- Spring 2027 outreach is a Google Sheet, already built.
- Summer and fall 2027: outreach moves into the Rush app. A committee member opens straight to his own list and can tap to see other members' lists. Rush leadership (Zack, Rush Chair, Michael, Hillman) assigns PNMs from a large database. Members can add a PNM to their own list; a duplicate shows right away. No cap per member. Only top admins star a PNM and set his contact.
- Fields: Name, Instagram, Phone, Hometown, High school, Followed, Contacted, Lead quality, GroupMe invited, Comments, date added.
- Behind rules, reminders, layout: to be confirmed with Zack before that phase.
- A PNM who signs in at the house is matched by phone or Instagram, so his profile shows whose contact he is.
- The bell only clears the waiting room. It never changes Accepted or Holding.

## Look and design

- The whole Rush app should look better and be better organized.
- Approved look (Dec 7): the dark "scoreboard" theme in `rush-night-screens.pdf`. Big Shoulders Display for numbers and headings, Barlow Semi Condensed for text, ΔΧ crimson only for the brand mark and the Schedule button. State colors: green Accepted, blue Holding, amber needs a decision, red walk-out, always with a word label.
- Screens not drawn yet (house map view, activity and undo log, walk-out committee view, full-screen photo, end-of-night recap): build them in the same look.

## Also build (Claude's ideas, approved with the plan)

- Undo also sends a "never mind" push to whoever was already told.
- Save the bell as a clock time, not seconds left, so phones can't drift.
- Bell alert: flash and sound on the open board.
- Bell controls in a thin strip at the top so they don't take list space.
- Keep looks scores to admins and drop them from the spreadsheet export.
- Photo-first cards with the average as a badge on the photo corner (admin views).
- Room tiles change color by state and show a large timer.
- Activity log with Undo on each line, showing who did what.
- If two top admins decide the same PNM, the first wins and the second sees who decided.
- Flag anyone stuck too long: waiting for a bid, or a room running over.
- A "not enough ratings yet" list for admins to send brothers to.
- End-of-night recap: sign-ins, interviews, bids, accepts, walk-outs.
