---
status: develop
created: 2026-10-09
updated: 2026-10-09
impact: high
effort: high
risk: med
depends_on: []
related:
  - docs/research/design-audit-2026-10-09.md
  - docs/todo/pose-grid-reorder.md
  - docs/todo/phone-experience-review.md
---

# Design pass (elevation, shared components, polish)

Apply Devon's picks from the 2026-10-09 design audit across the whole app: the warm elevation scale, per-scheme floating shadows, a slimmer grabber and segmented controls, a scrim-captioned pose grid, the contrast fixes, and one shared component set with pressed states, so every screen speaks the same design language.

## Why

- **Why it matters:** the audit (and Codex and Gemini independently) found surfaces that don't separate (step contrast ~1.05–1.14), invisible dark-mode shadows, a 44 pt grabber row for a 5 pt pill, cramped segmented controls, truncating grid captions, two contrast failures, near-duplicate components and almost no pressed feedback. Evidence, measurements and token values: [the audit](../research/design-audit-2026-10-09.md).
- **Settled — canvas picks (Devon, 2026-10-09, canvas v14 "Design pass options"):** E1 warm 5-level elevation scale; F1 per-scheme floating shadows with a dark top rim; G1 24 pt grabber row with an overlapping 44 pt touch area; S1 slimmer segmented control (32 pt segment, 36 pt track, 56 pt row); P1 gradient scrim with a one-line moment caption, keeping 3:4 (over P2's 2:3, because several of the photos are landscape); H0 baseline heading (over centred); T1 light gold text uses `accentText`; R1 light idle ring #8D8980.
- **Settled — non-visual items (Devon, 2026-10-09):** DP2 dark `textMuted` → #BDB8AE; DP8 the shared component set ("absolutely"); DP10 pressed states; DP11 consistent gutters; DP12 spike the native Liquid Glass tab bar; DP13 header controls alignment (direction shown to Devon as before/after screenshots, because the measurement says down while optical cap alignment may say otherwise); DP14 velocity-matched panel spring; DP16 keep both checklist renderers through the wedding weekend, choose one after.
- **Settled — D18:** unmarking a used pose from the viewer stays in the viewer; only marking used returns to the grid with Undo.
- **Settled — order (orchestrator's call, Devon delegated it):** tokens first (smallest, unblocks everything), then the shared components with pressed states built in (so E1/F1/S1 land once, not per file), then layout polish; the panel work runs in parallel on its own files; the grid caption waits for the pose-reorder branch to merge, because that branch extracts `PoseTile.tsx` from `PoseGrid.tsx`; the native-tabs spike comes last because it replaces the navigation shell.

## Status

| Batch | Scope | Runs |
|---|---|---|
| 1 Tokens | E1 scale + shadow tokens, DP2, T1, R1 | first |
| 2 Components | DP8 set with DP10 pressed states; S1 inside `Segmented`, F1 inside `Floating`, E1 gear inside `IconCircleButton` | after 1 |
| 3 Polish | DP11 gutters, DP13 header (before/after shots), D18 | after 2 |
| 4 Panel | G1 grabber + one grabber spec, DP14 spring | parallel with 1–3 (`src/ui/FilterPanel*` only) |
| 5 Grid | P1 scrim caption, outline, 8 pt gap, 16 pt gutter | after pose-reorder merges |
| 6 Tabs spike | DP12 native tabs, in a throwaway worktree | last |

## Plan

Every batch: tests first, gates `npm run lint`, `npm run typecheck`, `npm test` exit 0 (exit codes captured), only the Maestro flows covering what changed (AGENTS.md D11), screenshots dark and light brought back with one rsync, and the canvas updated to the shipped look at the end.

### Batch 1: Tokens
- [x] 1.1 `src/ui/theme.ts`: E1 levels (L0–L3, fill, line per the audit's table, both schemes), shadow tokens per level and scheme (multi-layer `boxShadow` strings; verify RN 0.86 renders them on iOS, fall back to `shadow*` props if not), DP2 dark `textMuted` #BDB8AE, R1 light `ringIdle` #8D8980; contrast tests for every new text/surface pair (WCAG and the APCA floors in the audit). New token names `chrome` (L2), `floating` (L3), `fill`, `circle`, `shadowSurface/Chrome/Floating/Fab`. Deviation: the audit gives no hairline, so dark `#2B2926` and light `#DDDBD6` are warm siblings of the old values. APCA is computed in the test (APCA-W3 0.98G), matching the audit's numbers.
- [x] 1.2 T1: `ListMetaHeader.tsx:37` and `OverviewCards.tsx:16,32` use `t.accentText` for text (fills stay `t.accent`).
- [x] 1.3 Map existing token names (`bg`, `surface`, `raised`, `line`, `hairline`) onto the new levels without breaking consumers; record the mapping in theme.ts comments.

### Batch 2: Shared components (DP8 + DP10)
Built (2026-10-09): `Press` (every pressable; 100 ms ease-out, surface to `fill`/`line`, gold 0.85, text buttons 0.6, opacity-only under Reduce Motion), `Segmented` (+ tall), `Chip`, `PillButton`, `IconCircleButton`, `TextButton`, `Card`/`CardRow`/`CardSwitchRow`/`CardButtonRow`, `SectionLabel`, `Floating` (toast; pressable floating objects get the same stacks through `Press`'s `elevation`), `WhoDisc` (+ `whoDiscLook` for the SwiftUI twin). Deviations: the Waiting pill sits on `surface`, not L3, because its blue text is Lc 58 on L3 (the audit's own caveat); `Segmented` segments press instantly (the 32 pt pill is a child of the 44 pt target); custom checklist rows press to fill after a 90 ms `unstable_pressDelay` (so a scroll or swipe does not flash it; `delayLongPress` is 310 so the long press, which starts the drag, still fires at 400 ms). Left for Batch 4/5 owners: `FilterPanel` should use `t.chrome` plus `t.shadowChrome` (L2), and `PoseGrid` still reads `raised`. Not migrated: the Reorder button in `ListMetaHeader` (behind the off `REORDER_FALLBACK` flag), the viewer edge zones, the tab bar button (batch 6 replaces it).
- [x] 2.1 `src/ui/`: `Segmented` (S1; tall variant with a count line for the list switcher), `Chip`, `PillButton` (primary/secondary), `IconCircleButton` (E1 gear treatment), `TextButton` (accent/danger), `Card` + `CardRow` (value/switch/button/segmented), `SectionLabel`, `Floating` (F1 shadows, shared `usePresence`), `WhoDisc` tokens; each with a pressed state (surfaces → `fill` 100 ms; gold → opacity 0.85; opacity only under Reduce Motion) and tests.
- [x] 2.2 Migrate every consumer listed in the audit's "Minimal component set" table; delete the replaced local styles; keep testIDs so tests and Maestro still match.
- [x] 2.3 Pressed states on the remaining Pressables (overview cards, reset rows, toast Undo, pill, sheet buttons). Pose tiles get theirs in batch 5.

### Batch 3: Polish
Pending after batches 1-3 landed in code (2026-10-09): the simulator pass (commits are not on buildhost yet, because buildhost's checkout holds untracked copies of the panel builder's `.maestro/panel-grabber*.yaml` and the merge was blocked by the permission gate), the dark and light screenshots of every screen, and the three 3.2 header shots; the canvas update to the shipped look follows those.
- [x] 3.1 DP11: 16 pt gutters for surfaces, 20 pt only for list-row content and header text.
- [x] 3.2 (DP13: kept as-is, Devon 2026-10-09) DP13: screenshot the header as-is and with the controls nudged to the title's ink centre (down ~2.3 pt) and to its cap height, for Devon to pick; apply his pick.
- [x] 3.3 D18: unmarking from the viewer stays in the viewer (marking used still returns to the grid with Undo); update the viewer tests and `c3-p7-poses` if it asserts this.

### Batch 4: Panel
- [x] 4.1 G1: 24 pt visible grabber row; a transparent 44×160 pt Pressable absolutely positioned at `top: -20`, overlapping the list; spike in the simulator that it receives taps and drags (the earlier `hitSlop` approach did not); one grabber spec shared with `SheetFrame` (36×5, `textMuted` at 40%). Update `DEFAULT_PANEL_HEIGHT`. Done 2026-10-09: spiked in the Release build on the iOS 27.0 simulator (`.maestro/panel-grabber.yaml`): taps and drags starting in the overlap (15 pt above the panel top, over the grid) toggle the panel and do not open the tile under it. Shared spec in `src/ui/SheetFrameGrabber.tsx`; `DEFAULT_PANEL_HEIGHT` is 93.
- [x] 4.2 DP14: release settles with `Animated.spring` (no bounce, velocity from the gesture); taps keep the timing curves; Reduce Motion unchanged. Done 2026-10-09: critically damped (stiffness 300, `overshootClamping`), velocity `-vy*1000/contentHeight`; a guard stops the panel's follow-the-prop effect replacing the spring with a timing curve. The feel under a real thumb is not judged from the simulator; try it on the phone.

### Batch 5: Grid (after pose-reorder merges)
- [x] 5.1 P1 on `PoseTile`: gradient scrim (transparent → rgba(0,0,0,0.6) over the bottom 40%), one-line moment caption 12/600, hidden while a moment filter is active; hairline inset outline; gap 8, gutter 16; pressed scale 0.97 + opacity 0.9. Done 2026-10-09: `expo-linear-gradient@~57.0.0` added for the scrim. The caption is the moment alone (not the old "moment · look" strip), and the scrim goes with it, since it only carries the caption. The press look is `useTilePress` in `PoseTile.tsx` rather than `ui/Press` (which animates a background colour and has no scale), sharing `PRESS_MS`; the FlatList grid drives it from a Pressable (`PressableTile`), the sortable grid from `onTouchesDown`/`onTouchesUp`. Verified in the Release build, dark and light, with `.maestro/tile-shots.yaml` (unfiltered, used, moment filter) and `.maestro/tile-hold.yaml` (mid-press on the FlatList grid, lifted tile mid-drag on the sortable grid; shot with `simctl io screenshot`). A press shorter than the 400 ms drag lift on the sortable grid is not shot.

### Batch 6: Native tabs spike
- [x] 6.1 Spiked 2026-10-09 on branch `worktree-agent-a869863ed7af5a557` (ac89553, cd8774c; not merged): the system Liquid Glass capsule renders, but floats over the content, so the bottom panels sat underneath until each tab screen root got `paddingBottom: insets.bottom` (one line each, tested); Maestro tab taps move from `"Checklist, tab.*"` to the SF-symbol ids (~8 flows); `tabBar.test.tsx` goes away. Devon (2026-10-09): not convinced it beats today's bar — the capsule sits in its own band under the panel, so it adds chrome unless the panel also floats over scrolling content. Deferred to an after-the-wedding bottom-chrome redesign; today's bar stays. Reduce Transparency and the pose viewer were not checked.
