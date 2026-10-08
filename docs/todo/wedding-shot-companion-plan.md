# Wedding shot companion — build plan

**Deadline:** in use at the the couple wedding, Saturday the wedding date (Devon shoots from 11:00); code freeze Fri 10-09 17:00 · **Inputs:** [PRD](wedding-shot-companion.md) (requirements and settled decisions), [the couple schedule and shots](../reference/the couple%20Wedding%20Schedule%20and%20Shots.md), [design canvas v13](https://claude.ai/artifact/canvas-id) (approved screen spec), [native vs Expo and sync research](../research/native-vs-expo-and-sync.md), [list-view patterns research](../research/list-view-patterns.md).

## Summary

Build an Expo (React Native, TypeScript) iPhone app with two tabs, Poses and Checklist, whose pose pack (tens of webp images plus AI tags) and the couple checklist seed are **bundled into the binary**, so the app is fully offline from the first launch with no download step. buildhost is the dev host and produces every generated artifact (normalized images, DGX tags, checklist JSON); `pack/` is gitignored and `content/` is committed; Devon's Mac pulls the repo, receives `pack/` from buildhost by rsync, and installs a Release build on both phones over USB at the end of the build (TestFlight optional). The checklist is a set of first-class lists with a focus mode that shows one list and its progress. Shared state is a hand-rolled CRDT (see Shared state) stored in `expo-sqlite/kv-store` via its synchronous API, and the two phones sync automatically through a small Bun relay on buildhost at `relay.example.com` (see Sync design), with no sync UI beyond one quiet line on the Event screen. The data contracts, event keying and CRDT model are built to last; bundled content and the homelab relay are Saturday choices with a post-wedding fork (PRD D12).

## Environment

- **Users and devices:** Devon's iPhone ("D") and Devon's wife's iPhone ("W"), both iOS 27.0.1, installed as a USB Release build from the Mac with Devon's existing Apple developer account; W's phone is registered on the developer team. Expo Go is the daily iteration surface on Devon's phone (see Dev loop) but never the venue install, because it loads JS from a dev server and is not reliable offline; the phones run a Release build whose JS bundle is embedded, installed in P2 at the end of the build.
- **Build host split:** buildhost (Linux) writes the code, runs image processing, DGX tagging and the relay container, and runs lint, typecheck and tests; Devon's Mac pulls the repo, runs `npx expo prebuild`, and installs Release builds over USB (or archives for TestFlight). EAS cloud builds are not used.
- **Dev loop:** three surfaces, none of them a device install. (1) Expo Go on Devon's iPhone (iOS 27.0.1) for hands-on iteration. (2) The iOS Simulator (iOS 27.0 runtime on the Mac) driven by Maestro, which is the agents' live-build verification and screenshot surface. (3) Expo web only for screens without `@expo/ui`, because SwiftUI-backed components don't render on web. Real-phone Release installs (P2) happen at the very end of the build, merged with P9.
- **buildhost (verified):** node 26.7, npm 11.19 (supports `min-release-age`, in days), bun, uv, python 3.14; no pnpm, eas-cli, vips or ImageMagick. `uv run --with pillow --with pillow-heif` gives Pillow 12.3.0 with HEIC and WebP support, and a HEIC encode/decode round trip works. The DGX `/v1/models` endpoint answers from buildhost with a vision model resident.
- **Mac (reported, not probed):** macOS 27.0.1, Xcode 27.0 (27A266a), node v26.10.0, git 2.56.0, checkout at `/Users/me/git_repos/personal/shot_pocket`. An iOS 27.0 simulator runtime (24A434) was seen over ssh on 2026-10-07; C0 must still prove a build boots and runs in it. Developer Mode must be enabled on both phones before P2 (a restart each).
- **Packages (verified on buildhost):** `expo@latest` = 57.0.27 (`next` = 58.0.6; SDK 57.0.0 shipped 2026-06-30, so a 7-day release-age cooldown resolves); react-native 0.86.3; `expo-sqlite@57.0.4` ships `kv-store` with `getItemSync`/`setItemSync`/`removeItemSync`/`getAllKeysSync`; `expo-image@57.0.5`, `expo-router@57.0.25`, `jest-expo@57.0.5`, `@expo/ui@57.0.22` exist; Metro's default `assetExts` includes `webp`; `bunx expo install --check` works.
- **SDK 57 default template (`bunx create-expo-app@latest --template default`):** expo ~57.0.27, react-native 0.86.3, react 19.2.3, typescript ~6.0.3; `expo-router ~57.0.25` with routes under `src/app/` (`_layout.tsx`, `index.tsx`, `explore.tsx`), not `app/`; `tsconfig.json` included; no ESLint config, eslint dependency, jest or `jest-expo`, and no `test` script (the only script is `"lint": "expo lint"`, which installs eslint on first run); also ships `AGENTS.md`, `.claude/`, `.vscode/`, a `reset-project` script, `react-native-web`, `@expo/ui`, `expo-glass-effect`, reanimated and worklets, and sets `experiments.reactCompiler` and `typedRoutes` to true; `expo.ios` holds only `icon` (no `bundleIdentifier`).
- **iOS 27 scene lifecycle:** apps built with the iOS 27 SDK must use the UIKit scene-based lifecycle or they do not launch correctly on iOS 27; on SDK 57 set `ios.enableSceneSupport: true` through `expo-build-properties` (available from `expo@57.0.23`; SDK 58 defaults to scenes). Verified in Expo's SDK 57 changelog; P1 applies it, and the first native simulator build in C0/C1 (`npx expo run:ios`, or a prebuild plus `xcodebuild`, on the Mac) must confirm `enableSceneSupport` and a Release-configuration build work, so the end-of-week device install is not the first native build.
- **Repo:** private at `dpeet/shot_pocket`; agents share `main`.

## Architecture

```
buildhost (Linux)                                         Devon's Mac                      iPhones (x2)
source_images/ (gitignored, HEIC/JPEG/PNG)
  └─ scripts/pack_build.py ──► pack/img/*.webp, pack/thumb/*.webp,
                               pack/manifest.json, pack/images.ts   (gitignored, rsync to Mac)
  └─ scripts/pack_tag.py ─(DGX auto-vision)─► pack/tags.json         (gitignored, rsync to Mac)
docs/reference/the couple….md
  └─ scripts/import-checklist.ts ──► content/events/sample-event/event.json (committed)
app/ + src/  (Expo Router, TS) ── git push ──► git pull ─► rsync pack/ ─► expo prebuild ─► expo run:ios --device ──► phone D, phone W
                                                              --configuration Release (USB)        (offline-first)
server/ (Bun, Docker) ── reuses src/domain/crdt.ts ──► relay on buildhost ◄── Caddy, public HTTPS ◄── PUT/GET + API key, when either phone has signal
```

| Step | Host | Why |
|---|---|---|
| Write code, lint, typecheck, unit tests | buildhost | dev host; agents run here |
| Normalize images (HEIC → webp, resize) | buildhost | `source_images/` lives here; Pillow + pillow-heif verified |
| DGX tagging | buildhost | endpoint is tailnet-only; verified reachable from buildhost |
| Checklist import | buildhost | output committed; no Mac dependency |
| Sync relay (Docker container behind the existing Caddy) | buildhost | homelab is the only server; public HTTPS so neither phone needs Tailscale |
| `expo start` dev loop (Expo Go on Devon's iPhone) | buildhost or Mac | daily hands-on iteration; never the venue install |
| `npx expo prebuild -p ios`, `npx expo run:ios --device --configuration Release` per phone (TestFlight optional) | Mac | iOS builds need Xcode; USB install avoids TestFlight processing |

- **Pack and tags are bundled in the binary** (PRD Settled decisions): Metro static `require` of each webp, JSON imported as modules; tens of images add only a few MB. The manifest contract below is designed so a post-wedding homelab download into `Paths.document` drops in without schema changes. The cost: any content change (new images, re-tags) needs a new Mac build and USB install, which the in-app tag edit covers for Saturday.
- **The pack reaches the Mac by rsync, not git**, because of repo size: before each build run `rsync -av --delete /srv/apps/git/shot_pocket/pack/ mac:/Users/me/git_repos/personal/shot_pocket/pack/` from buildhost (`mac` is an ssh alias for devonpeet@192.0.2.10; `scp -r` is the fallback). `content/` (small JSON and markdown) arrives by `git pull`. The Mac build fails loudly if `pack/manifest.json` is missing, so rerun the rsync after every pack or tag change. `ios/` and `android/` are gitignored because `expo prebuild` regenerates them (Continuous Native Generation).
- **Local storage: `expo-sqlite/kv-store`, synchronous API**, one JSON document per key, because writes must land before iOS can kill a suspended app (sync `setItemSync` avoids lost pending async writes), state is tiny (<50 KB), and it is first-party with no extra native module. Domain logic is pure TypeScript over a `KvStore` interface, so tests use an in-memory adapter.
- **Navigation: Expo Router with two bottom tabs (Poses, Checklist)** in the thumb zone, a full-screen modal route `pose/[id]` for the swipe viewer, and a gear at the top right opening a stack screen `event`, because two tabs means one tap to switch at wedding pace and settings must not compete for a tab slot.
- **Images:** `expo-image` for decoding and memory caching of webp thumbnails and full images.
- **Checklist list: `@expo/ui` SwiftUI `List`** (`@expo/ui@57.0.22`, already in the template), because its `SwipeActions.Actions` takes `edge` and `allowsFullSwipe` (G2, G3) and its `List.ForEach` wraps SwiftUI `.onMove` (G4), so swipe and long-press drag come from the native `List` instead of being composed from gesture libraries. Checked in the package on buildhost: `SwipeActions/index.d.ts`, `List/ListForEach.d.ts`, `ios/ListForEachView.swift` (`.onMove(perform:)`), plus `moveDisabled`, `environment('editMode', …)`, `scrollPosition` modifiers and `RNHostView` for embedding RN views. Fallback if it misbehaves on device: `react-native-gesture-handler` `ReanimatedSwipeable` plus `react-native-reorderable-list`.
- **Toolchain:** npm (pnpm is not on buildhost and Expo's default is npm) with `min-release-age=7` in `.npmrc`; ESLint via `eslint-config-expo` (flat config, `npm run lint`), `tsc --noEmit` (`npm run typecheck`), Jest with `jest-expo` and `@testing-library/react-native` (`npm test`); Python scripts are uv inline-dependency scripts checked by `ruff check` and `ty check` with pytest via `uv run --with pytest`.
- **Mac-path risks:** (1) USB install needs Developer Mode on both phones and W's phone registered on the team, so P2 proves it at the end, and the C0/C1 simulator Release build de-risks the native build beforehand; (2) `eas build --local` still requires an Expo login and `eas submit` uploads the .ipa through EAS servers, so if TestFlight is used it goes through Xcode Archive → "TestFlight Internal Only", keeping the binary off Expo infrastructure; (3) SDK 57 with Xcode 27 / iOS 27.0.1 is unproven until the C0/C1 simulator build and P2; (4) `@expo/ui`'s SwiftUI list must deliver G2–G4 on iOS 27 (P8 device check, with the named fallback). The relay client is plain `fetch` plus `AppState`, so sync adds no native-module risk.

## Design rules for code

Design canvas v13 is approved and is the screen spec; build screens from it. The rules below are the ones code must enforce; A-numbers are the canvas handles.

- **Theme (A1):** black and gold, dark-first (black backgrounds, gold accents); tokens in `src/ui/theme.ts`.
- **Thumb zone (A2):** primary controls (tab bar, list switcher, filter chips) sit at the bottom. "Add shot" (+) and the settings gear sit top right, in line with the list header and vertically centred against the title block on both Poses and Checklist (A2, A13); the subtitle (list name) wraps rather than truncating and nothing else shares its line.
- **Checklist header:** title, `when`, `where`, note and progress; when a list is focused the large title is "List C" with the list name (e.g. "Combined family photos") beneath it, and the name wraps rather than truncating; no sync status in the header (it lives only on the Event screen).
- **Row gestures G1–G5** (from the list-view research; A3/A4/A6/A7/A12):
  - **G1 tap row** toggles open ↔ done, whole-row hit area, light-impact haptic, no confirm.
  - **G2 swipe right (leading)** = "Later": the row sinks to a "Waiting" group at the bottom of its own list; swiping right on a Waiting row ("Restore") brings it back as open, at its original position (A16); full swipe executes. No cross-list Later chip.
  - **G3 swipe left (trailing)** = Edit + Delete (Delete red and outermost); full swipe disabled, so a stray full left swipe never deletes.
  - **G4 long-press** lifts the row and drags to reorder, no edit mode; Waiting is its own section, so a drag cannot cross into it (Later is the way in).
  - **G5 delete** lives in the left swipe and at the bottom of the item edit sheet; both show a ~5 s "Deleted · Undo" toast instead of a confirm dialog.
- **Waiting pill:** when the Waiting group is off-screen, a "Waiting · N ↓" pill shows centered just above the switcher (above the Undo toast when one shows) and hides while a row is lifted; tapping it scrolls to the group. **Amended (C3 D4, 2026-10-07; Devon accepted pending P10):** on the native SwiftUI `List` the pill stays visible during a drag, because `@expo/ui` exposes no lift event.
- **Confirms (A15):** only whole-event resets confirm, via an action sheet that names the scope: "Clear used marks on N poses?" and "Reset checklist to original?" with body "All N shots on both phones …"; the destructive button is red and Cancel is gold. Every single-item action uses Undo only.
- **Undo after reset (A19):** a confirmed reset still shows an Undo toast.
- **Haptics:** light impact on done, used and later; medium impact when a row lifts for reorder; warning notification when the storage error banner appears. **Amended (C3 D4, 2026-10-07; Devon accepted pending P10):** the lift haptic is the system's own drag feedback, because `@expo/ui` exposes no lift event to fire a medium impact from JS.
- **VoiceOver (A20):** each row exposes accessibility actions Later/Restore, Edit, Delete, Move up and Move down, as the accessible path for G2–G5.
- **Item edit sheet (A18):** edits label, people and list; the selected list's title sits directly under the "LIST" label, above the A/B/C/X control; no Open/Done/Later status selector, because G1, G2 and the VoiceOver actions cover status.
- **Sizes:** minimum target 44 × 44 pt; checklist rows ≥64 pt; the viewer check button is 68 pt round.
- **Pose viewer (A5, A17):** a circular check button bottom right (68 pt round, gold when used) toggles used and matches the checklist's done look; Shuffle reorders the pose grid, it never jumps to a random pose.
- **Who checked (A10):** done and later rows show a 22 pt disc at the trailing edge with the initial of the phone that last set the status; D (this phone) is a hollow ring with a muted letter and W (the paired phone) is a filled raised disc with a bright letter, so shape and fill differ and not only hue; the initial is included in the row's accessibility label.
- **Overview (A11):** "All" is an overview of list cards, not a stacked list: the screen title is "Checklist" with subtitle "the couple · 28/45 done" (done/total across all lists); each card shows the list title, time · place, `done/total`, a progress bar, and the next unchecked shot (or "N waiting on someone" / "All done"), with the suffix "· N waiting" when the list has Waiting items; tapping a card focuses that list. The first-ever visit to the Checklist tab lands on the overview with a "Tap a list to focus it" hint and no switcher; once a list is focused the switcher appears, and later visits reopen the last focused list (per-device UI state).
- **Event screen (follows the canvas):** summary line "Sat the wedding date · N/45 shots · N poses used"; "Shared with: W's iPhone" (the paired phone's name); one quiet sync line "Last synced 4:52 PM · 14 min ago", plus "· no signal" when offline; rows "Pose pack" (N poses · M tagged), "Pack built" (date) and "Saving OK|Failing"; then the two resets (A15, A19). No sync button and no pending count anywhere, and nothing about sync on Poses, Checklist or the viewer.
- **Device name input (approved by Devon, Q16; not drawn on canvas):** the Event screen also has an editable device name field, and its first letter is that phone's who-checked marker (A10).
- **Sync line colour (plan addition, debug aid; not on the canvas):** "Last synced" turns red only for a rejected key or missing config.
- **Undo toast rules:** one Undo toast at a time, and a new one replaces it; ~5 s for every state change, not only delete; switching list focus clears it; the viewer's "Marked used · Undo" toast also auto-dismisses at 5 s.
- **Hide done:** applies to the focused list only and sits directly below the switcher.

### Design tokens and interaction details

Copied from the canvas spec (`project/Spec.dc.html`). System font (SF Pro) only; dark is the designed default and follows iOS appearance (`userInterfaceStyle: automatic`); gold is the one accent, reserved for done, used, selected and the primary action.

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#0B0B0B` | `#FAFAF7` | Screen ground |
| `surface` | `#161616` | `#FFFFFF` | Bars, cards, sheets |
| `raised` | `#222222` | `#EFEFEA` | Toasts, pressed, placeholder tiles |
| `line` | `#3A3A3A` | `#D9D9D2` | Borders, unselected chips |
| `text` | `#F2F0EA` | `#1A1A1A` | Primary text |
| `text-muted` | `#ABA69C` | `#5C5850` | People, captions, meta |
| `accent` | `#D9B95B` | `#D9B95B` | Gold: done, used, selected, primary fill |
| `accent-ink` | `#141006` | `#141006` | Text on gold fill |
| `accent-text` | `#D9B95B` | `#7A5F12` | Gold as text (Save, Undo, tab) |
| `later` | `#8DB8F2` | `#2459A8` | Later status ring and label |
| `danger` | `#FF7A6B` | `#B3261E` | Destructive text and fill |
| `danger-fill` | `#6B1F17` | `#B3261E` | Error banner fill; banner text `#FFE9E5` |

- **State is never colour-only:** done = filled gold circle + check + strikethrough; later = blue ring + clock + "Later" text; used pose = 45% opacity + check badge.
- **Type scale (SF Pro, points; Dynamic Type up to xxxLarge):** large title 34/700 · viewer cue 20/500 · primary button 19/700 · row label 17/600 · body and chip 15/500–600 · meta and tag 13/500 · tab label 11/600.
- **Spacing and radii:** spacing scale 4 · 8 · 12 · 16 · 20 · 24 · 32; screen gutter 16 (lists 20); pose grid 3 columns, 6 gap, 12 gutter, 3:4 tiles; radii chip 22 (pill), tile 10, input and segment 12, card 14, primary button 16, sheet 14 top; hairlines 1 px `#2A2A2A` dark / `#D9D9D2` light.
- **Touch:** minimum target 44 × 44 pt; pressed state is one step lighter (surface to raised) for 120 ms; selected chip or segment is gold fill with ink text, unselected is bg fill with a 1 px line border.
- **Poses count line:** "N of M unused · the couple", with "· shuffled" appended while a shuffle is active.
- **Viewer:** 72 pt left and right edge tap zones also page; 3 pt progress bar; header "7 / 18 · moment · unused".
- **G4 lift visuals:** the lifted row gets a gold outline and a shadow, and a gold line marks the drop point. **Amended (C3 D4, 2026-10-07; Devon accepted pending P10):** the native SwiftUI `List` shows its own lift preview and gap (no gold outline or drop line), and swipe buttons render white text on a tint.
- **Storage banner:** persistent red banner at the top of every screen, body text "Not saving — screenshot this"; it never auto-dismisses.

## Data contracts

### Pack manifest — `pack/manifest.json` (written by `pack_build.py`)

```json
{
  "schemaVersion": 1,
  "packId": "poses",
  "builtAt": "2026-10-08T14:02:11Z",
  "images": [
    {
      "id": "3f9c2a7b1e04",
      "sourceName": "IMG_4412.HEIC",
      "full": "img/3f9c2a7b1e04.webp",
      "thumb": "thumb/3f9c2a7b1e04.webp",
      "width": 1000,
      "height": 667,
      "thumbWidth": 300,
      "thumbHeight": 200
    }
  ]
}
```

- `id` is the first 12 hex chars of the SHA-256 of the **source file bytes**, because it stays stable across renames and reruns, and used marks and tag overrides key on it. Duplicate source bytes collapse to one entry (logged).
- Full images are long edge 1000 px, WebP quality 75; thumbnails long edge 300 px, quality 70; EXIF orientation applied (`ImageOps.exif_transpose`) and metadata stripped (privacy: no GPS in the binary).
- `images` is sorted by `sourceName` for deterministic diffs. `pack/images.ts` is generated alongside: `export const packImages: Record<string, { full: number; thumb: number }> = { "3f9c…": { full: require("./img/3f9c….webp"), thumb: require("./thumb/3f9c….webp") }, … }`, because Metro can only bundle static `require` paths.

### Tags — `pack/tags.json` (written by `pack_tag.py`, hand-editable)

```json
{
  "schemaVersion": 1,
  "vocab": {
    "moments": ["getting ready", "details", "first look", "ceremony", "family formals", "wedding party", "couple portraits", "reception"],
    "looks": ["romantic", "candid/movement", "playful", "editorial", "classic"]
  },
  "tags": {
    "3f9c2a7b1e04": {
      "moment": "couple portraits",
      "looks": ["romantic", "classic"],
      "peopleCount": 2,
      "cue": "Forehead to forehead, eyes closed, her hand on his lapel",
      "source": "ai",
      "model": "swift-flash-next-vllm",
      "taggedAt": "2026-10-08T15:10:02Z"
    }
  }
}
```

- `moment` is exactly one vocab value; `looks` is 0–3 vocab values; `peopleCount` is metadata only in v1 (not a filter), because it is unchecked against ground truth and the PRD folds people-count into moment; `cue` is optional text shown under the full image.
- `source` is `"ai"` or `"manual"`; a rerun of `pack_tag.py` never overwrites a `"manual"` entry and skips ids already tagged unless `--retag`, because hand fixes on buildhost must survive reruns.
- Images in the manifest with no tag entry show under "Untagged" in the app and still appear in the unfiltered pool. The "Untagged" moment chip is a plan addition (not on the canvas) and is shown only when untagged poses exist, because AI tagging can fail or return 503.
- The vocab lives in this file (not hard-coded in the app), so the app's filter chips come from `vocab` and a later vocabulary change is a data change.
- **Moment glosses the tagging prompt must include** (the `details` and `ceremony` wording keeps a ring close-up from tagging as `ceremony`): getting ready = hair, makeup, dressing, suiting up, people preparing; details = close-ups of objects with no face visible: any tight crop on hands, rings or objects is details even if a hand is in frame (rings, dress, shoes, veil, jewelry, invitation, boutonniere, cufflinks, cake, table decor); first look = the couple's first private reveal before the ceremony; ceremony = wide or medium shots of the vows, processional, recessional, officiant, aisle; family formals = posed groups of family with or without the couple; wedding party = bridesmaids and groomsmen posed or playful; couple portraits = the two of them alone, posed or guided; reception = dancing, toasts, entrances, cake cutting, guests, send-off. Ask for `people_count` as "visible faces/people in the frame; 0 if none".

### Event and checklist — `content/events/<eventId>/event.json` (written by `import-checklist.ts`)

Each the couple appendix becomes a first-class **list** (the unit of focus mode): A → "Bride-side photos", B → "Groom-side photos", C → "Combined family photos", X → "Details & moments". The importer parses the the couple markdown's `# **APPENDIX A/B/C: …**` headings into lists, the following `**H:MM** at [Place](…)` line into `when`/`where`, any sentence after it into `note`, and each `- [ ] **A12** · Label: People` bullet into an item, keeping the the couple id. Appendix D (locations) and the schedule body are not checklist items.

```json
{
  "schemaVersion": 1,
  "eventId": "sample-event",
  "name": "Guest",
  "date": "the wedding date",
  "seedHash": "sha256-of-this-file-minus-seedHash",
  "lists": [
    { "id": "A", "title": "Bride-side photos", "when": "1:00", "where": "the venue", "note": null, "order": 1 },
    { "id": "B", "title": "Groom-side photos", "when": "2:00", "where": "the venue", "note": null, "order": 2 },
    { "id": "C", "title": "Combined family photos", "when": "4:35", "where": "the venue", "note": "Every photo includes Guest.", "order": 3 },
    { "id": "X", "title": "Details & moments", "when": null, "where": null, "note": "From the day schedule", "order": 4 }
  ],
  "items": [
    { "id": "A12", "listId": "A", "label": "Matron of honor", "people": "Guest-Peet", "order": 12, "examplePoseIds": [] },
    { "id": "C8", "listId": "C", "label": "Matron of honor & best man", "people": "Guest, Guest", "order": 8, "examplePoseIds": [] }
  ]
}
```

- the couple id mapping: A0–A13 → list A (14 items), B0–B10 → list B (11 items), C1–C9 → list C (9 items): 34 appendix items plus X1..Xn; `order` is the numeric suffix; `label` is the text before the first `:` and `people` the text after it (null when there is no colon, e.g. `A0 · Bride portraits`).
- List titles come from a small fixed map in the importer (`A`→"Bride-side photos", …) rather than the appendix heading text, because the appendix headings are longer and carry extra wording. The switcher shows only the letters A, B, C, X; the focused screen's large title is "List C" with the title beneath it.
- List X is hand-authored in `content/events/sample-event/extras.md` under a `# X` heading, using the same bullet syntax with ids X1..Xn, parsed by the same importer, seeded from the schedule's detail and moment shots: 11:00 bride details (dress, veil, shoes, rings, jewelry, invitation); 1:45 groom details (jacket, boutonniere, cufflinks); 5:45 room, tables, cake; entrances, first dances, toasts, cake cutting, father–daughter, mother–son, bouquet toss, sparkler send-off.
- The importer fails loudly (non-zero exit, message naming the line) on a duplicate id, a bullet before any appendix heading, or zero items, because a silently short checklist is the worst failure here.

### Shared state — CRDT register maps

Shared state is a state-based CRDT: a flat map from a field key to a last-writer-wins register. Two documents exist: `event:<eventId>:doc:v1` (lists, items, item status, used marks, device names for that event) and `poses:doc:v1` (tag overrides, shared across events because the pose pool is shared).

```json
{
  "schemaVersion": 2,
  "docId": "event:sample-event",
  "seedHash": "…",
  "registers": {
    "list/A/title":      { "v": "Bride-side photos", "t": "000000000000000:00000:seed" },
    "item/A12/label":    { "v": "Matron of honor", "t": "000000000000000:00000:seed" },
    "item/A12/listId":   { "v": "A",               "t": "000000000000000:00000:seed" },
    "item/A12/status":   { "v": "done",            "t": "001791652323000:00000:d-7k2q" },
    "item/u-7k2q-lq3k9z/label":   { "v": "Grandma Guest with all cousins", "t": "001791652400000:00001:d-7k2q" },
    "item/u-7k2q-lq3k9z/deleted": { "v": false,    "t": "001791652400000:00002:d-7k2q" },
    "pose/3f9c2a7b1e04/used":     { "v": true,     "t": "001791660000000:00000:d-m3xa" }
  }
}
```

- **Keys:** `list/<id>/{title,when,where,note,order,deleted}`, `item/<id>/{listId,label,people,order,examplePoseIds,deleted}`, `item/<id>/status` (`"open"|"done"|"later"`), `pose/<poseId>/used` (boolean) and `device/<deviceId>/name` in the event doc; `pose/<poseId>/{moment,looks,cue}` in the poses doc. Every user-editable field is its own register, so concurrent edits to different fields of the same item both survive.
- **Timestamp `t`:** a hybrid logical clock serialized as `<wall ms, 15 digits>:<counter, 5 digits>:<deviceId>`, so plain string comparison is the total order (wall clock first, counter breaks same-millisecond ties, device id breaks exact ties). On every local write, `wall = max(now, lastSeen.wall)` and the counter increments when wall does not advance; on merge, the local clock advances past every received `t`, because that keeps a phone with a slow clock from writing values that lose to older remote ones.
- **Device id:** `d-` + 4 random base36 chars, generated on first launch and stored at `app:deviceId`; user-added list and item ids are `u-<deviceSuffix>-<base36 ms>` so the two phones never mint the same id.
- **Seed:** registers written from `event.json` carry `t = 000000000000000:00000:seed`, so any user edit beats the seed and both phones produce identical seed registers (merging them is a no-op). A new build with a changed `seedHash` writes seed registers only for keys that do not exist yet, which appends new seed items and leaves edits and deletions untouched.
- **Deletes are tombstones:** `deleted: true` is just another LWW register, so a delete on one phone and an edit on the other resolve by time; the item's other registers stay in the map (tiny at this scale) and the UI hides deleted entities.
- **Undo** writes new registers restoring the previous values with fresh timestamps and never rewinds the map, because rewinding would break merge semantics. This covers single-item undo and the post-reset Undo (A19), which rewrites every register the reset changed.
- **Merge:** for every key in either map, keep the register with the greater `t`; this is commutative, associative and idempotent, so a full-state exchange in any order, any number of times, converges.
- **Projection:** pure functions turn a register map into the view model (`lists[]`, `items[]` with status split into active and Waiting, per-list progress, `usedPoseIds`, effective tags = poses-doc override ?? `tags.json`); pose ids missing from the manifest are ignored but kept.
- **Status:** `done`, `later` (shown in the list's Waiting group) or `open`. G1 toggles open ↔ done; G2 sets open or done → later; Restore (G2 on a Waiting row) always sets **open**, even if the item was done before it went to Waiting, because "later" replaces done and restoring means the shot is still owed. User-added items get `order` midway between neighbours, and a drag (G4) or a VoiceOver Move up/down writes only the moved item's `order`, so reorder needs no renumbering and concurrent reorders merge per item; because a Later item keeps its `order` register, Restore returns it to its original position (A16).
- **Who checked:** the device id inside a status register's `t` names the phone that last set it; the projection maps it to an initial through the first letter of `device/<deviceId>/name` (each phone sets its name once on the Event screen; it stays editable), so markers sync with no extra protocol.
- **Per-device UI state (never synced):** `ui:<eventId>:v1` = `{ tab, focusListId | null, poseFilter: { moment, look }, hideUsed, hideDone, checklistAnchorItemId, viewerPoseId, shuffleSeed }`, plus `app:activeEventId`. Focus is per device because Devon and W may be shooting different lists.
- Every write is `setItemSync` immediately on the state change, wrapped so that a thrown error shows a persistent red banner ("Not saving — screenshot this") rather than being swallowed.

## Sync design

Sync is server-only and automatic (PRD Two-phone sync): each phone keeps working on its own copy, and the CRDT merge makes the order and repetition of exchanges irrelevant.

### Sync decisions

- **SD1 — CRDT:** hand-rolled per-field LWW registers with HLC + device id + tombstones, because the state is a few hundred scalar registers with no collaborative text, the merge is about 40 lines that property tests can prove, "latest human action wins" is the right semantics for check/uncheck and used/unused, it is plain JSON that fits the kv store and the relay payload, and it adds no dependency to Hermes. Yjs (`yjs@13.6.33`) is rejected because concurrent `Y.Map.set` conflicts resolve by client-id order rather than by time, so a later uncheck can lose to an earlier check, and its binary format adds a decode layer; it would be the pick if free-text collaborative editing ever appears. Automerge (`@automerge/automerge@3.5.0`) is rejected because React Native needs the `/slim` import, `unstable_enablePackageExports` in Metro and `initializeBase64Wasm`, which requires a `WebAssembly` global that Hermes on RN 0.86 may not provide.
- **SD2 — Conflict rule:** the later write wins per field, including check vs uncheck and used vs unused, and a delete loses to a later edit, because at a wedding the most recent tap reflects reality.
- **SD3 — What syncs:** lists, items, statuses, used marks, tag overrides and device names; focus, filters, scroll position and tab stay per phone, because the two phones may be shooting different lists at the same moment.
- **SD7 — Full state, not deltas:** each exchange carries full state, because the payload is tens of KB and an idempotent merge makes repeats harmless.

### Relay server

- A ~100-line **TypeScript service on Bun** in `server/`, run in Docker on buildhost behind the existing Caddy. TypeScript, because the server imports the same `src/domain/crdt.ts` merge the phones use, so there is exactly one merge implementation, covered once by the property tests; Bun, because it runs TypeScript directly (`oven/bun` is the container base) with no build step.
- **Storage:** one JSON file per event (`/data/events/<eventId>.json`) plus `/data/poses.json` (the poses doc is shared across events), written by temp-file-and-rename; a corrupt file is moved aside as `.corrupt-<ts>` and the server starts that doc empty, which self-heals because the next client push carries full state.
- **Auth:** one shared random API key (≥32 bytes, base64url) sent as `Authorization: Bearer <key>`; the server reads it from `SHOTPOCKET_API_KEY` and rejects anything else with 401 (constant-time compare). The app gets the key at build time from `EXPO_PUBLIC_SHOTPOCKET_API_KEY` and the URL (`https://relay.example.com`) from `EXPO_PUBLIC_SHOTPOCKET_RELAY_URL` in the gitignored `.env.local` on the Mac (`.env*` is already gitignored). The key is extractable from the binary (accepted; see PRD Settled decisions).
- **Client triggers:** push (PUT full state) 1.5 s after the last local write (debounced); pull (GET) on app start, on `AppState` → `active`, and every 12 s while the app is in the foreground; one request in flight at a time, 8 s timeout via `AbortController`; every response is merged into current local state (`merge(localNow, response)`, so writes made during the request are never lost) and persisted with `setItemSync`.
- **Offline is quiet:** network errors, timeouts and 5xx show no alert and are retried on the next trigger; only the Event screen line changes ("Last synced 4:52 PM · 14 min ago · no signal"). **Misconfiguration is loud:** a 401 or a missing key/URL shows a red line on the Event screen ("Sync key rejected" / "Sync not configured"), because that is a build bug, not weather.

### Relay endpoint contract (v1)

```
GET  /healthz                         → 200 "ok"            (no auth, no data; for Devon's pre-departure check)
GET  /v1/events/{eventId}/state       → 200 SyncState        (empty registers if the event has no file yet)
PUT  /v1/events/{eventId}/state       body SyncState → server merges into stored state, persists, → 200 merged SyncState
SyncState = { "schemaVersion": 1, "eventId": "sample-event", "fromDevice": "d-7k2q",
              "docs": { "event": { "registers": { …key: { "v": …, "t": "…" } } }, "poses": { "registers": { … } } } }
Errors: 401 missing/wrong key · 400 bad eventId (must match ^[a-z0-9-]{1,64}$), bad JSON, or a register without string t · 413 body > 512 KB · 500 storage failure (logged)
```

PUT is idempotent (merge), so retries and duplicate pushes are harmless and the server keeps no per-device bookkeeping; the server never stamps or rewrites registers, so its clock does not matter; `fromDevice` is logged only.

### Relay deploy facts

- **Hostname:** `relay.example.com` → `127.0.0.1:8787`. The Caddy site block is drafted, uncommitted, in `/srv/apps/git/peet_homeautomation/grains-of-p33t/states/webaccess/files/caddyfiles/buildhost/services.conf` (public section, `common_encoding` + `crowdsec_protected`, no Caddy auth) and is applied through Salt (load the salt-dev skill).
- **Networking:** Caddy runs `network_mode: host`, so the relay compose must publish `127.0.0.1:8787:8787`; a container-name upstream or a shared Docker network won't work.
- **Compose:** buildhost convention, `/srv/apps/docker/shotpocket-relay/docker-compose.yml`, building from the repo's `server/` (the build context must also contain `src/domain/`, because `server/Dockerfile` copies it; e.g. context = the repo root with `dockerfile: server/Dockerfile`), with a volume for `/data`. The API key lives in a `.env` beside the compose file (no pillar).
- **Deploy order:** (1) `docker compose -f /srv/apps/docker/shotpocket-relay/docker-compose.yml up -d --build` and confirm `curl http://127.0.0.1:8787/healthz` returns "ok"; (2) `salt 'buildhost' state.apply webaccess`, which runs DNS sync (creating the public `shotpocket` A record), reloads Caddy and requests the cert; (3) commit the Caddy change in peet_homeautomation. Don't apply the Salt state earlier.

## Phases

**Gates for every TypeScript phase:** `npm run lint` (ESLint, `eslint-config-expo`) clean, **`npm run typecheck` (`tsc --noEmit` for the app and `tsc --noEmit -p server` for the relay) clean**, and `npm test` (Jest projects: `jest-expo` for the app, the node environment for `server/`) passing. **Gates for every Python phase:** `uvx ruff check scripts/`, **`uvx ty check scripts/`** and `uv run --with pytest --with pillow --with pillow-heif --with httpx pytest scripts/tests` passing. Each phase commits its own files only (other agents share `main`), with no edits outside its file list unless the brief says so.

**Route paths:** routes live under `app/` at the repo root (P1 moves them out of the template's `src/app/`), because every file list below uses `app/`.

### P1 — Expo scaffold (buildhost) · Wed

- **Goal:** an empty two-tab Expo Router app with all three gates green, ready for the Mac to build.
- **Files:** `package.json`, `package-lock.json`, `.npmrc`, `app.json`, `tsconfig.json`, `eslint.config.js`, `jest.config.js` (or the `jest` key in package.json), `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/poses.tsx`, `app/(tabs)/checklist.tsx`, `src/__tests__/smoke.test.tsx`, `.gitignore` (append `ios/`, `android/`, `.expo/`; `pack/` is already there).
- **Steps:** write `.npmrc` with `min-release-age=7` first; create the app from the `create-expo-app` default (SDK 57, TypeScript, Expo Router) into a scratch dir and move it in, keeping existing `docs/`, `scripts/`, `CLAUDE.md`; move the routes from `src/app/` to `app/` (see Route paths) and record it in `CLAUDE.md`; remove the template demo screens (`index.tsx`, `explore.tsx`) and the `reset-project` script, and decide whether to keep the template's other extras (`AGENTS.md`, `.claude/`, `.vscode/`, `react-native-web`, `expo-glass-effect`), listing the choice in the commit message; set `app.json` `name` "Shot Pocket", `slug` "shot-pocket", `ios.bundleIdentifier` "com.devonpeet.shotpocket", `ios.supportsTablet` false, `ios.infoPlist.ITSAppUsesNonExemptEncryption` false (skips the export-compliance prompt on every upload), `orientation` "portrait", `userInterfaceStyle` "automatic"; install `expo-build-properties` and set its `ios.enableSceneSupport: true` plugin option (see Environment; needs `expo@>=57.0.23`); install `expo-sqlite expo-image expo-haptics expo-constants` via `npx expo install` and keep the template's `@expo/ui`; add scripts `lint` (`expo lint`), `typecheck` (`tsc --noEmit`), `test` (`jest`); add `eslint-config-expo`, the `jest-expo` preset and `@testing-library/react-native` (the template ships none of them); one smoke test renders the tab layout.
- **Success:** the three gates pass on buildhost; `npx expo export -p ios` completes (proves Metro bundling without a Mac); `git status` shows only the listed files plus the kept template files.
- **Depends on:** nothing. **Parallel with:** P3, P5.

### P2 — Release install on both phones (Devon, Mac) · Thu night–Fri noon, merged with P9

- **Goal:** put the P9 release build on both phones over USB; this is the one step that cannot run from buildhost, and it happens at the end because day-to-day iteration runs in Expo Go and the iOS Simulator (see Dev loop).
- **Files:** none committed (maybe a bundle id change in `app.json`).
- **Steps:** on the Mac record `xcodebuild -version` and `node --version`; `git pull`; rsync `pack/` from buildhost; `npm ci`; `npx expo prebuild -p ios --clean`; enable Developer Mode on both phones (Settings → Privacy & Security → Developer Mode, restart); plug in Devon's phone, run `npx expo run:ios --device --configuration Release`, pick the team for automatic signing when asked; repeat with W's phone (automatic signing registers the device on the team). TestFlight (Xcode Archive → TestFlight Internal Only) is optional, for over-the-air installs later. Record the minutes from `run:ios` start to app open, because that sets how late a Friday fix can ship.
- **Success:** the P9 build opens on both iPhones **in airplane mode** (proving the Release JS bundle is embedded and no dev server is involved), and the turnaround minutes are recorded.
- **Depends on:** P1, and the C0/C1 simulator Release build having already confirmed `enableSceneSupport` and the Release configuration. **Gates:** P9's build, which is installed by this step, and P10.

### P3 — Image normalize pipeline (buildhost, Python) · Wed–Thu

- **Goal:** `source_images/` → gitignored `pack/` per the manifest contract.
- **Files:** `scripts/pack_build.py` (uv inline deps `pillow`, `pillow-heif`), `scripts/tests/test_pack_build.py`, `scripts/tests/fixtures/` (3–4 tiny generated images, including one with EXIF orientation 6 and one PNG; a HEIC fixture only if a tiny one can be generated with pillow-heif), `pack/` outputs (gitignored, never committed).
- **Steps:** walk `source_images/` (top level plus one level of subfolders, ignoring dotfiles); open each with Pillow after `register_heif_opener()`; skip unreadable files with one stderr line each and a final count, and exit non-zero if zero images were produced; hash the source bytes for the id; `exif_transpose`, convert to RGB, resize, save WebP; skip re-encoding when the output exists and the id is unchanged (idempotent); write `manifest.json` (sorted) and `images.ts`; delete orphaned webps whose id left the manifest, printing each; print a summary (count, total MB, largest file).
- **Expected sizes:** four 1024 px Commons images at WebP q80 gave 1000 px images averaging 97.7 KB (36–146 KB) and 300 px thumbnails averaging 13.0 KB (7.5–20 KB), so a pack is about 3.4 MB for 30 images and 9.1 MB for 80; q75/q70 will be somewhat smaller, and real phone photos with fine detail may run larger.
- **Success:** Python gates pass; tests cover orientation, PNG with alpha, duplicate bytes, empty folder (non-zero exit), unreadable file (skipped and counted), rerun idempotence (no file mtimes change), orphan cleanup; a real run on Devon's folder prints the summary and the total pack size is under 20 MB.
- **Depends on:** nothing for code; the real run needs `source_images/` (test images first, the full set Wed night). **Parallel with:** P1, P5.

### P4 — DGX tagging (buildhost, Python) · Thu

- **Goal:** promote `scripts/spikes/dgx_tag_spike.py` into `scripts/pack_tag.py`, which writes `pack/tags.json`.
- **Spike evidence:** `auto-vision` resolved to `swift-flash-next-vllm`; `response_format: {"type":"json_object"}` worked at temperature 0; 8/8 calls returned vocab-valid JSON, identical across reruns; median 2.6 s, max 2.9 s per 1024 px image, no 503s. With the tags-contract glosses the ring close-up came back `details`, couple = couple portraits, group = family formals, candid = reception. `people_count` came back couple 3, group 28, rings 0, candid 12–15, unchecked against ground truth; cues are sometimes generic. The sample is 4 Commons images rerun twice, and the glosses may over-claim `details` on hand-heavy shots, so check the histogram on the real set.
- **Files:** `scripts/pack_tag.py`, `scripts/tests/test_pack_tag.py`, `pack/tags.json` (gitignored, never committed); leave the spike file in place.
- **Steps:** read `pack/manifest.json`; send each full webp (already ≤1000 px) as a `data:image/webp;base64` `image_url` part to `POST https://example-host.example.invalid:8444/v1/chat/completions` with `model: auto-vision`, `temperature: 0`, `response_format: {"type":"json_object"}`; include the moment glosses and the `people_count` wording from the tags contract, and ask for a specific, physical posing cue (hands, gaze, distance) rather than a mood word; validate against `vocab` with the spike's `validate` logic; **on HTTP 503, retry with backoff (5 s, 15 s, 45 s, then 60 s up to a 10-minute total) printing "503: no vision model resident, waiting" each time, then exit non-zero with the count tagged so far**; on any other non-200 or an invalid response, retry once, then record the id as failed and continue; write `tags.json` after every successful image (atomic temp-file rename) so a crash loses nothing; never overwrite `source: "manual"`; skip already-tagged ids unless `--retag`; `--only <id>` for spot fixes; the final summary prints tagged / skipped / failed counts and a per-moment histogram so Devon can eyeball skew.
- **Success:** Python gates pass; tests use `httpx.MockTransport` for 200-valid, 200-invalid-vocab, 503-then-200, 503-forever (exits non-zero, partial file intact), manual-entry preservation and the atomic write; a real run tags the whole pack with zero failures, and the ring close-up (`scripts/spikes/img/rings.jpg`, if present) comes back `details`.
- **Depends on:** the P3 manifest contract (code can start against fixtures before P3's real run). **Parallel with:** P6.

### P5 — Checklist importer (buildhost, TypeScript) · Wed–Thu

- **Goal:** the couple markdown (plus `extras.md`) → `content/events/sample-event/event.json`.
- **Files:** `scripts/import-checklist.ts`, `src/domain/checklistImport.ts` (pure parser), `src/domain/types.ts` (Event, List, Item, PackManifest, Tags, Register, Doc, SyncState types — this phase owns the file), `src/domain/__tests__/checklistImport.test.ts`, `content/events/sample-event/event.json`, `content/events/sample-event/extras.md` (X1..Xn).
- **Steps:** implement the parser per the event contract (tolerate the doc's escaped `\#`, trailing double-space line breaks, `**bold**` ids and the `·` separator); the CLI runs with node's built-in type stripping (`node scripts/import-checklist.ts <md> <eventId> [extras.md]`, node 26 on buildhost), maps appendix letters to list titles via the fixed map, computes `seedHash`, writes pretty JSON, and prints per-list counts.
- **Success:** TS gates pass; tests assert 34 appendix items from the real the couple file with lists A=14, B=11, C=9, list titles from the fixed map, X items parsed from `extras.md`, that `A12` has label "Matron of honor" and people "Guest-Peet", that `A0` has people null, that `C` carries the "Every photo includes Guest." note, and that a duplicate id, an orphan bullet and an empty doc each throw with the offending line.
- **Depends on:** P1 for the TS toolchain (if P1 isn't done, write the parser and tests and run the gates once P1 lands). **Parallel with:** P3.

### P6 — CRDT domain state and storage (buildhost, TypeScript) · Thu morning

- **Goal:** the shared-state CRDT, its projections and the persistence adapter as pure, fully unit-tested TypeScript, no UI.
- **Files:** `src/domain/hlc.ts` (HLC now/receive/serialize, injectable clock), `src/domain/crdt.ts` (register map, `set`, `merge`, `changedKeys(a, b)`), `src/domain/eventDoc.ts` (seed → registers, seed merge by `seedHash`, commands: set status (open/done/later), add/edit/delete/move item (move writes one `order` midpoint; also used by VoiceOver Move up/down), add/rename/delete list, mark/unmark used, clear used poses, reset checklist to original, set device name, undo-as-new-write including undo of a reset; projection to lists, items split into active and Waiting, progress per list, used set, who-checked initial), `src/domain/poses.ts` (poses-doc overrides, effective tags, filter by moment/look, hide used, shuffle with injectable random, untagged bucket), `src/storage/kv.ts` (`KvStore` interface, `expo-sqlite/kv-store` adapter, in-memory adapter), `src/storage/useDocs.ts` (hook: load sync on mount, write sync on every command, error banner state; separate `useUiState` for the per-device key), `src/pack/index.ts` (typed loader for `pack/manifest.json`, `pack/tags.json`, `pack/images.ts`, `content/events/*/event.json`), tests under `src/domain/__tests__/` and `src/storage/__tests__/`; adds dev dependency `fast-check`.
- **Steps:** keep everything pure and immutable; `useDocs` must call `setItemSync` inside the same handler as the command (not in a `useEffect`), because an effect can be lost if the app is killed between render and commit; corrupt JSON in storage → keep the raw string under `<key>:corrupt:<ts>`, start from seed, raise the banner; storage throw → banner, keep in-memory state; generate `app:deviceId` on first launch.
- **Success:** TS gates pass; fast-check properties prove merge is commutative, associative and idempotent over random register maps, and that two replicas applying random command sequences then exchanging state in either order converge to identical projections; unit tests cover HLC monotonicity under a clock that jumps backwards, receive advancing the local clock, seed init identical on two device ids, seed merge (new seed item appended, tombstoned seed item not resurrected, user edits untouched), check-vs-uncheck conflict resolves to the later write, delete-vs-edit resolves by time, undo, used/undo, reset then undo restoring every prior value, Later then Restore keeping the original `order`, done → Later → Restore landing as open, per-list progress, filter combinations including an empty result, untagged images, override precedence, unknown pose ids ignored, corrupt-JSON recovery, and a write-then-reload round trip through the in-memory adapter.
- **Depends on:** P1, P5 (types). **Parallel with:** P4. Write `hlc.ts` and `crdt.ts` first and push them early, because P11 imports `crdt.ts`.

### P7 — Pose book UI (buildhost, TypeScript) · Thu afternoon

- **Goal:** the Poses tab and full-screen viewer.
- **Files:** `app/(tabs)/poses.tsx`, `app/pose/[id].tsx`, `src/features/poses/PoseGrid.tsx`, `src/features/poses/FilterBar.tsx`, `src/features/poses/TagEditSheet.tsx`, `src/ui/UndoToast.tsx` (this phase owns it; P8 and P9 import it), tests under `src/features/poses/__tests__/`.
- **Steps:** 3-column `FlatList` grid of thumbnails via `expo-image`; filter chips (moment row and look row, single-select each, "All" default, chips from `vocab`, plus "Untagged" only when untagged poses exist) anchored at the bottom above the tab bar; a "Hide used" toggle and a "Shuffle" button that reorders the grid (a new random seed stored as `shuffleSeed` in the per-device UI key, so the shuffled order survives a cold start; "Shuffle" again reshuffles); used images show dimmed with a check when not hidden; the viewer is a horizontal paging list over the current filtered list, full image `contentFit="contain"`, cue text below, the circular check button (68 pt, Design rules) that toggles used and shows the "Marked used · Undo" toast (auto-dismiss at 5 s), 72 pt edge tap zones, a 3 pt progress bar and the header "7 / 18 · moment · unused", and an "Edit tags" button opening `TagEditSheet` (moment single-select, looks multi-select up to 3, cue text) that writes registers to `poses:doc:v1`; persist filter, hide-used and `viewerPoseId` in the per-device UI key so a cold start reopens where Devon was; an empty filter result shows "No unused poses here" with a "Show used" button; the grid count line reads "N of M unused · the couple" (plus "· shuffled").
- **Success:** TS gates pass; RNTL tests: chip tap filters the grid, marking used hides it under hide-used and undo restores it, the empty state renders, a tag edit changes which chip an image matches; **manual check** (Expo Go on Devon's iPhone or the iOS Simulator; the P2 Release install is the final check): scroll, filter, open, mark used, force-quit from the app switcher, relaunch → same filter, used marks intact.
- **Depends on:** P6; a real `pack/` or P3's fixture pack. **Parallel with:** P8 (disjoint files; P8 waits only for `UndoToast.tsx`, or stubs it).

### P8 — Checklist UI with focus mode and G1–G5 (buildhost, TypeScript) · Thu afternoon

- **Goal:** the Checklist tab with first-class lists, focus mode showing one list and its progress, G1–G5, the Waiting pill, VoiceOver row actions, and offline add/edit/delete/reorder, all per Design rules.
- **Files:** `app/(tabs)/checklist.tsx`, `src/features/checklist/ListSwitcher.tsx`, `src/features/checklist/ChecklistList.tsx` (the `@expo/ui` `Host` + `List`), `src/features/checklist/ItemRow.tsx`, `src/features/checklist/WaitingPill.tsx`, `src/features/checklist/ItemEditSheet.tsx`, `src/features/checklist/ListEditSheet.tsx`, `src/features/checklist/checklistActions.ts` (pure mapping from gestures, accessibility actions and `onMove` indices to P6 commands, so it is unit-testable without native views), tests under `src/features/checklist/__tests__/` (a Jest mock for `@expo/ui/swift-ui` that renders children and exposes the action props).
- **Steps:** a bottom-anchored `ListSwitcher`, a 5-way segmented control "All · A · B · C · X" whose segments each show the letter and `done/total` (~52 pt tall), directly above "Hide done" and shown only once a list is focused (the first-ever visit lands on the overview without it); picking a list sets `focusListId` and shows **only that list's items** under the header; "All" shows the A11 overview cards (see Design rules). Each list renders as a `List` `Section` of active items (`List.ForEach` with `onMove`) followed by a "Waiting" `Section` (its own `List.ForEach`, no `onMove`, so a drag cannot cross into it). Rows ≥64 pt, label large and people smaller beneath, done shown by a gold check and strike-through, who-checked 22 pt disc at the trailing edge on done and later rows (A10). **G1:** `onTapGesture` on the whole row toggles done, with `expo-haptics` light-impact feedback (Later also light; a row lifting for reorder medium). **G2:** `SwipeActions.Actions edge="leading" allowsFullSwipe` with one action, "Later" (or "Restore" on a Waiting row). **G3:** `SwipeActions.Actions edge="trailing" allowsFullSwipe={false}` with Delete (red, outermost) and Edit. **G4:** long-press drag via `List.ForEach onMove`, mapped by `checklistActions.ts` to one `order` write; if `onMove` needs edit mode on device, add a small "Reorder" toggle (approved by Devon as the G4 fallback) that sets `environment('editMode','active')` (same component, about an hour; an accepted exception to G4's no-edit-mode rule). **G5:** Delete from the swipe or the bottom of `ItemEditSheet` writes a tombstone and shows the 5 s "Deleted · Undo" toast. **A20:** attach Later/Restore, Edit, Delete, Move up and Move down as VoiceOver row actions through `checklistActions.ts`. **Waiting pill:** show "Waiting · N ↓" above the switcher (and above the Undo toast), hidden while a row is lifted, while the focused list's Waiting section is off-screen; tap scrolls to it. `ItemEditSheet` edits label, people and list per A18; `ListEditSheet` adds, renames and deletes (when empty) lists. Record the first visible item id per focus as `checklistAnchorItemId` (via `scrollPosition`/`onAppear`, debounced 300 ms) and restore it on mount. Show example pose thumbnails on an item only if `examplePoseIds` is non-empty. All edits go through P6 commands, so they are CRDT writes.
- **Success:** TS gates pass; tests (on `checklistActions.ts` and the mocked list): focusing A shows only A items and A's progress, tap toggles done and again reverts, Later moves an item to Waiting and Restore brings it back as open at its original position, `onMove([2], 0)` writes one `order` between the right neighbours, Move up/down write one `order`, Delete writes a tombstone and Undo clears it, a Waiting item cannot be targeted by `onMove`, add item lands in the focused list, a new user list appears in the switcher; **manual on-device check (iOS 27):** tap checks with a haptic; full swipe right sends a row to Waiting and full swipe right on it restores it; the Waiting pill appears when Waiting is below the fold; swipe left shows Edit + Delete and a full left swipe does **not** delete; long-press lifts and drags without an edit mode; VoiceOver offers the row actions; focus C, check C5, lock, use the Camera app for a minute, unlock → still focused on C at the same place; force-quit and relaunch → same.
- **Depends on:** P6, P5 content. **Parallel with:** P7, P11.

### P11 — Relay server and deploy (buildhost, TypeScript on Bun, Docker) · Thu midday–afternoon

- **Goal:** the relay endpoint contract running on buildhost behind Caddy at `relay.example.com`, with its tests.
- **Files:** `server/handler.ts` (pure `handle(request: Request, store: Store, key: string): Promise<Response>` implementing the contract, importing `../src/domain/crdt.ts`), `server/store.ts` (file store with atomic writes and corrupt-file quarantine; in-memory store for tests), `server/main.ts` (`Bun.serve` glue, reads `SHOTPOCKET_API_KEY`, `SHOTPOCKET_DATA_DIR`, `PORT`; refuses to start if the key is missing or shorter than 32 chars), `server/tsconfig.json` (Bun types, kept out of the app's tsconfig so Bun and React Native globals don't clash), `server/Dockerfile` (`oven/bun:1`, copies `server/` and `src/domain/`), `server/.env.example` (variable names only), `server/__tests__/handler.test.ts`; outside the repo (not committed here): `/srv/apps/docker/shotpocket-relay/docker-compose.yml` and its `.env`.
- **Steps:** implement the contract; log one line per request (method, eventId, status, `fromDevice`, ms) and every storage error to stdout for `docker logs`; write the compose file per Relay deploy facts (publish `127.0.0.1:8787:8787`, `/data` volume, `env_file: .env`); Devon generates the key once (`openssl rand -base64 48 | tr '+/' '-_' | tr -d '='`) and puts the same value in `/srv/apps/docker/shotpocket-relay/.env` on buildhost and `.env.local` on the Mac; deploy in the Relay deploy facts order; then from each phone on cellular (Wi-Fi off) open `https://relay.example.com/healthz` in Safari and see "ok", and from buildhost `curl -H "Authorization: Bearer $KEY" https://relay.example.com/v1/events/sample-event/state` returns empty registers while a request without the header returns 401.
- **Success:** TS gates pass; handler tests cover 401 without or with a wrong key, 400 for a bad eventId and for a register missing `t`, 413 over 512 KB, GET of an unknown event returning empty docs, PUT merging two devices' conflicting states to the later write, PUT idempotence (same body twice → same stored state), the poses doc shared across two event ids, and corrupt-file quarantine; the deploy checks above pass.
- **Depends on:** P6's `crdt.ts`. **Parallel with:** P7, P8.

### P14 — Relay client auto-sync (buildhost, TypeScript) · Thu evening

- **Goal:** both phones converge automatically whenever either has a network path, with no UI beyond the Event screen line.
- **Files:** `src/sync/relayClient.ts` (GET/PUT per the contract with 8 s timeout; returns the parsed `SyncState` or a typed error: `offline` / `unauthorized` / `misconfigured` / `server`), `src/sync/useAutoSync.ts` (debounced push 1.5 s after writes, pull on mount / `AppState` active / every 12 s while foregrounded, single-flight, merge-then-persist), `src/sync/syncStatus.ts` (last success time and last error kind, for the Event screen), `app.config.ts` (wraps `app.json`; exposes `EXPO_PUBLIC_SHOTPOCKET_RELAY_URL` and `EXPO_PUBLIC_SHOTPOCKET_API_KEY`), `.env.example`, tests under `src/sync/__tests__/`.
- **Steps:** wire `useAutoSync` in the root layout; on response, merge into the current local docs (not the pre-request snapshot) and persist with `setItemSync`; advance the HLC past received stamps (P6 `receive`); `offline` and `server` errors never raise an alert and only add "· no signal" to the Event screen line; `unauthorized` and `misconfigured` show in red on the Event screen.
- **Success:** TS gates pass; tests with a mocked `fetch` and fake timers: a local write triggers exactly one PUT after 1.5 s of quiet, foregrounding triggers a GET, the 12 s interval stops in the background, a write made while a request is in flight survives the merge, an offline error changes nothing but the status line, a 401 sets `unauthorized`, and two simulated phones talking to the real `server/handler.ts` with the in-memory store converge after interleaved offline edits; the manual on-device check is in P10.
- **Depends on:** P6, P11 (contract, and a deployed URL for the device check). **Parallel with:** P7, P8 tail.

### P9 — Integrate, Event screen, release build (buildhost then Mac) · Thu night–Fri morning

- **Goal:** a release build with real content on both phones.
- **Files:** `app/event.tsx` (active event name and date, pack stats "N poses · M tagged · built <date>", storage status, device id with the editable device name whose first letter is the marker (approved, not drawn on canvas), "Shared with: W's iPhone", the "Last synced …" line per Design rules, "Clear used poses" and "Reset checklist to original" each behind a scope-naming action-sheet confirm (A15) followed by an Undo toast (A19); resets are CRDT writes, so they also propagate; no event switching, since v1 has one event), `src/ui/ErrorBanner.tsx`, `src/ui/theme.ts` (A1 tokens), app icon and splash in `assets/`, `app.json` (icon/splash, `version`/`buildNumber` bump).
- **Steps:** wire the top-right gear in both tabs to `event`; render the storage error banner app-wide; default `app:activeEventId` to `sample-event` when absent; run all gates; commit and push; on the Mac pull, rsync `pack/` from buildhost, make sure `.env.local` holds the relay URL and key, `npm ci`, `npx expo prebuild -p ios --clean`, then do P2 (`npx expo run:ios --device --configuration Release` on each phone over USB).
- **Success:** TS gates pass; on both phones the Release build launches **in airplane mode on its first launch** and shows every pose and all checklist items.
- **Depends on:** P4, P7, P8, P14, and P11 deployed. **Merged with P2**, which installs this build.

### P10 — Airplane-mode rehearsal (Devon, both phones) · Fri by 15:00

- **Goal:** prove the acceptance signal before the wedding.
- **Steps:** both phones in airplane mode for the whole run; 15 minutes of real flows: filter to couple portraits → Shuffle → open → circular check → undo; switch to Checklist → focus A → tap A1–A5 → swipe A6 right to Waiting and back → long-press-drag A7 above A6 → swipe left on A8 → Delete → Undo → Add shot → lock → use the Camera app for 2 minutes → unlock; force-quit → relaunch → confirm both tabs restore; edit one pose's tags; on the other phone (still offline) uncheck A2, mark a different pose used and edit A3's label. **Sync check:** turn airplane mode off on phone D only, open the app, wait 15 s; then on phone W only; then open D again → both phones show identical checks, Waiting items, order, used marks, the tag edit and the A3 label, with the later of the conflicting A2 writes winning and D/W initials on checked rows. Finally clear used poses and reset the checklist to original (so Saturday starts clean), let both phones sync, and verify.
- **Success:** no step made Devon want to reach for Notes; any blocker becomes a fix-forward commit and one more P9/P2 build if the P2-measured turnaround fits before the freeze; otherwise it is written down and lived with.
- **Depends on:** P9.

## Schedule to Saturday

| Day | buildhost (agents) | Devon |
|---|---|---|
| **Wed 10-07** evening | P1, P3 code, P5 in parallel; P3 real run on test images; C0/C1 simulator build confirms `enableSceneSupport` and Release | drop test images, then the full set, into `source_images/`; install Expo Go on both phones; enable Developer Mode on both phones (for P2) |
| **Thu 10-08** morning | P3 full run, P4, P6 (`hlc.ts` + `crdt.ts` pushed first) | spot-check `pack/` thumbnails and the tag histogram; generate the API key into `/srv/apps/docker/shotpocket-relay/.env` and the Mac's `.env.local` |
| **Thu 10-08** midday–afternoon | P7, P8 and P11 in parallel; P11 deploy step | `/healthz` from both phones on cellular |
| **Thu 10-08** evening | P14, then P9 code | rsync `pack/` to the Mac; P9 and P2: first real USB Release build on both phones Thursday night |
| **Fri 10-09** morning | fixes from Thursday's build | P9/P2 release build installed on both phones by 12:00, P10 rehearsal (including the sync check) by 15:00 |
| **Fri 10-09** 17:00 | **code freeze** (rehearsal dinner evening) | last build installed on both phones |
| **Sat 10-10** | — | open the app at home on Wi-Fi on both phones: Event screen shows N poses, 34 + X items and "Last synced just now"; check `/healthz` on cellular; go |

The relay's ~1 day (server and tests 3 h, client loop 3–4 h, deploy 1 h) fits because P11 runs beside P7/P8 on Thursday afternoon (disjoint files, only `crdt.ts` shared and finished first) and P14 is a Thursday-evening slice ahead of P9; if Thursday slips, P14 is the first thing that moves to Friday morning.

## Cut line

Drop in this order if behind, and stop cutting as soon as the schedule fits:

1. Example pose thumbnails on checklist items. **Cut (D5, 2026-10-07).**
2. User-created lists (keep editing items in the seed lists A, B, C, X).
3. Shuffle.
4. In-app tag edit (fall back to editing `tags.json` with `"source":"manual"` on buildhost before the last build).
5. Who-checked D/W markers.
6. G2 Later/Waiting (keep G1 tap and G5 delete/undo).
7. **Automatic relay sync (P14 client, then P11 server)** — last to go; dropping it loses nothing structural, because the CRDT model stays and the transport can ship after the wedding without a migration.

**Reorder (G4) is off the cut line**, because it comes free with `@expo/ui`'s `List.ForEach onMove` (one `order` write per drag); if P8 falls back to the gesture-library list, reorder goes back on the cut line at position 1. **Never cut:** bundled offline pack, moment and look filters, used mark with undo, checklist tap-to-check with undo, **focus mode on one list with its progress**, add, edit and delete items with undo, **the CRDT state model (HLC registers, tombstones, merge)**, state restored after a cold start, the storage error banner, and the Release build on both phones by Friday 17:00.

## Edge and error paths

- Empty `source_images/` or all unreadable → `pack_build.py` exits non-zero; P3 owns it.
- DGX 503 / partial tagging → backoff, partial `tags.json` kept, non-zero exit; untagged images still show in the app under "Untagged".
- Filter yields nothing → explicit empty state "No unused poses here" with a "Show used" button.
- Storage throws or JSON is corrupt → visible banner, corrupt copy kept, seed restart; never silent.
- New build with changed seed → append-only merge; with a changed pack → unknown used ids ignored but kept.
- Checklist anchor item deleted → fall back to its list header, then the top; focused list deleted (possibly by the other phone) → fall back to "All".
- Phones diverge while offline → each converges on its next successful push/pull; the Event screen's "Last synced" line shows how stale it is.
- Conflicting writes (check on one phone, uncheck on the other) → the later HLC wins; a phone with a skewed clock is bounded by HLC receive, and both phones normally take network time when they last had signal.
- Relay unreachable, timing out or 5xx → no alert, "· no signal" on the Event line, retried on the next trigger; 401 or missing URL/key → red line on the Event screen, because that is a build bug.
- A write made while a request is in flight → the response is merged into current local state, so it survives; a lost response → the next PUT carries it again (idempotent).
- Relay storage corrupt → quarantined and restarted empty; the next push from either phone restores full state.
- Delete then Undo on one phone while the other edits the item → registers resolve by time; the undo is a fresh write and wins over older edits.
- Drag reorder on both phones at once → each drag writes only the moved item's `order`, so both moves survive.
- Both phones add an item at the same time → distinct `u-<device>-…` ids, both kept.

## Pre-mortem

- **The build never reached W's phone** (Developer Mode off, device not registered) → Developer Mode is enabled early, and P2 (Thursday night, merged with P9) installs on both phones with plenty of Friday margin, with TestFlight as an optional second route.
- **The phones disagreed at family formals and nobody knew which was right** → CRDT merge with property tests, automatic push/pull whenever either phone has signal, the "Last synced" line on the Event screen, and the P10 offline-then-online sync rehearsal.
- **Sync silently never worked** because the key or URL was missing from the Mac's `.env.local` → the red "Sync not configured / key rejected" line, P11's 401 curl check, and P10's sync check before the freeze.
- **Devon lost their place mid-family-formals after a lock** → sync writes in handlers, anchor-by-item-id restore, and the P8 lock/camera/unlock manual check.
- **The tags were wrong in a way that hid the right poses** (ring shot under ceremony) → the moment glosses in the prompt, a per-moment histogram to eyeball, the "All" default filter, and the in-app tag edit.

## Not verified

- SDK 57 with `enableSceneSupport: true` building with Xcode 27.0 on macOS 27.0.1 and launching in the iOS 27.0 simulator (C0 settles it) and on iOS 27.0.1 devices (P2 settles it).
- Whether `@expo/ui` (SwiftUI List, SwipeActions, onMove) works inside Expo Go for SDK 57 (C0 settles it), and if not, whether a development build on the simulator is the iteration surface for P8.
- Whether Expo Go from the App Store supports SDK 57 on iOS 27 (C0 settles it).
- That `npx expo run:ios --device --configuration Release` with automatic signing registers W's phone and installs without TestFlight on iOS 27 (P2 settles it), and how long the development-signed install stays valid.
- Per Gemini only: minimum Xcode 26.4+ and iOS 16.4+ deployment target for SDK 57 and EAS default image `macos-tahoe-26.5-xcode-26.6`; on macOS 27 `Simulator.app` was replaced by `DeviceHub.app` and `npx expo run:ios` against the simulator broke ("Can't determine id of Simulator app"), fixed in Expo CLI per the SDK 58 beta changelog (simulator only, not `--device`).
- Whether Hermes on RN 0.86 exposes a `WebAssembly` global (only matters if SD1 is reopened for Automerge).
- That Yjs `Y.Map` resolves concurrent sets by client-id order rather than by time (from memory, not the docs).
- That `@expo/ui`'s `List.ForEach onMove` gives long-press drag **without** edit mode on iOS 27 (Apple's drag article says yes; a Gemini pass said edit mode is needed; P8's device check settles it, with the editMode toggle as the fallback).
- That custom `SwipeActions` on a row replace the delete swipe SwiftUI synthesizes from `.onDelete` (`ListForEachView.swift` always attaches `.onDelete`), so a full left swipe cannot delete (P8 device check).
- How `@expo/ui` rows expose custom VoiceOver actions (A20); if the package has no hook for them, P8 reports it rather than dropping the actions.
- That `@expo/ui` views can be mocked well enough in Jest for the list tests; if not, the tests stay on `checklistActions.ts` and the device check carries the gestures.
- That `EXPO_PUBLIC_*` variables from `.env.local` are inlined into the SDK 57 Release bundle on the Mac.
- That `oven/bun:1` runs `server/` importing `../src/domain/crdt.ts` unchanged inside the container, with the compose build context set as in Relay deploy facts.
- That a sync payload stays in the tens of KB for this event (estimated from ~50 items × ~6 registers plus tens of poses).
- TestFlight processing time and the internal-tester flow (optional).
- That `expo-sqlite/kv-store` `setItemSync` is durable when iOS kills a suspended app immediately after a write (P8's manual check is the evidence; the API's existence is verified).
- WebP sizes for the real, detailed photos (P3's summary measures them).
- Tag quality on the real image set, and that the `details` gloss does not over-tag hand-heavy shots (P4's histogram).
