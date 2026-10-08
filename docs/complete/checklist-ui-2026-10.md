---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: med
risk: med
depends_on: []
related:
  - docs/todo/wedding-shot-companion-plan.md
  - docs/todo/phone-experience-review.md
---

# Checklist UI (focus mode, G1–G5 on a native SwiftUI List)

The Checklist tab per canvas `Checklist.dc.html`, `ChecklistEdit.dc.html` and the prototype overview: overview cards, focus mode on one list with its progress, gestures G1–G5 on an `@expo/ui` SwiftUI `List`, the Waiting group and pill, item and list edit sheets, and VoiceOver row actions (P8, `f4fb83f`). Design rules: the spec's "Design rules for code"; open device checks: [phone-experience-review](../todo/phone-experience-review.md).

## Why

- **Why it mattered:** checklist friction is the secondary job: fast check-off one-handed that survives lock → pocket → unlock without losing place, with one list in focus at a time.
- **Settled — native `@expo/ui` SwiftUI `List` (Branch A) over the gesture-library fallback:** swipe actions and long-press reorder come native; the simulator spike showed tap, both swipes and a 6000 ms press-drag reorder all working together on real rows with no edit mode. Fallback kept on file: `ReanimatedSwipeable` + `react-native-reorderable-list`.
- **Settled — keep the native look pending the phone review (Devon D4):** "lets stay with the native list until we test it at the end to make sure it's acceptable". `@expo/ui` exposes no lift event, so there is no gold lift outline or drop line, the lift haptic is the system's, the pill stays visible during a drag, and swipe buttons show white text on a tint.
- **Settled — the Waiting pill is count-only (Devon D8):** SwiftUI `List` ignores `scrollPosition` (tried on the header id and on the first Waiting row inside `scrollTargetLayout`), so the pill's tap cannot scroll and the cold-start scroll anchor is inert; focus, statuses and order still restore. Devon: "this and all these experience things we can try / test tomorrow (Thursday) night and see if it's worth keeping as is or spiking a test and a fix."
- **Settled — example pose thumbnails cut (Devon D5)**, because all 45 seed items have none and no v1 screen can set them.
- **Settled — every row gets `deleteDisabled(true)` and Waiting rows `moveDisabled(true)`**, because `ListForEachView.swift` attaches `.onDelete` and `.onMove` unconditionally; this is also what keeps a full left swipe from deleting (device check open).
- **Settled — VoiceOver Move up/down are extra trailing swipe buttons shown only while a screen reader is on**, because `@expo/ui` has no accessibility-action hook and swipe buttons already surface as row custom actions.
- **Settled — a tap on a Waiting row marks it done** (the shot was taken after all); Restore stays the leading swipe and returns the row as open at its original slot.
- **Settled — `focusListId` `'__all__'` = overview chosen from the switcher, `null` = first-ever visit**, because the overview needs both states and the UI-state wire type was frozen.
- **Settled — drag mapping honours Hide done**, translating visible indices to "insert before neighbour X" before the store's `moveItem`.
- **Settled — the focused list's meta band (time · place, note, progress) is fixed above the list**, so progress is always visible; a small deviation from the canvas, which scrolls it.
- **Settled — rows are SwiftUI primitives, not hosted RN views**, and seed rows show their the couple id muted before the label while user-added rows show none.
- **Settled — user-created lists shipped** ("New list" under the overview cards, long-press a card to edit; delete only when empty), first on the cut line if trouble appears.
- **Settled — toast copy follows the prototype plus the every-state-change rule:** "C5 done", "C5 reopened", "C6 moved to Waiting", "C6 restored", "Deleted C8 · …", "Moved C7", "Saved C7", "Added …".

## What exists

- `app/(tabs)/checklist.tsx` (`screen-checklist`): header (title "Checklist" or "List C", "Add shot" pill, gear), overview or focused list, bottom panel with Waiting pill, Undo toast, switcher and Hide done; writes `ui.tab` on focus; a focus change clears the toast.
- `src/features/checklist/`: `ChecklistList.tsx` (`Host` > `List` with an active `Section` using `List.ForEach onMove` and a Waiting `Section` without it), `ItemRow.tsx` (status ring, label and people, who-checked disc, leading Later/Restore, trailing Delete + Edit with full swipe off), `ListSwitcher.tsx`, `ListMetaHeader.tsx`, `OverviewCards.tsx`, `WaitingPill.tsx`, `ItemEditSheet.tsx`, `ListEditSheet.tsx`, `checklistActions.ts` (pure mapping of gestures, accessibility actions and `onMove` indices to store commands), `__fixtures__/swiftUiMock.tsx`.
- Tests under `src/features/checklist/__tests__/`; Maestro flows `.maestro/c3-p8-spike.yaml` and `.maestro/c3-p8-checklist.yaml` (first visit, focus, tap, undo-replace, Later/Restore, pill, swipe left, edit, move list, sheet delete, add, drag, Hide done, overview, resume, restart).

## How to verify

- `npm test`; live: `scripts/verify/mac.sh flow .maestro/c3-p8-checklist.yaml` after `mac.sh reset-app` and a Release build. Passed 2026-10-07, screenshots compared with the canvas.
- Device-only (simulator touch is not a finger): real full swipes, VoiceOver actions, haptics, drag feel and lock → Camera → unlock are in [phone-experience-review](../todo/phone-experience-review.md).

## Gotchas

- **`onMove` destinations are in pre-removal coordinates** (SwiftUI `move(fromOffsets:toOffset:)`: moving index 2 to the end of 5 items reports `2 → 5`); `checklistActions.mapMove` converts and its tests pin it.
- **`@expo/ui` renders under jest-expo but handlers are unreachable** (modifiers serialize to `{ $type }`, `Text` content is a prop), so interaction tests use `swiftUiMock.tsx`.
- **`moveItem` changes two registers** (the order plus the forced `deleted: false`), so a "one order write" assertion filters out `/deleted` keys.
- **Maestro drag needs `duration: 6000`:** 4000 ms over a long distance only scrolled (the lift needs the finger under about 30 pt/s), and a drag that starts while any row's swipe actions are open only scrolls. Maestro's direction swipe reveals actions but does not full-swipe.
- Rows are a 64 pt frame including SwiftUI's 2 × 10 pt insets (a 64 pt frame alone rendered 84 pt rows); in light mode the Edit swipe tint uses `textMuted`, because `line` was near-white behind a white glyph.
