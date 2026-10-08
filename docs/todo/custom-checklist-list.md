---
status: define
created: 2026-10-08
updated: 2026-10-08
impact: high
effort: med
risk: med
depends_on: []
related:
  - docs/research/checklist-list-native-vs-custom-2026-10.md
  - docs/todo/phone-experience-review.md
  - docs/todo/device-install-and-rehearsal.md
  - docs/MVP_Test_Runbook.md
  - docs/reference/verify-harness.md
---

# Custom checklist list (replace the native SwiftUI List)

Replace the focused checklist's native `@expo/ui` SwiftUI `List` (`src/features/checklist/ChecklistList.tsx`, `ItemRow.tsx`) with a React Native list built on gesture-handler `ReanimatedSwipeable` and `react-native-reorderable-list`, so the swipe fills, row travel, separators and the Waiting pill match design canvas v13, while every behaviour the native list gives today keeps working. The native list stays selectable on the phone until Devon accepts the custom one.

## Why

- **Why it matters:** the phone review (items 1, 2, 7) found four things the native List cannot do on the iOS 27 SDK: full-colour rectangular swipe fills, a trailing swipe that moves the row only the buttons' width, separators that run under the check icon and stay visible during a swipe, and a Waiting pill that scrolls to Waiting. Evidence, sources and the file:line list of native behaviours are in [the research note](../research/checklist-list-native-vs-custom-2026-10.md).
- **Why now:** the the couple wedding is Saturday the wedding date; rehearsal on both phones is Friday by 15:00 and phone W is not installed yet, so each phase below ends in a state that can ship.
- **Settled — custom list now (Devon D5 option B, 2026-10-08)**, over a local Expo module wrapping `ScrollViewReader` (fixes only the pill; fills, travel and separators stay native).
- **Settled — libraries:** `ReanimatedSwipeable` from `react-native-gesture-handler` (stay on 2.x, because the open issues are on v3) plus `react-native-reorderable-list` 0.18.1 (published 2026-07-12, clears `min-release-age=7`), the pairing robertying/learnX ships. Code reading found no blocker: reorderable-list is pure JS (no `ios/` in the repo, peers gesture-handler >=2.12 and Reanimated >=3.12); `ReanimatedSwipeable` 2.32 exposes `renderLeftActions/renderRightActions(progress, translation, methods)`, `overshootLeft/Right`, `left/rightThreshold`, `onSwipeableWillOpen`, and `close/openLeft/openRight` (read from `node_modules/react-native-gesture-handler/lib/typescript/components/ReanimatedSwipeable/ReanimatedSwipeableProps.d.ts`). Rejected: `react-native-draggable-flatlist` (new-architecture flicker), `react-native-swipe-list-view` 4.0.0 (two weeks old, no reorder).
- **Settled — rollback is a device-local runtime toggle, not a build flag:** an Event-screen row "Checklist list: Custom / Native" stored under its own kv key. Because a build flag needs the Mac, USB and ~2 min per phone to flip, while the toggle lets Devon compare both lists on the phone and flip back in two taps on the day with no laptop. It stays in 1.0.0 as the wedding-day escape hatch; deleting the native path is after-the-wedding work.
- **Settled — Waiting rows render in the list footer, not as reorderable data:** the `ReorderableList` `data` is only the visible active rows, and the Waiting header plus Waiting rows are its `ListFooterComponent`. Because a drag then cannot reach Waiting by construction (no clamping of drop indices past a header row), `onReorder` indices map straight onto the active section. The Waiting header's content y is `contentHeight − footerHeight` (`onContentSizeChange` plus the footer's own `onLayout` height), because an element inside `ListFooterComponent` reports `onLayout` y relative to its wrapper cell, so it reads 0. Footer rows are not virtualized, which is fine at this app's list sizes. Rejected: one flattened `data` array with a header row (needs drop clamping and index translation around the header).
- **Settled — VoiceOver actions become RN `accessibilityActions` on the row**, not extra swipe buttons. Because VoiceOver cannot swipe-reveal a custom drawer, the row's custom actions (Later or Restore, Edit, Delete, and Move up / Move down on active rows) are what the rotor offers; the visible drawer keeps only Later/Restore and Edit + Delete.
- **Settled — versioning (Devon 2026-10-08):** `expo.version` is the visible counter. Build N reads 0.0.N, so build 2 (shown as "1.0.0 (2)") counts as 0.0.2, the first custom-list build is 0.0.3 and later fix builds bump the patch (0.0.4, …), and Friday's rehearsal build is 1.0.0. `ios.buildNumber` stays in `app.json` and keeps rising by one per phone build (3 for 0.0.3), but the Event label stops showing it: `app/event.tsx:99` passes only the version, so the existing `appBuildLabel(version, undefined)` branch renders "0.0.3" with no suffix (`src/features/event/eventModel.ts:80`). Because removing it would drop `CFBundleVersion` from 2 to 1 on top of the 1.0.0 → 0.0.3 version step-down on phone D; a rising build number keeps one of the two install-order signals monotonic at no cost. The Event row keeps its "App build" label.
- **Settled — no cold-start scroll restore (review item 3, Keep):** the custom list does not restore `checklistAnchorItemId`; lock/unlock and tab switches keep the place because the list stays mounted.

## Target look (canvas v13, `project/Checklist.dc.html`, read 2026-10-08)

- Row: min height 64, padding 10/16/10/20, 14 gap, 30 pt status ring, 22 pt who-disc, background `bg`; the row content translates, the row container does not.
- Separator: a 1 px bottom border on the row container, full width from x = 0 (so it runs under the check icon) and outside the translating content (so it stays visible during a swipe). The canvas uses `#1E1E1E`; use the `hairline` token and leave the exact colour to the colour pass (review item 15).
- Leading fill (swipe right): 140 pt rectangle, `later` fill (`#8DB8F2` dark) with dark ink (`#0B1A2E`), clock icon plus "Later" (or "Restore" on a Waiting row) in a row, 15/700, left-aligned with 20 pt padding.
- Trailing fills (swipe left): 152 pt, two 76 pt columns, Edit (`line` `#3A3A3A`, `text` ink) then Delete outermost (`danger` `#FF7A6B`, ink `#1A0603`), icon over a 13 pt label. The row moves exactly 152 pt when open.
- Waiting header: padding 18/20/8, clock 16 pt, "WAITING · N" 13/700 uppercase, 0.6 letter spacing, `later` colour, separator below.
- Light mode: the canvas is dark only. Add ink tokens (`laterInk`, `dangerInk`, `editFill`, `editInk`) to `src/ui/theme.ts`, using white ink on the light `later` (`#2459A8`) and `danger` (`#B3261E`) fills and today's `editTint` rule for Edit (`ItemRow.tsx:110-111`); check 4.5:1 contrast for each pair.

## Must keep working (from the research note's list)

- Tap to check (whole row, light haptic); a tap on an open row closes it instead of toggling, and the tap iOS emits at the end of a swipe is ignored (learnX's 500 ms guard in `src/components/CardWrapper.tsx`).
- Leading swipe: partial reveals the Later / Restore fill as a button; a full swipe executes it (light haptic on Later, as `checklist.tsx:118-121`). Trailing swipe: Edit and Delete, never a full-swipe delete.
- Long-press drag reorder in the active section only, with a lift haptic; Waiting rows never drag; Hide done keeps the D11 mapping (`checklistActions.ts:31-58`).
- One open row at a time; scrolling, a drag, a list switch or Hide done closes an open row.
- VoiceOver: one combined element per row, button role, `rowAccessibilityLabel`, `testID` `row-<id>`, custom actions Later/Restore, Edit, Delete, Move up, Move down (active rows; existing `moveStep`). The drawers are hidden from accessibility while closed.
- Waiting header id `waiting-header`; the pill shows while it is off screen and now scrolls to it (reduce motion: jump without animation).
- Empty states (`list-empty` copy), toasts and Undo unchanged, since all writes still go through the screen's handlers.

## Open risk: long-press drag and swipe on the same row

learnX never lets them share a gesture: it has a separate reorder mode and starts the drag from `onLongPress` only in that mode, with the list's pan at `activateAfterLongPress(520)`. Here a resting finger must either start a drag (after the long press) or a swipe (horizontal movement first), on the same row. Unknowns: whether the swipeable's horizontal pan activates during a slightly wobbly long press, whether the reorderable list's pan wins once the long press fires, and whether a drag right after a Restore (a mid-list insert) lands correctly (reorderable-list issue #66). Phase 0 settles this in the simulator before anything else is built on it.

**Fallback if the spike fails:** a reorder mode, reusing the existing `REORDER_FALLBACK` Reorder / Done button in `ListMetaHeader.tsx:12,32` (turned on). In reorder mode every row's swipe is disabled (`enabled={false}`), a grip icon shows at the trailing edge, and a long press starts the drag; out of reorder mode, long press does nothing and swipes work. VoiceOver Move up / Move down work in both modes. The canvas edit sheet's "Reorder by holding a row" hint would then read "Tap Reorder, then hold a row".

## Status

| Phase | What ships | Deadline |
|---|---|---|
| 0 Wiring and gesture spike | No visible change (toggle defaults to Native) | |
| 1 Custom list behind the toggle | 0.0.3 on phone D and phone W's first install | |
| 2 Phone acceptance and fixes | 0.0.x fix builds; default flips to Custom on acceptance | |
| 3 Rehearsal build | 1.0.0 on both phones | Fri by 13:00, rehearsal by 15:00 |

## Plan

Each phase: tests first (Jest, relative imports), then the code; `npm run lint`, `npm run typecheck` (tsc for app and `server/`) and `npm test` exit 0; then a Release build in the iOS 27 simulator through the harness (`scripts/verify/mac.sh`, driven from buildhost, so the commit is pulled there first) with the named Maestro flow passing and its screenshots read. Push at the phase boundary after review (AGENTS.md, Devon D1).

### Phase 0: Wiring and gesture spike

- [ ] 0.1 Install `react-native-reorderable-list@0.18.1` (exact, `npm install`, under `.npmrc` `min-release-age=7`). Wrap the root in `GestureHandlerRootView` (`style={{ flex: 1 }}`) in `app/_layout.tsx`. No `babel.config.js`: `babel-preset-expo` 57.0.14 adds `react-native-worklets/plugin` automatically when the package resolves (`node_modules/babel-preset-expo/build/configs/expo.js:96-101`). Native side: `RNGestureHandler` 2.32.0, `RNReanimated` 4.5.1 and `RNWorklets` are already in `ios/Podfile.lock` (autolinked, checked 2026-10-08), and reorderable-list has no native code, so the change is JS plus a `package.json` change (prebuild `--clean` per runbook Part 5, no new pods).
- [ ] 0.2 Jest setup: add `react-native-gesture-handler/jestSetup.js` to `setupFiles` and Reanimated's test setup (`react-native-reanimated/mock`, `react-native-worklets` mock) to the `jest` block in `package.json`; `npm test` must stay green with no test changes.
- [ ] 0.3 Spike list `src/features/checklist/CustomChecklistList.tsx` (first cut), rendered only when the toggle (1.1) or a dev constant says Custom: `ReorderableList` of active rows with a long-press drag (`useReorderableDrag` from the row's `onLongPress`, delay 400–520 ms, list pan configured through `panGesture`), each row a `ReanimatedSwipeable` with plain coloured drawers.
- [ ] 0.4 Spike flow `.maestro/custom-list-spike.yaml` on list C, pass criteria: tap toggles; swipe right reveals Later and a long swipe executes it; swipe left reveals two buttons and a full left swipe deletes nothing; a 6000 ms coordinate drag (as `c3-p8-checklist.yaml` 13–14) reorders and fires "Moved C7"; a drag right after a Later + Restore lands where dropped (issue #66); a full swipe right executes Later (and Restore on a Waiting row) exactly once with one haptic, while a swipe that crosses the full threshold and comes back before release only opens the drawer; a long press with a 10 pt sideways wobble then a vertical drag reorders without opening the drawer. Record the result here.
- [ ] 0.45 Because 0.1 wraps the whole app in `GestureHandlerRootView`, re-run the full existing suite (`c1-tabs`, `c3-p7-poses`, `c3-p8-checklist`, `c45-event`) with the toggle on Native, so the native list's swipes and drag and the pose viewer still pass before anything builds on the wiring.
- [ ] 0.5 Decide: all pass → long press drags with swipes always on. Any drag/swipe criterion fails after one tuning round → the reorder-mode fallback above. The knobs that exist: `dragOffsetFromLeftEdge` / `dragOffsetFromRightEdge` and the gesture relations `simultaneousWithExternalGesture` / `requireExternalGestureToFail` / `blocksExternalGesture` on `ReanimatedSwipeable` 2.32 (it has no `activeOffsetX` or `failOffsetY`), reorderable-list's `panGesture` (its `panActivateAfterLongPress` is deprecated in 0.18.1), and the long-press delay, and say so to Devon before Phase 1. #66 reproduces → re-key the `ReorderableList` on each insert into the active section (costs the scroll position only on Restore and Undo-of-delete) and note it.

### Phase 1: Custom list behind the toggle (ship 0.0.3)

- [ ] 1.1 Toggle: tests for a `checklistListMode` read/write (kv key `app:checklistList`, values `custom` / `native`, default `native` until 2.3) and an Event-screen row "Checklist list" with a two-segment control, testIDs `checklist-list-native` / `checklist-list-custom`. Kept out of `UiState` because `isUiState` (`src/storage/docsStore.ts:113-130`) rejects a stored object missing a new field, which would reset focus and filters on upgrade. A failed kv read falls back to Native with a `console.warn`, like the active-event write in `app/_layout.tsx`.
- [ ] 1.2 Pure logic first, with tests in `checklistActions.test.ts`: `mapReorder(list, visibleIds, from, to)` (reorderable-list reports the final index, so it calls `mapMove` with `destination = to > from ? to + 1 : to`; same Hide done cases as `mapMove`); `swipeOutcome(translation, rowWidth)` → `none | open | full` for the leading edge (full past max(0.5 × width, 200) pt; trailing never `full`), evaluated on the swipe's `translation` shared value at release, because `ReanimatedSwipeable`'s release snaps to the drawer width and its open callbacks carry only a direction (`ReanimatedSwipeable.tsx` `handleRelease`); the mechanism is proven in spike 0.4; `rowAccessibilityActions(section)`; `waitingHeaderVisible(scrollY, viewportH, headerY, headerH)` (true while any part of the header is inside the viewport, so the pill hides on the way down and returns once the header scrolls out above).
- [ ] 1.3 Screen tests: a `__fixtures__/reorderableMock.tsx` (FlatList stand-in that renders `data` plus the footer and exposes `onReorder` as an event) and a `ReanimatedSwipeable` stand-in that renders both drawers, in the style of `__fixtures__/swiftUiMock.tsx`. A copy of the focused-list cases in `checklistScreen.test.tsx` runs with the toggle on Custom: tap, Later, Restore, Edit, Delete + Undo, reorder under Hide done, VoiceOver actions by `fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName } })`, pill press calls `scrollToOffset` with `contentHeight − footerHeight` (no animation under Reduce Motion), Waiting rows have no drag, and an open row closes on scroll, drag start, list switch and Hide done.
- [ ] 1.4 Build `CustomChecklistList.tsx` and `CustomItemRow.tsx` to the target look: drawers as an `Animated.View` translated by `translation` (learnX `SwipeActions`), widths 140 and 152, `overshootLeft` on for the full swipe and `overshootRight` off; full swipe calls `handlers.onLater` / `onRestore` then `close()`; light haptic when the leading swipe crosses the full threshold; lift haptic from `onDragStart` via `scheduleOnRN`. Shared values use `.get()` / `.set()`, because the React Compiler (`app.json` `reactCompiler: true`) flags `.value` reads in render. Same `ChecklistListHandle` (`jumpToWaiting`) and props as `ChecklistList`, so `app/(tabs)/checklist.tsx:222-233` picks one or the other by the toggle; `storedAnchorId` is ignored and `onWaitingHeaderVisible` is fed from an animated scroll handler that crosses to JS only when the boolean changes.
- [ ] 1.5 Theme: add `laterInk`, `dangerInk`, `editFill`, `editInk` to both token sets in `src/ui/theme.ts`, with a test that each fill/ink pair reaches 4.5:1.
- [ ] 1.6 Versioning: `app.json` `expo.version` 0.0.3 and `ios.buildNumber` 3; `app/event.tsx:99` stops passing the build number; `eventModel.test.ts` and `EventScreen.test.tsx` cover the suffix-free label; `.maestro/c45-event.yaml:38` asserts `"0.0.3"`. AGENTS.md "Git" rule becomes "Every phone build bumps the patch of `expo.version` (Friday's is 1.0.0) and `ios.buildNumber` by one in `app.json`, so both phones show the same App build"; runbook Part 2 step 8 expects "App build 0.0.3" and Part 5 says each fix build bumps the patch version.
- [ ] 1.7 Maestro: new `.maestro/custom-list.yaml`, adapted from `c3-p8-checklist.yaml` steps 2–14 after `tapOn: {id: checklist-list-custom}` on the Event screen: rows by the same `row-<id>` ids; the step 5–6 "full swipe, else tap Later" fallback stays; step 7 asserts the pill tap brings `waiting-header` on screen with no manual scroll; step 8 adds a screenshot check that the row moved only the drawer width (C4-style, compare with canvas); drag coordinates recalibrated from a hierarchy dump. `c3-p8-checklist.yaml` gains a first step that selects Native on the Event screen, and `custom-list.yaml` selects Custom, so neither depends on the default (which flips in 2.3) or on flow order, and each starts from `reset-app` state; `c45-event.yaml` covers the toggle row. `c3-p8-spike.yaml` and `hello-drag.yaml` are historical native probes and stay untouched.
- [ ] 1.75 Storage-banner preview (Devon D6, 2026-10-08): an Event-screen developer row "Preview storage banner" that forces `ErrorBanner` visible on all four screens until switched off, in memory only (never persisted, so a restart always clears it), with a test that the banner renders while it is on and `useStorageHealth()` stays untouched. Because the real trigger (a failed local kv write, `src/storage/kv.ts:109`) is exceptionally unlikely on a phone, and airplane mode does not exercise it, so this is the only way to see the banner before the wedding.
- [ ] 1.8 Ship 0.0.3: gates green, both flows pass, push; Devon installs on phone D (runbook Part 5) and phone W's first install is 0.0.3 (runbook Part 2), which also tests the 1.0.0 → 0.0.3 version step-down on phone D (USB development installs do not enforce version order; confirm the app opens with its data and shows "App build 0.0.3").

### Phase 2: Phone acceptance

- [ ] 2.1 On phone D with the toggle on Custom, Devon re-runs review items 1, 2, 7, 8, 9 and 10 (runbook Part 3) plus: separators under the check icon during a swipe, row travel equals the buttons, pill scrolls to Waiting, drag in light and dark mode.
- [ ] 2.2 Each finding: a test plus a fix, shipped as 0.0.x to both phones.
- [ ] 2.3 Devon accepts → the default flips to Custom (new installs and phones that never touched the toggle; a stored choice is kept). Devon rejects → the default stays Native and the gaps go to the after-the-wedding todo.

### Phase 3: Rehearsal build (1.0.0)

- [ ] 3.1 Friday by 13:00: `expo.version` 1.0.0 (and the next `ios.buildNumber`), `c45-event.yaml` and runbook Part 2 updated to expect "1.0.0", gates and both Maestro flows green, push; both phones installed and showing "App build 1.0.0" and the accepted list mode, in time for the 15:00 rehearsal (runbook Part 4). If acceptance has not happened by 12:00, 1.0.0 ships with Native as the default and Custom one toggle away; if Phase 1 itself has not passed its gates and flows by then, 1.0.0 is cut from the last commit that did, with Native only.
- [ ] 3.2 Update the design rules in `wedding-shot-companion-plan.md` (Row gestures, Native list look, Waiting pill) and the cut line's reorder note to the shipped behaviour; mark review items 1, 2 and 7 in `phone-experience-review.md`; add "remove the native list path and the toggle" and "virtualize Waiting rows if long Waiting lists stutter" to `after-the-wedding.md`.
