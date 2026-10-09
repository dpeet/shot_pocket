# Design audit, whole app (2026-10-09)

Full review-design audit (design-craft lens: Clarity > Efficiency > Consistency > Beauty) of Poses, the pose viewer, Checklist (custom list), Event, dark and light, on build 0.0.3 (commit 89f1819) from iPhone 18 Pro simulator screenshots plus a full code read. It answers Devon's seven concerns from his phone review the same day. Peer cross-check (Codex, Gemini) and Devon's decisions follow in their own sections when done. Measurements are from 1206×2622 screenshots (3× scale); contrast is WCAG ratio plus APCA Lc, computed.

## Scorecard

| Lens | Score | Why |
|---|---|---|
| Clarity | Adequate | Hierarchy and state encoding are strong; the gear doesn't read as a button, and gold-as-text fails in light mode. |
| Efficiency | Strong | Controls in the thumb zone, one-tap actions, Undo instead of confirms. |
| Consistency | Needs Work | 3 segmented-control implementations, 2 chip copies, 3 card treatments, gutters of 12/16/20, pressed state on only 2 of ~20 Pressables. |
| Beauty | Needs Work | Elevation is tonal only with ~1.1:1 steps; shadows invisible in dark and heavy in light; grid captions heavy and truncating. |

Contrast: fails on 2 pairs (F1, F2). Responsive: one device class, 320 pt and large Dynamic Type not tested. States: empty and error states good; pressed state missing almost everywhere.

## Findings

- **F1 (High, on sight) — gold used as text on light surfaces fails contrast.** `OverviewCards.tsx:16,32,39`, `ListMetaHeader.tsx:37` use `t.accent` (#D9B95B) for "n/m" progress and "All done": Lc 36 on white (WCAG 1.90), needs Lc 60. Fix: `t.accentText` (light #7A5F12, Lc 80; dark unchanged). Three lines.
- **F2 (High, on sight under APCA; WCAG passes) — dark `textMuted` #ABA69C is under the APCA label floor.** `theme.ts:43`, used by Event row labels, people lines, switcher counts (12 pt), meta band, inactive tab labels (11 pt): Lc −53/−54/−52 on surface/bg/raised. Fix: dark `textMuted` → #BDB8AE (Lc −64 bg, −63 L1, −61.5 L2). One line.
- **F3 (High) — no elevation system.** Dark step contrast surface/bg 1.09, raised/surface 1.14; light surface/bg 1.05, raised/surface 1.15 (APCA 0 for all). The gear (`ScreenHeader.tsx:37`) and viewer close/tag buttons (`app/pose/[id].tsx:224`) have no visible container. Checklist rhythm: panel (L1, 112 pt) and tab bar (L1, 82 pt) fuse into one 194 pt slab with only a hairline; the switcher track drops back to bg inside it (`ListSwitcher.tsx:17`) while the Event segmented track is raised (`SegmentedControl.tsx:18`); unselected chips are recessed (`FilterBar.tsx:38`, `TagEditSheet.tsx:32`); card chrome varies three ways (`event.tsx:61` no border, `OverviewCards.tsx:29` hairline, meta band top+bottom borders). Canvas v13 draws the same values, so this is a token-level finding. Fix: the elevation scale below.
- **F4 (Medium) — floating-object shadows invisible in dark, overweight in light.** `WaitingPill.tsx:65-68` (0.55/9/y6, same both schemes), `ShuffleFab.tsx:34-37` (0.30/8/y3), `UndoToast.tsx:97-109` (no shadow). Dark pill shadow changes #0B0B0B by Δ3–4 RGB; light pill leaves a #949492 smear. Fix: per-scheme shadow tokens; in dark, elevation by lighter tone plus a 0.5–1 pt top rim `rgba(255,255,255,0.08–0.12)`; FAB e3/L4, pill and toast e2/L3. Multi-layer `boxShadow` on RN 0.86 Fabric needs a device check.
- **F5 (Medium) — the panel grabber row spends 44 pt on a 5 pt pill.** `FilterPanel.tsx:10,83-85`: 19.6 pt empty above and below the pill; collapsed panel still 45 pt. Fix: 24 pt visible row, plus a transparent 44×160 pt Pressable absolutely positioned at `top: -20` overlapping the list (same mechanism as the working `floating` slot, unlike the failed `hitSlop`); needs a simulator spike. Saves 20 pt.
- **F6 (Medium) — Event segmented controls fill their rows edge to edge.** `SegmentedControl.tsx:38-41` in `Row.tsx:16`: 48 pt track in a 48 pt row, 0–2 pt clearance, 15/600 labels. Fix: 32 pt visual segment in a 36 pt track (iOS proportions), radius 9 in 11, 14/600, padding 12, drop `minWidth 80`; each segment's Pressable stays 44 pt tall and transparent; row 56 pt.
- **F7 (Medium) — near-duplicate components.** Three segmented controls (tracks raised/bg/bg, radii 22/20, 14/10, 12/9, heights 48/60/52, type 15/600 vs 17/700+12/600); FilterBar chips copied in TagEditSheet; two grabbers (36×5 textMuted vs 40×5 line r3); three text-button styles for one role; "Show used" pill 48 pt at `radii.chip + 2` vs "Add shot" 44 pt; four section-header implementations; WhoDisc three times (`ItemRow.tsx:81`, `CustomItemRow.tsx:104`, `event.tsx:76`). Fix: the minimal set below.
- **F8 (Medium) — pose-grid captions heavy and truncating.** `PoseGrid.tsx:18,51,70`: solid `rgba(11,11,11,0.72)` 26 pt band with "Moment · Look" at 11 pt; 5 of 9 visible tiles truncate. Fix: grid recommendations below.
- **F9 (Medium) — pressed feedback on ~2 of 20 Pressables.** Only `ScreenHeader.tsx:37` and `ShuffleFab.tsx:20`. Fix in the shared components: surfaces bg → `fill` 100 ms; gold fills opacity 0.85; tiles scale 0.97 + opacity 0.9, 100 ms ease-out; opacity only under Reduce Motion.
- **F10 (Low) — gutters 12/16/20 for the same role.** Grid, FilterBar, panel, overview cards, ErrorBanner at 12; Event and toast at 16; header title at 20, so "Poses" sits ~8 pt right of the first tile column. Fix: 16 for surfaces, 20 only for list-row content and header text (or align both to 16).
- **F11 (Low) — tab items centred in their 49 pt item (within 0.5 pt) but high in the 82 pt opaque bar** (25 pt above, 57 pt below), which reads "not centred" next to iOS 26+ floating glass bars. Fix after the wedding: spike `expo-router/unstable-native-tabs` (in node_modules) for the system Liquid Glass tab bar, retiring the custom `tabBarButton`.
- **F12 (Low) — header right controls sit ~2.3 pt above the title block's ink centre** (`ScreenHeader.tsx:46-59`, title line box leading). Fix: `marginTop: 4` on `styles.right`, re-measure.
- **F13 (Low) — the panel's drag release settles on a timing curve that ignores flick velocity** (`FilterPanelMotion.ts:54-59,72-77`). Fix: `Animated.spring` (bounce 0, velocity from `g.vy`) on release; keep timing for taps.

## Devon's concerns, verdict per item

1. Colour rhythm and elevation — confirmed (F3, F4, scale below).
2. Consistency and minimal set — confirmed (F7, F9, F10, table below).
3. Event segmented controls too big — confirmed (F6).
4. Vertical centring — settings toggles measure centred within 1 pt (Hide used: switch mid 1602.5 vs row 1603; Appearance label ink 1461.5 vs segment 1457.5); list rows, Waiting pill and tab items in their item centred within 1 pt. Real off-centres: F11 (tabs in the full bar) and F12 (header 2.3 pt); the Appearance row likely reads off because its track touches both dividers (F6).
5. Drag handle space — confirmed (F5).
6. FAB and pill shadows — both have shadows, invisible in dark and overweight in light; the toast has none (F4).
7. Grid not premium — confirmed (F8, F9, F10; recommendations below).

## Proposed elevation scale

| Level | Use | Dark | Light | Shadow, dark | Shadow, light |
|---|---|---|---|---|---|
| L0 ground | screen, list rows | #0C0B09 | #F4F2EE | none | none |
| L1 surface | Event/overview cards, meta band, tab bar | #1B1916 | #FFFFFF | inset 0 0.5 0 rgba(255,255,255,.05) | 0 0 0 .5px rgba(0,0,0,.06), 0 1 2 rgba(0,0,0,.05) |
| L2 floating chrome | filter panel, sheets | #252421 | #FFFFFF | inset 0 .5 0 rgba(255,255,255,.07), 0 -4 16 rgba(0,0,0,.5) | 0 -1 0 rgba(0,0,0,.06), 0 -4 16 rgba(0,0,0,.06) |
| L3 floating object | toast, Waiting pill, gear and viewer circle buttons | #302F2C | #FFFFFF | inset 0 1 0 rgba(255,255,255,.08), 0 0 0 .5px rgba(255,255,255,.08), 0 4 12 rgba(0,0,0,.5) | 0 1 2 rgba(0,0,0,.08), 0 4 12 rgba(0,0,0,.10) |
| L4 FAB | Shuffle | gold #D9B95B | gold | 0 0 0 .5px rgba(255,255,255,.12), 0 6 16 rgba(0,0,0,.6) | 0 2 4 rgba(0,0,0,.12), 0 8 24 rgba(0,0,0,.16) |
| fill | segmented tracks, unselected chips, switch off, pressed | #383633 | #E8E6E2 | none | none |
| line | borders, chip outline | #3E3D3A | #D3D1CD | none | none |

The gear in dark uses `fill` #383633 plus the L3 rim. Computed WCAG steps (APCA 0 for all surface pairs): dark L1/L0 1.12 (was 1.09), L2/L1 1.13, L3/L2 1.16, L3/L0 1.47, fill/L1 1.46, line/L1 1.61; light L1/L0 1.12 plus shadow (was 1.05), fill/L1 1.25 (APCA 12), line/L1 1.52 (APCA 24). In light, tone alone can't separate surfaces, so light carries elevation with shadow and the darker ground. Text on the new levels: text on L3 Lc −93; new muted on L0/L1/L2 −64.1/−63.0/−61.5; accent on L2 −63.6; light accentText on L0 72; accentInk on gold 67. Caveat: the pill's `later` #8DB8F2 on L3 is Lc −57.7, so keep the pill on today's `raised` #222222 (−60.2) or lighten `later` slightly.

## Minimal component set

| Component | Replaces | Spec |
|---|---|---|
| `Segmented` | `SegmentedControl.tsx:18-41`; `ListSwitcher.tsx:17-49`; `ItemEditSheet.tsx:88-121` | track `fill`, radius 11, padding 2, segment 32 visual / 44 hit, radius 9, 14/600; a "tall" variant with a count line for the switcher |
| `Chip` | `FilterBar.tsx:29-54`; `TagEditSheet.tsx:26-32,45-51,79` | 44 pt, radius 22, unselected `fill` no border, selected gold/ink |
| `PillButton` (primary/secondary) | Add shot `checklist.tsx:195-204,305-314`; Show used `poses.tsx:73-79,114` | 44 pt, radius 22, primary gold, secondary `fill`, pressed state |
| `IconCircleButton` | gear `ScreenHeader.tsx:32-60`; viewer close/tag `pose/[id].tsx:103-121,224` | 44 pt, L3/fill per scheme with rim or e2 |
| `TextButton` (accent/danger) | New list `OverviewCards.tsx:48-51`; toast Undo `UndoToast.tsx:80-90`; sheet Cancel/Save `SheetFrame.tsx:24-44`; Delete shot/list; Event reset rows | 17/600, ≥44 pt, destructive in danger |
| `Card` + `CardRow` (value/switch/button) | `event.tsx:59` Card; `Row.tsx`; `SwitchRow.tsx`; reset rows | Card L1 radius 14 no border; row 52 pt (56 with a segmented control), hairline inset |
| `SectionLabel` | `event.tsx:319`; `ItemEditSheet.tsx:116`; `ListEditSheet.tsx:82`; `TagEditSheet.tsx:77` | 13/600 uppercase +0.6, muted |
| `Floating` (toast, pill, FAB) | `UndoToast.tsx:97`; `WaitingPill.tsx:56`; `ShuffleFab.tsx:27` | L3/L4 shadow tokens, shared `usePresence` |
| `WhoDisc` | `ItemRow.tsx:81`; `CustomItemRow.tsx:104`; `event.tsx:76` | 22 pt; RN plus a SwiftUI twin, shared tokens |

Also one grabber: 36×5, `textMuted` at 40% alpha. Not counted: the native and custom list rows (intentional twins, D5), the overview card and the viewer check button (single-use).

## Pose grid recommendations

Evidence is directional only: no authoritative published radius/gutter/caption measurements exist for Netflix, Disney+, Hulu or Apple TV.

1. Caption: replace the solid band with a gradient scrim (transparent → `rgba(0,0,0,0.6)` over the bottom 40%) and one line, moment only, 12/600 #F2F0EA, so nothing truncates (the look shows in the viewer); hide the caption while a moment filter is active. The dark-gradient-over-artwork treatment is the Netflix-derived streaming convention; Apple's lockups put titles below the art, which costs ~18 pt per row, wrong for a photo reference.
2. A 1 px inset outline, `rgba(255,255,255,0.08)` dark / `rgba(0,0,0,0.08)` light, so pale photos keep an edge on the light ground.
3. Radius 10–12; gap 6 → 8; gutter 12 → 16 (matches F10).
4. Keep 3:4 and 3 columns (~117 pt tiles at 402 pt).
5. Pressed: scale 0.97 + opacity 0.9, 100 ms (F9); the hover-lift pattern doesn't fit touch.
6. Used state: keep 45% opacity plus the gold badge; optionally darken via the scrim so the badge stays full strength.
7. Optional: a glass FAB (`expo-glass-effect`, installed, unused) over the grid; Devon preferred solid fills for swipe actions, so treat as optional.

Sources: https://blakecrosley.com/guides/design/letterboxd (Letterboxd-inspired values), https://developer-mdn.apple.com/design/human-interface-guidelines/components/layout-and-organization/lockups (search summary only), https://www.apple.com/newsroom/2025/06/apple-tv-brings-a-beautiful-redesign-and-enhanced-home-entertainment-experience, https://www.wix.com/studio/blog/streaming-wars-ui, https://ipsnews.net/business/?p=14148; elevation: https://material.io/blog/tone-based-surface-color-m3, https://m2.material.io/design/color/dark-theme, https://www.strv.com/blog/how-to-apply-liquid-glass-to-your-app.

## Considered but rejected

1. "Settings toggles aren't vertically centred" — measured within 1 pt; the perceived issue is F6 crowding.
2. "FAB and pill have no shadow" — both declare shadows; they are mis-tuned per scheme (F4).
3. Light `ringIdle` #A8A49B on bg (Lc 45.7) — a non-text mark (floor 15) that also carries shape.
4. Gold Add shot next to the gold FAB as accent overuse — both are primary actions on different tabs.
5. Viewer tag chips look tappable but are static — smaller (13 pt, radius 12) than filter chips; low risk.

## Verification and gaps

Measured: pixel profiles of Event Display rows, panel/grabber/switcher/tab bar bounds, tab-item centring, Waiting pill, header ink vs controls, list rows, gear colours, light pill shadow ramp, FAB column; WCAG and APCA for every current and proposed token pair; OKLCH ramps. Code read in full for all routes, `src/ui`, poses, checklist and event features. Canvas v13 read via the Artifact tool.

Not verified: pose viewer pixels (code only); toast pixels; overview cards in light (code plus computed pair); multi-layer `boxShadow` on RN 0.86 iOS and the F5 overlap hit area (both need a simulator spike); 320 pt width and large Dynamic Type; VoiceOver; native Liquid Glass tabs; streaming apps' exact radii.

## Peer cross-check (Codex, Gemini; independent, same brief)

Codex (gpt-6-luna, subscription, read the screenshots) and Gemini (gemini-3.1-pro, subscription, code only) reviewed without seeing this audit.

- Agreed by all three: the gear and surface steps are near-invisible (surface/bg 1.09 dark, 1.05 light); floating shadows don't show in dark; the grabber row wastes ~20 pt; Event segmented controls fill their rows; pressed states are missing; near-duplicate components; grid captions truncate.
- Agreed by Codex: dark `textMuted` is under the APCA label floor (Lc −54/−53). Gemini computed the same Lc −56 but called it passing.
- Added by Codex, accepted: light `ringIdle` #A8A49B on #FAFAF7 is 2.38:1, under WCAG 1.4.11's 3:1 non-text minimum (this audit had rejected it on the shape argument); candidate #8D8980 (3.33:1).
- Added by Gemini, open for Devon: the overview-card heading row is `alignItems: 'baseline'` (`OverviewCards.tsx:59`), arguably correct typography for a title beside a larger count; drawn as H0/H1 on the canvas.
- Disagreements, drawn as options on the canvas: elevation palette (this audit's warm 5-level scale vs Codex's neutral scale with a new chrome level vs Gemini's iOS system greys #000/#1C1C1E); grid aspect (3:4 kept here and by Codex vs Gemini's 2:3 poster ratio).
- Rejected: Gemini's grabber fix via `hitSlop` (hit slop outside the parent doesn't receive touches on Fabric; the overlapping-Pressable approach stands).
- Missed by both peers, verified directly: light-mode gold text uses `t.accent` at `ListMetaHeader.tsx:37` and `OverviewCards.tsx:32` (F1).
