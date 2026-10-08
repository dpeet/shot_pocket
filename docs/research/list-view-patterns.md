# Shot Pocket list view: iOS gesture conventions and recommended gesture map

Recommendation up front: leading (right) swipe = Later (full swipe executes, reversible), trailing (left) swipe = Delete (outermost, red) + Edit with full swipe disabled, tap = check off, long-press = lift and drag to reorder; Devon's proposal mostly matches convention, and the one real conflict is that delete has no home and "swipe left = edit" takes the slot the platform reserves for destructive actions, so Edit should share the trailing swipe with Delete rather than replace it.

Date: 2026-10-07. Research: two Gemini Flash web_research jobs (ids 20261007-160654-d4c99b4d for app and HIG patterns, 20261007-160657-ee529257 for shot-list apps and one-handed guidance). Verification key: [V] = I fetched the source and it confirmed the quoted claim; [G] = per Gemini, not verified. Gemini's confidence is not calibrated, so treat every [G] row as a lead to check before it drives a decision.

## Pattern table

| App | Leading (right) swipe | Trailing (left) swipe | Full swipe | Delete confirm / undo | Reorder entry | Done items | Later / snooze concept |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Apple Reminders [G] | Indent / Outdent | Delete (red) | Executes outermost action on that edge | No confirm; shake-to-undo; Recently Deleted for 30 days | Long-press drag, no edit mode | Hidden by default; "Show Completed" groups them below open items | No row swipe; schedule via toolbar or details |
| Things 3 [G] | "When" picker (Today, This Evening, Someday, date) | Selects row into multi-select with bottom toolbar (no swipe-delete) | Same as partial swipe | Delete via toolbar; Gemini says permanent on iOS (doubtful, shake-undo exists, check before citing) | Long-press, row lifts | Checkmark + strikethrough, then moves to Logbook (immediately / daily / manual) | Yes, first-class: "When" and Someday on the leading swipe |
| Todoist [G] | Complete (default, configurable) | Schedule (default, configurable; Delete can be mapped) | Executes mapped action | No confirm; "Task deleted - Undo" toast | Long-press drag, needs Manual sort | Row animates out; "Completed tasks" toggle in view options | Schedule on trailing swipe |
| OmniFocus [G] | Flag / Unflag | Delete (red) | Full left = Delete, full right = Flag | No confirm for an action row; shake or three-finger undo; confirm for projects | Long-press, row lifts | Governed by perspective filters (Available / Remaining / All) | Defer Date via inspector, not a swipe |
| TickTick [G] | Done + Pin | Move, Delete, Modify Date | Full right = Done | No confirm; Undo toast; Trash folder | Long-press drag, needs Manual sort | Collapsible "Completed" section at bottom, or hidden | Modify Date on trailing swipe |
| Apple Mail [G] | Read/Unread; slow swipe reveals Remind Me | More, Flag, Trash/Archive | Full left = outermost (Trash/Archive); full right = Read/Unread | No confirm by default, optional "Ask Before Deleting"; shake undo; Trash mailbox | Message list cannot reorder; mailbox list uses Edit mode with handles | Archived or trashed out of the inbox | Remind Me |
| Shotlist - Wedding Shot List (App Store) | none documented | none documented | n/a | Deletion at event level, not per shot; templates locked per event | none (fixed templates) | Stay in place in chronological sections; progress ring + "8/8" section tallies | None, binary only |
| Shotlist (Soluble Apps, film) [G] | Swipe pages between shots | Row delete is standard iOS swipe; "Manage" shows reorder handles | n/a | Not documented | "Manage" mode with grey handles | Done and Cut strips turn grey | Yes: To Do / Delay / Cut / Done at scene level |
| Shot Lister (Reel Apps) | Swipe right marks done (outside Live Mode) [G] | Swipe left reveals Delete [V] | n/a | Not documented | Drag and drop; stripboard reorder view [G] | Green check, excluded from remaining schedule [G] | Reschedule to another day / backup scene [G]; Watch needs a 4 s long-press to mark done [G] |
| HoneyBook tasks [G] | none | none (trash icon on edit screen) | n/a | Permanent, no undo | Sort dropdown only, no drag | Moved to a "Completed" filter | Change the due date |
| Pic-Time, StudioBinder, SetHero [G] | n/a | n/a | n/a | n/a | n/a | n/a | No shot-list checklist UI (gallery delivery / desktop shot lists / call-sheet confirm) |
| Kitsune [G] | n/a | n/a | n/a | n/a | n/a | n/a | Gemini found no such app: unresolved, drop it |

Verified spot-checks: (1) [V] the App Store page for Shotlist - Wedding Shot List (https://apps.apple.com/us/app/shotlist-wedding-shot-list/id6802365182) says "One-tap check-off with a haptic pulse and a checkmark that draws in", "One tap, no confirmation, no menus, one hand — the other one is holding a camera", works offline, and copies the template into the event. (2) [V] Shot Lister support (https://reelapps.freshdesk.com/support/solutions/articles/27000013057-how-do-i-delete-a-scene-shot-or-note-) says on mobile "Simply swipe left to reveal the delete option." The HIG lists-and-tables page could not be fetched (WebFetch returned only the title), so the HIG statements below are [G].

## iOS conventions (HIG and framework defaults, [G])

- Trailing edge (swipe left) is for destructive and secondary actions; the destructive one is outermost and red (`role: .destructive`). Leading edge (swipe right) is for affirmative, state-toggling actions: mark read, flag, complete, schedule.
- Full swipe runs the outermost action on that edge; `allowsFullSwipe` / `performsFirstActionWithFullSwipe` default to true and can be turned off so a tap on the revealed button is required.
- Reversible destructive actions run without a confirm dialog and offer undo (shake, toast, Recently Deleted); only irreversible ones get a confirm. Pattern across Reminders, OmniFocus, Todoist, TickTick, Mail.
- Reorder: long-press drag is the norm in modern task apps (Reminders, Things, Todoist, OmniFocus, TickTick); Edit mode with trailing handles survives in administrative lists (Mail mailboxes, Shot Lister's Manage).
- Done items: either leave briefly then hide or group at the bottom (Reminders, TickTick), or archive on a delay (Things Logbook). Shot-list apps instead keep items in place with a checkmark so the photographer keeps timeline context.
- Later/snooze has no HIG gesture; Things, Todoist, TickTick, and Mail all put it on a row swipe, mostly the leading edge in Things and Mail.
- Field use: 44 x 44 pt minimum target (HIG accessibility), whole-row hit area, no modal confirms mid-task, symmetric tap-to-undo, primary controls in the bottom thumb zone (Hoober's one-handed grip research on UXmatters, per Gemini).

## Recommended gesture map for Shot Pocket

- Tap row: check off / uncheck, whole row, haptic, no confirm. Because the only shot-list app I verified does exactly this, a second tap is the undo, and a mid-shoot user cannot afford a modal.
- Swipe right (leading): Later, full swipe executes it, and the row sinks to Waiting; swiping right on a Waiting row restores it. Because leading edge is the toggle/schedule slot (Things "When", Mail "Remind Me"), it is reversible so a full swipe is safe, and a restore is the same gesture.
- Swipe left (trailing): two buttons, Delete (red, outermost) and Edit (neutral, inner), full swipe disabled. Because the platform expects Delete here, Mail puts a secondary "More" beside it, and one-handed mid-shoot a stray full swipe should never delete or open a sheet; a deliberate tap on a revealed button is the cheap safeguard.
- Full swipe left: does nothing extra (stops at the revealed buttons). Because Devon's flow is accident-prone mid-shoot and Things 3 shows a precedent for not binding delete to a full swipe.
- Long-press: lift the row and drag to reorder, no Edit mode. Because long-press drag is the universal task-app convention, and the Waiting group is its own section so a drag cannot cross into it (Later is the way in).
- Where delete lives: trailing swipe button, plus a Delete button at the bottom of the Edit sheet for the quiet path, and a "Deleted - Undo" toast for about 5 s after either (no confirm dialog). Because reversible deletes with toast undo is the Todoist/TickTick pattern, and a shot is cheap to re-add.
- Optional: long-press is taken by drag, so offer Edit/Later/Delete in the row's context menu only if a gesture conflict does not show up in a prototype; otherwise skip it.

## How Devon's proposal fares

- Swipe left opens edit: partial conflict. Trailing swipe is reserved for destructive and secondary actions, so a lone Edit there leaves delete homeless and surprises anyone expecting red Delete. Alternative: put Edit and Delete together on the trailing swipe, Delete outermost, no full swipe.
- Swipe right toggles later: matches convention. Leading edge is for state toggles and scheduling (Things When, Mail Remind Me, Todoist Schedule on the opposite edge). Keep it, make the full swipe execute it, and make it symmetric (restore from Waiting).
- Long-press to grab and drag: matches convention (Reminders, Things, Todoist, OmniFocus, TickTick). Caveat: this makes long-press unavailable for a context menu, which is acceptable.
- Delete must live somewhere: unresolved in the proposal; resolved above as trailing swipe plus Edit sheet, with undo toast instead of a confirm.
- Not in the proposal but needed: check-off. Tap the whole row, because the verified wedding app and Reminders both do it and leading-swipe is already spent on Later.
- Waiting group at the bottom of the list: no direct precedent for a swipe-driven "Waiting" section in the apps surveyed; nearest are Reminders/TickTick completed groups and Soluble ShotList's "Delay" state. Treat as a design choice, not a convention.

## Caveats

- All [G] rows come from a single Gemini Flash pass with cited URLs I did not open; in particular check Reminders' leading swipe (Indent), Things 3's trailing swipe and "deletions permanent" claim, and Todoist/TickTick default swipe mappings before quoting them in the PRD.
- Gemini's "Apple HIG recommends a 4-5 s undo toast" is not a HIG citation I could verify; 5 s is my pick, not a rule.
