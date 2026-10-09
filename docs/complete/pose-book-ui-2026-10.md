---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: med
risk: low
depends_on: []
related:
  - docs/todo/wedding-shot-companion-plan.md
---

# Pose book UI (Poses tab, viewer, tag edit, shared UI base)

The Poses tab and the full-screen viewer per canvas `Main.dc.html` and `PoseViewer.dc.html`, built on the shared-state store, plus the shared UI base the other screens use (P7, `be9cb1e`). Design rules: the spec's "Design rules for code".

## Why

- **Why it mattered:** the pose book is the primary job: browse real references fast, one-handed, filter by moment and look, mark used, and fix wrong tags on the phone.
- **Settled — the viewer pages over a snapshot of the filtered ids taken when it opens**, because marking a pose used under Hide used would otherwise remove the page Devon is looking at; a cold-start reopen whose id left the filter falls back to paging in this phone's pose order (the custom order when one is saved, else pack order).
- **Settled — Shuffle is a persisted seed (`shuffleSeed`), not a one-off random order**, so the shuffled grid survives a cold start; there is no un-shuffle in v1 (per canvas).
- **Settled — the edge tap zones live inside each page**, because as overlays outside the pager they swallowed any swipe starting near an edge (found in the simulator).
- **Settled — the viewer header is the canvas's two lines** ("7 / 18" over "moment · unused") rather than the old one-line string; same text.
- **Settled — shared UI in `src/ui/` only where there are several users:** `ScreenHeader` (gear centred against the title on both tabs), `SheetFrame` (tag, item and list sheets), `UndoToast`, `theme.ts`; everything else is copy-paste until a third duplicate appears.
- **Settled — the tab bar and every screen read theme tokens**, because a hard-coded dark bar showed under a light screen in the simulator; the viewer alone stays black (photo ground).
- **Settled — relative imports only (no `@/` alias)**, because Jest has no `moduleNameMapper` for it.

## What exists

- `app/(tabs)/poses.tsx` (`screen-poses`): count line, `PoseGrid`, empty states ("No unused poses here" with "Show used"), `FilterBar`; writes `ui.tab` on focus; reopens the last viewed pose on a cold start.
- `app/pose/[id].tsx` (`screen-viewer`, registered in `app/_layout.tsx` as a `fullScreenModal`): paging `FlatList`, 72 pt edge zones, 3 pt progress bar, moment and look chips, cue, 68 pt check button with "Marked used · Undo" and a light haptic, "Edit tags".
- `src/features/poses/`: `PoseGrid.tsx` (3 columns, 3:4 tiles, moment · look strip, used tiles at 45% with a gold badge), `FilterBar.tsx` (moment and look chip rows from the vocab, Untagged only when needed, Hide used switch, Shuffle), `TagEditSheet.tsx` (moment single-select, looks up to 3, cue; writes per-field overrides with "Tags saved · Undo"), `posesModel.ts` (pure copy and chip helpers), `__fixtures__/fixturePack.ts`.
- `src/ui/theme.ts`, `src/ui/UndoToast.tsx` (5 s, a new toast replaces the old), `src/ui/ScreenHeader.tsx` (gear → `/event`), `src/ui/SheetFrame.tsx`.
- Tests under `src/features/poses/__tests__/` and `src/ui/__tests__/`; Maestro flow `.maestro/c3-p7-poses.yaml` (grid, filters, shuffle, viewer paging, used + undo, tag edit, empty state, cold-start restore).

## How to verify

- `npm test`; live: `scripts/verify/mac.sh flow .maestro/c3-p7-poses.yaml` on a Release simulator build (see `docs/reference/verify-harness.md`). It passed on 2026-10-07 with every screenshot compared against the canvas.
- Flow inputs that depend on real tags (top moment, a single-pose moment+look pair) were picked from `pack/tags.json`; re-check them with `jq` after any retag.

## Gotchas

- `ScreenHeader` adds no safe-area inset; each screen root pads `insets.top` itself.
- Screen tests render with `await renderRouter(...)` inside a `DocsProvider` memory store and `jest.mock` the pack with `fixturePack`.
