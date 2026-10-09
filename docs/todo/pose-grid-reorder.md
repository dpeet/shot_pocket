---
status: define
created: 2026-10-09
updated: 2026-10-09
impact: med
effort: med
risk: med
depends_on: []
related:
  - docs/todo/phone-experience-review.md
  - docs/todo/custom-checklist-list.md
  - docs/research/design-audit-2026-10-09.md
  - docs/reference/verify-harness.md
---

# Pose grid reorder (long-press drag, per phone)

Long-press a pose tile on the Poses grid and drag it to a new place; the order is kept on this phone only (not synced) and drives the grid, the viewer's paging and the "Pose N" VoiceOver labels. Built on `react-native-sortables` 1.10.1 `Sortable.Grid` behind an Experimental switch on the Event screen, default off, with VoiceOver Move earlier / Move later actions and a Reset row.

## Why

- **Why it matters:** the pack order is the order the poses were shot or exported, not the order Devon wants to work through them on the day; dragging the ones he plans to use to the top makes the grid a run sheet (`phone-experience-review.md` item 24).
- **Why now:** Devon, 2026-10-09: build it now. The wedding is the wedding date, so the drag path ships behind a switch that defaults off and the existing `FlatList` grid stays the default path untouched.
- **Settled — per phone, not synced (Devon 2026-10-09).** Each photographer keeps their own run order; syncing would need a CRDT list type the relay does not have.
- **Settled — library `react-native-sortables` 1.10.1 `Sortable.Grid`,** because it is the only maintained grid sorter with Reanimated 4.5 / worklets 0.10 support (1.10.0, PR #566), it is pure JS (no pods, verified from the tarball: no podspec or native sources) and Uniswap ships it in a 2-column grid (`apps/mobile/src/components/explore/FavoriteTokensGrid.tsx`). Rejected: `react-native-reorderable-list` (hard-codes `numColumns={1}`, `ReorderableListCore.tsx:1156`); `react-native-reanimated-dnd` 2.0.0 (open drop-drift bug #86 in long grids, no drag-delay prop #91); a hand-rolled Reanimated grid (~150 lines of new gesture code, porting Candillon's Chrome demo off removed APIs, a day before the wedding).
- **Settled — the order lives in its own kv key `app:poseOrder` (JSON array of pose ids), not in `UiState`,** because `isUiState` (`src/storage/docsStore.ts:113-129`) rejects a stored object missing a new field and would reset tab, filters, `viewerPoseId` and `shuffleSeed` on upgrade; and global rather than per event, because the pose pool (`poses:doc:v1`) and the pack are app-wide. Pattern: `createDeviceChoiceStore` (`src/storage/checklistListMode.ts`).
- **Settled — the custom order is a base order inside `projectPoses`, applied before filter and shuffle,** so the grid, both viewer projections (`app/pose/[id].tsx` snapshot and D4 fallback), `allUsed` and `tileAccessibilityLabel` agree without per-caller code. The parameter is required, not optional, so a caller cannot silently fall back to manifest order.
- **Settled — a drag in a filtered or Hide-used view keeps hidden poses in their slots ("slot fill"):** the visible poses occupy the same set of positions in the full order, refilled in the new visible sequence, so the result is exactly what the grid shows. Uniswap's `buildFullOrder` appends hidden items to the end instead, which would scatter a filtered drag across the whole pack. Rejected for now: blocking drag while filtered (see D2).
- **Settled — reanimated stays 4.5.1,** because Expo SDK 57's `bundledNativeModules.json` pins exactly 4.5.1 and 4.5.3 (the fix for sortables #592 on Android) is native and untested with SDK 57. Unpin trigger: Expo SDK 57 bundles ≥ 4.5.3, or SDK 58.
- **Settled — gesture-handler stays 2.32:** sortables #349 (drag stuck after a screen detach/re-attach) is fixed only on gesture-handler v3 (PR #573). Mitigation instead: the grid remounts on screen focus and on `AppState` active (the reporter's proven workaround), which also covers the unmerged #592 / PR #593 overlap-after-background on the sortables side.

## Open decisions (Devon) — built with the stated default, each a small change

- **D1 Shuffle and a custom order.** Default (built): a drag while shuffled keeps what the grid shows (slot fill over the shuffled view), saves it as the custom order and turns shuffle off (seed 0), so the grid does not jump after the drop; the Shuffle button then shows unselected. Options: (a) default; (b) shuffle stays on top of the custom order and drag is disabled while shuffled — but v1 has no un-shuffle, so only Reset pose order (D3) would bring drag back; (c) drag reorders the custom order underneath while the shuffled view stays (the drop would appear to undo itself).
- **D2 Drag in a filtered view.** Default (built): allowed, slot fill (hidden poses keep their places). Options: (a) default; (b) drag only with All / All and Hide used off, like Reminders' smart lists.
- **D3 Reset placement.** Default (built): a "Reset pose order to original" row in the Event screen's Reset card (confirm + Undo toast, like Clear used poses); it clears the custom order and the shuffle. Options: (a) default; (b) also a long-press menu item on the Shuffle button; (c) Poses screen header menu.
- **D4 Lifted tile look.** Default (built): scale 1.06, the library's shadow (opacity 0.2), other tiles stay at full opacity (because 0.45 opacity already means "used" on this grid), medium haptic on lift, 400 ms hold (same as the checklist). Options: library default (scale 1.1, others dimmed to 0.5) or a gold 2 pt ring on the lifted tile. Screenshots from Phase 3 go with this question (visual-question rule).
- **D5 Switch default.** Default (built): "Drag to reorder poses" in Experimental, off. Turning it on per phone after Devon tries it; the saved order shows either way (the switch only gates dragging), so turning it off never loses the order.

## Status

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Order domain and stores (tests first) | Pending |
| 2 | Grid, screen, viewer and Event wiring | Pending |
| 3 | Simulator spike, flows, screenshots | Pending |

## Design

- **Mapping (pure, `src/domain/poseOrder.ts`):**
  - `orderedIds(manifestIds, stored)`: stored ids that are still in the pack, in stored order, then pack ids not in `stored` in manifest order (a rebuilt pack appends new poses at the end and drops removed ones). Duplicates in `stored` count once.
  - `slotFill(fullIds, visibleIds, newVisibleIds)`: positions of `visibleIds` inside `fullIds` are refilled with `newVisibleIds` in order; returns a new full order. Throws on a mismatched set (a bug, surfaced by tests).
  - `moveVisible(fullIds, visibleIds, from, to)`: `newVisible` = `visibleIds` with one move, then `slotFill`. Out-of-range or `from === to` → `null` (no write).
  - `stepVisible(fullIds, visibleIds, id, 'earlier' | 'later')`: one slot through the visible ids for VoiceOver; either end → `null`.
- **`projectPoses(manifest, tags, posesDoc, used, filter, shuffleSeed, order)`** sorts `manifest.images` by `orderedIds(…, order)` before filtering.
- **Stores:** `src/storage/poseOrderStore.ts` (`app:poseOrder`, `string[]`, fallback `[]`; a stored value that is not a JSON array of strings reads as `[]` with a `console.warn`, so a corrupt key never blocks the grid) and `src/storage/poseDragMode.ts` (`app:poseDrag`, boolean, fallback `false`). Template `src/storage/checklistListMode.ts`.
- **Grid:** `src/features/poses/PoseTile.tsx` holds the tile visuals now inside `PoseGrid.tsx` (image, strip, used badge), shared by `PoseGrid` (unchanged `FlatList` path) and the new `SortablePoseGrid.tsx`: an `Animated.ScrollView` (`useAnimatedRef`, passed as `scrollableRef` for auto-scroll) holding `Sortable.Grid` with `columns={3}`, `rowGap`/`columnGap` 6, the same 12 pt gutter and bottom padding, `keyExtractor` = pose id, `dragActivationDelay` 400, `dragActivationFailOffset` 10 (the checklist's 10 pt drift rule), `activeItemScale` 1.06, `inactiveItemOpacity` 1, `itemEntering`/`itemExiting` null (the FlatList had none and remounts must not animate), `hapticsEnabled` false with `mediumHaptic()` from `onDragStart`. A tile is `Sortable.Touchable` `onTap` (opens the viewer) rather than RN `Pressable`, because sortables #306 lost `onPress` after drags with `Pressable` and a GH `Tap` fails after its 500 ms default so a hold never opens the viewer. Its view carries `accessible`, `accessibilityRole="button"`, the existing label, `onAccessibilityTap` (opens) and `accessibilityActions` Move earlier / Move later.
- **Commit:** the screen writes the new order from `onActiveItemDropped` (not `onDragEnd`), because Uniswap found that changing `data` before the dropped item settles can leave Fabric unable to reorder again. `fromIndex === toIndex` writes nothing. A write shows "Pose moved" with Undo (restores the previous order and seed). VoiceOver steps announce "Moved to N of M" via `AccessibilityInfo.announceForAccessibility`.
- **Remount mitigation:** `SortablePoseGrid` takes a `generation` key; the screen bumps it on focus (`useFocusEffect`) and on `AppState` `active`. The `ScrollView` is outside the key so the scroll offset survives.

## Plan

### Phase 1: Order domain and stores (tests first)

- [ ] 1.1 `src/domain/__tests__/poseOrder.test.ts` then `src/domain/poseOrder.ts`: `orderedIds` (empty stored, unknown ids dropped, new pack ids appended in manifest order, duplicates once), `slotFill` (unfiltered = plain move; filtered keeps hidden slots; shuffled view; mismatch throws), `moveVisible` (first→last, last→first, same index null, out of range null), `stepVisible` (ends null, filtered neighbours). A fast-check property: `moveVisible` output is a permutation of the input and `filter(output)` equals the new visible order.
- [ ] 1.2 `projectPoses` gains the required `order` argument; update `src/domain/__tests__/poses.test.ts` (custom order then filter then shuffle), `convergence.properties.test.ts`, `posesModel.test.ts` and the four app call sites (`app/(tabs)/poses.tsx` ×2, `app/pose/[id].tsx` ×2).
- [ ] 1.3 `src/storage/__tests__/poseOrderStore.test.ts` + `poseOrderStore.ts`; `poseDragMode.ts` with its test (memory kv, `failNext` read/write cases, corrupt JSON → `[]` plus warn).
- [ ] 1.4 Gates: `npm run lint`, `npm run typecheck`, `npm test` exit 0.

### Phase 2: Grid, screen, viewer and Event wiring

- [ ] 2.1 `npm install react-native-sortables@1.10.1 --save-exact` (clears `min-release-age=7`; published 2026-09-26). Jest: `src/features/poses/__fixtures__/sortablesMock.tsx` (renders `data` through `renderItem`, `Sortable.Touchable` as a `View` that fires `onTap` on press, exposes `onActiveItemDropped`/`onDragStart` as events on `testID="sortable-pose-grid"`), template `src/features/checklist/__fixtures__/reorderableMock.tsx`.
- [ ] 2.2 Extract `PoseTile.tsx` from `PoseGrid.tsx` (no visual change; `posesScreen.test.tsx` stays green).
- [ ] 2.3 `posesModel.ts`: `tileAccessibilityActions()` (`moveEarlier` "Move earlier", `moveLater` "Move later"), `movedAnnouncement(position, count)`; tests.
- [ ] 2.4 `SortablePoseGrid.tsx` as in Design; `app/(tabs)/poses.tsx` reads `usePoseOrder()` and `usePoseDragMode()`, passes `order` to both projections, renders `SortablePoseGrid` when the switch is on, else `PoseGrid` (both get the a11y move actions, so VoiceOver can reorder with the switch off too — the switch gates only the drag gesture), handles drop / step (D1 seed→0, Undo toast), and bumps `generation` on focus and `AppState` active.
- [ ] 2.5 Viewer `app/pose/[id].tsx` passes the stored order to both projections (snapshot and fallback), so paging follows the custom order.
- [ ] 2.6 Event screen: Experimental `SwitchRow` "Drag to reorder poses" (`setting-pose-drag`); Reset card row "Reset pose order to original" (`btn-reset-pose-order`) with `confirm` + Undo toast, clearing the order and the seed; "No custom pose order" toast when there is nothing to reset. Update the section-order and row tests in `EventScreen.test.tsx`.
- [ ] 2.7 Screen tests in `posesScreen.test.tsx` / new `poseReorder.test.tsx` with the sortables mock: switch off renders `pose-grid`, on renders `sortable-pose-grid`; a drop reorders the tiles and the "Pose N" labels; a drop under a moment filter keeps hidden poses in place (check via unfiltered order); a drop while shuffled clears the seed and keeps the shown order; Undo restores order and seed; same-index drop writes nothing; Move earlier / Move later actions on both grids, ends do nothing; the viewer opened after a reorder pages in the custom order ("1 / 4" on the moved pose); Reset clears order and seed, Undo restores.
- [ ] 2.8 Gates exit 0 (lint, typecheck, test).

### Phase 3: Simulator spike, flows, screenshots

Simulator "iPhone 18 Pro (reorder)" (UDID 427C8AC1-DDE8-4585-8279-48C9D48A407D, iOS 27.0), harness from buildhost worktree `/srv/apps/git/shot_pocket_reorder` with `SIM_DEVICE="iPhone 18 Pro (reorder)" APP_SUBDIR=reorder`.

- [ ] 3.1 Release build; spike by hand (simulator `touch_path`) with the switch on: tap opens the viewer; a 400 ms hold then drag reorders and lifts with the D4 look; a hold with no move then release neither opens the viewer nor moves; a quick vertical swipe scrolls; drag works after a tab switch and back, after opening and closing the viewer, and after Home + relaunch from the background (#349/#592 paths); auto-scroll when dragging to the bottom edge. Record each result here. Any failure after one tuning round (delay, fail offset, remount key) → fall back to an explicit Reorder mode (Uniswap's pattern: a Reorder / Done button on the Poses header, `sortEnabled` only in that mode, taps open the viewer only outside it) and say so.
- [ ] 3.2 `.maestro/pose-reorder.yaml`: switch on via `subflows/toggle-setting.yaml` (`SETTING: setting-pose-drag`), drag tile 1 to the third slot (slow coordinate swipe; recalibrate from a hierarchy dump), assert the moved tile's label is "Pose 3, …", open it and assert "3 / 33", filter by a moment and drag, clear the filter and check a hidden pose did not move, Shuffle then drag clears the Shuffle selected state, Reset pose order on the Event screen restores the first tile, screenshots of the lifted tile in light and dark for D4.
- [ ] 3.3 Run `c3-p7-poses` (switch off path) and `pose-reorder` on each change; the full suite once at the end (D11).
- [ ] 3.4 Screenshots to the scratchpad `reorder/` folder with one rsync; D1–D5 go to Devon with them.

## Risks

- sortables #349 on gesture-handler 2.x (stuck drag after a detach) and #592 (overlap after a long background, PR #593 unmerged): mitigated by the remount key and checked in 3.1; the switch defaults off, so the wedding-day default path is the unchanged `FlatList`.
- Not virtualized (#543): 33 thumbnails mount at once when the switch is on; measured in 3.1 by eye (tab switch lag), acceptable for this pack size.
- A drag committed mid-settle (#565, Uniswap's comment): commit only in `onActiveItemDropped`, never change `data` during a drag.
