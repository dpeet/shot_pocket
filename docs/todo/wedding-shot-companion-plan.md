# Shot Pocket spec — architecture, data contracts, sync and design rules

The durable spec for the app as built (Expo SDK 57 app on two iPhones, Bun relay on buildhost). It was the build plan for the the couple wedding (the wedding date); the phases, schedule and gate logs are retired, and what each area built, where it lives and why lives in the completed docs under `docs/complete/` (indexed from `AGENTS.md`). **Inputs:** [PRD](wedding-shot-companion.md) (requirements and settled product decisions), [the couple schedule and shots](../reference/the couple%20Wedding%20Schedule%20and%20Shots.md), [design canvas v13](https://claude.ai/artifact/canvas-id) (approved screen spec; where this doc differs, this doc wins), [native vs Expo and sync research](../research/native-vs-expo-and-sync.md), [list-view patterns research](../research/list-view-patterns.md).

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

- **Pack and checklist seed are bundled in the binary:** Metro static `require` of each webp (via the generated `pack/images.ts`), JSON imported as modules. Any content change (new images, re-tags) needs a new Mac build and USB install; the in-app tag edit covers Saturday. The manifest contract is shaped so a later homelab download into `Paths.document` drops in without schema changes.
- **`ios/` and `android/` are gitignored**, because `expo prebuild` regenerates them (Continuous Native Generation).
- **Local storage:** `expo-sqlite/kv-store`, synchronous API (`getItemSync`/`setItemSync`), one JSON document per key; domain logic is pure TypeScript over a `KvStore` interface, with an in-memory adapter for tests.
- **Navigation:** Expo Router, routes under `app/`. Two bottom JS tabs (Poses, Checklist), a full-screen modal route `pose/[id]` for the viewer, and a gear at the top right opening the stack screen `event`. `app/index.tsx` restores the last tab.
- **Checklist list:** `@expo/ui` SwiftUI `List` (`SwipeActions` for G2/G3, `List.ForEach onMove` for G4). Fallback if it ever fails on device: `react-native-gesture-handler` `ReanimatedSwipeable` plus `react-native-reorderable-list` (reorder then rejoins the cut line at position 1).
- **Images:** `expo-image` for webp thumbnails and full images.
- **Toolchain:** npm with `min-release-age=3` in `.npmrc`; ESLint via `eslint-config-expo`, `tsc --noEmit` for the app plus `tsc --noEmit -p server`, Jest with `jest-expo` and RNTL 14; Python scripts are uv inline-dependency scripts checked by ruff, ty and pytest. Gate commands are in `AGENTS.md`.

## Design rules for code

Design canvas v13 is the screen spec; the rules below are the ones code enforces. A-numbers are the canvas handles. Items marked **(review)** are open for Devon's phone review in [phone-experience-review](phone-experience-review.md).

- **Theme (A1):** black and gold, dark-first, following iOS appearance; tokens in `src/ui/theme.ts`.
- **Thumb zone (A2, A13):** primary controls (tab bar, list switcher, filter chips) sit at the bottom. "Add shot" and the settings gear sit top right, vertically centred against the title block on both tabs; the subtitle wraps rather than truncating.
- **Checklist header:** title, `when`, `where`, note and progress; a focused list's large title is "List C" with the list name beneath it. No sync status outside the Event screen.
- **Row gestures G1–G5:**
  - **G1 tap row** toggles open ↔ done, whole-row hit area, light haptic, no confirm; a tap on a Waiting row marks it done.
  - **G2 swipe right (leading)** = "Later": the row moves to the "Waiting" group at the bottom of its own list; on a Waiting row it is "Restore", which brings it back as open at its original position (A16). Full swipe executes.
  - **G3 swipe left (trailing)** = Delete (outermost) + Edit; full swipe disabled, so a stray full left swipe never deletes **(review: device check)**.
  - **G4 long-press** lifts and drags to reorder with no edit mode; Waiting is its own section, so a drag cannot cross into it.
  - **G5 delete** lives in the left swipe and at the bottom of the item edit sheet; both show a ~5 s "Deleted · Undo" toast, never a confirm.
- **Native list look (Devon D4, accepted pending phone review):** the SwiftUI `List` shows its own lift preview and gap (no gold outline or drop line), swipe buttons render white text on a tint, and the lift haptic is the system's own drag feedback **(review)**.
- **Waiting pill (as built, Devon D8):** "Waiting · N ↓" shows centred above the switcher (above the Undo toast) while the focused list's Waiting header is off screen. It is count-only: its tap cannot scroll, and it stays visible during a drag, because SwiftUI `List` ignores `scrollPosition` and exposes no lift event **(review)**.
- **Confirms (A15):** only whole-event resets confirm, via a native action sheet naming the scope ("Clear used marks on N poses?", "Reset checklist to original?"); the destructive button is system red, Cancel is gold. Every single-item action uses Undo only.
- **Undo after reset (A19):** a confirmed reset still shows an Undo toast **(review: the toast covers "Clear used poses" for 5 s)**.
- **Undo toast rules:** one toast per screen, a new one replaces it; ~5 s for every state change; switching list focus clears it.
- **Haptics:** light impact on done, used and Later; warning notification once when the storage banner appears **(review: device check)**.
- **VoiceOver (A20):** swipe buttons are the row's custom actions (Later/Restore, Edit, Delete); Move up and Move down are extra trailing buttons rendered only while a screen reader is on **(review: device check)**.
- **Item edit sheet (A18):** edits label, people and list; the selected list's title sits under the "LIST" label; no status selector.
- **Sizes:** minimum target 44 × 44 pt; checklist rows 64 pt; viewer check button 68 pt round.
- **Pose viewer (A5, A17):** the round check button bottom right toggles used (gold when used); Shuffle reorders the grid and never jumps to a random pose; the header shows "7 / 18" over "moment · unused".
- **Who checked (A10):** done and Later rows show a 22 pt disc at the trailing edge with the initial of the phone that last set the status; this phone is a hollow ring with a muted letter, the other phone a filled disc with a bright letter. No disc while the setter is unnamed. The initial is in the row's accessibility label.
- **Device name:** a first-launch native "Name this phone" prompt (asked once per device) and an editable field on the Event screen; the first letter is the who-checked marker.
- **Overview (A11):** "All" is an overview of list cards (title, time · place, `done/total`, progress bar, next unchecked shot or "N waiting on someone" / "All done", "· N waiting" suffix). The first visit lands on the overview with "Tap a list to focus it" and no switcher; later visits reopen the last focused list.
- **Event screen:** "Sat the wedding date · N/45 shots · N poses used" (only poses in the pack count); "Shared with" the paired phone; one quiet "Last synced 4:52 PM · 14 min ago" line plus "· no signal" when offline; device name; Pose pack, Pack built, Saving OK/Failing, App build; then the two resets. No sync button or pending count anywhere, and nothing about sync on other screens. "Last synced" turns red only for a rejected key, other 4xx, missing config or a storage-disabled sync.
- **Storage banner (Devon D7):** a red "Not saving — screenshot this" card that never auto-dismisses, rendered in flow under each screen's header (Poses, Checklist, viewer, Event), so it takes space from the middle content and never moves the tab bar or bottom controls **(review: placement)**.
- **Hide done:** applies to the focused list only and sits directly below the switcher.

### Design tokens and interaction details

System font (SF Pro) only; dark is the designed default and follows iOS appearance (`userInterfaceStyle: automatic`); gold is the one accent, reserved for done, used, selected and the primary action.

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#0B0B0B` | `#FAFAF7` | Screen ground |
| `surface` | `#161616` | `#FFFFFF` | Bars, cards, sheets |
| `raised` | `#222222` | `#EFEFEA` | Toasts, pressed, placeholder tiles |
| `line` | `#3A3A3A` | `#D9D9D2` | Borders, unselected chips |
| `hairline` | `#2A2A2A` | `#D9D9D2` | 1 px dividers, tab bar top |
| `text` | `#F2F0EA` | `#1A1A1A` | Primary text |
| `text-muted` | `#ABA69C` | `#5C5850` | People, captions, meta |
| `ringIdle` | `#6E6E6E` | `#A8A49B` | Open status ring, self who-checked ring |
| `accent` | `#D9B95B` | `#D9B95B` | Gold: done, used, selected, primary fill |
| `accent-ink` | `#141006` | `#141006` | Text on gold fill |
| `accent-text` | `#D9B95B` | `#7A5F12` | Gold as text (Save, Undo, tab) |
| `later` | `#8DB8F2` | `#2459A8` | Later status ring and label |
| `danger` | `#FF7A6B` | `#B3261E` | Destructive text and fill |
| `danger-fill` | `#6B1F17` | `#B3261E` | Error banner fill |
| `dangerText` | `#FFE9E5` | `#FFE9E5` | Banner text |
| `scrim` | `rgba(0,0,0,0.6)` | `rgba(0,0,0,0.35)` | Sheet scrim |

- **State is never colour-only:** done = filled gold circle + check + strikethrough; later = blue ring + clock + "Later" text; used pose = 45% opacity + check badge.
- **Type scale (SF Pro, points; Dynamic Type up to xxxLarge):** large title 34/700 · viewer cue 20/500 · primary button 19/700 · row label 17/600 · body and chip 15/500–600 · meta and tag 13/500 · tab label 11/600.
- **Spacing and radii:** spacing 4 · 8 · 12 · 16 · 20 · 24 · 32; screen gutter 16 (lists 20); pose grid 3 columns, 6 gap, 12 gutter, 3:4 tiles; radii chip 22, tile 10, input and segment 12, card 14, primary button 16, sheet 14 top.
- **Touch:** pressed state is one step lighter (surface to raised) for 120 ms; selected chip or segment is gold fill with ink text, unselected is bg fill with a 1 px line border.
- **Header count lines (count first, x/y; Devon chose this on 2026-10-08, D1):** Poses "N/M unused · the couple", with "· shuffled" appended while a shuffle is active; Checklist overview "N/M done · the couple".
- **Viewer:** 72 pt left and right edge tap zones also page (inside each page, so they don't swallow swipes); 3 pt progress bar; the viewer stays black in light mode.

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

- `id` is the first 12 hex chars of the SHA-256 of the **source file bytes**, so it stays stable across renames and reruns; used marks and tag overrides key on it. Duplicate source bytes collapse to one entry (logged).
- `sourceName` is the POSIX path relative to `source_images/` (`sub/x.jpg` for a subfolder file); `images` is sorted by it.
- Full images: long edge 1000 px, WebP q75; thumbnails: long edge 300 px, q70; orientation applied, alpha flattened onto white, ICC profile kept, EXIF stripped (no GPS in the binary); never upscaled.
- `pack/images.ts` is generated alongside: `export const packImages: Record<string, { full: number; thumb: number }> = { "<id>": { full: require("./img/<id>.webp"), thumb: require("./thumb/<id>.webp") }, … }`, because Metro bundles only static `require` paths.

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
      "model": "qwen3.8-flash-next",
      "taggedAt": "2026-10-08T15:10:02Z"
    }
  }
}
```

- `moment` is exactly one vocab value; `looks` is 0–3 vocab values; `peopleCount` is metadata only (not a filter); `cue` is optional text shown under the full image; `model` is whatever the DGX router reports, not assumed.
- `source` is `"ai"` or `"manual"`; a rerun of `pack_tag.py` never overwrites a `"manual"` entry and skips tagged ids unless `--retag`.
- Manifest images with no tag entry show under "Untagged" (a chip shown only when such poses exist) and stay in the unfiltered pool. Tag entries for ids not in the manifest are kept and ignored.
- The vocab lives in this file, so the app's filter chips come from `vocab` and a vocabulary change is a data change. `pack_tag.py --init` writes a vocab-only file, because tsc, Jest and Metro all import it.
- **Moment glosses the tagging prompt includes:** getting ready = hair, makeup, dressing, people preparing; details = close-ups of objects where no person is the subject (any tight crop on hands, rings or objects is details even if a hand is in frame); first look = the couple's first private reveal; ceremony = vows, processional, recessional, officiant, aisle, anyone walking the aisle including a parent walking the bride; family formals = posed family groups; wedding party = bridesmaids and groomsmen; couple portraits = the two of them alone; reception = dancing, toasts, entrances, cake cutting, guests, send-off. `people_count` = "visible faces/people in the frame; 0 if none"; `cue` = one specific physical posing direction (hands, gaze, distance, body angle), under 15 words, not a mood word.

### Event and checklist — `content/events/<eventId>/event.json` (written by `import-checklist.ts`)

Each the couple appendix becomes a first-class **list** (the unit of focus mode): A → "Bride-side photos", B → "Groom-side photos", C → "Combined family photos", X → "Details & moments" (titles from a fixed map in the importer, not the longer appendix headings). The importer parses each `# **APPENDIX A/B/C: …**` heading into a list, the following `**H:MM** at [Place](…)` line into `when`/`where`, any text after it into `note`, and each `- [ ] **A12** · Label: People` bullet into an item keeping the the couple id. List X is hand-authored in `content/events/sample-event/extras.md` under a `# X` heading with the same bullet syntax. Appendix D and the schedule body are not checklist items.

```json
{
  "schemaVersion": 1,
  "eventId": "sample-event",
  "name": "Guest",
  "date": "the wedding date",
  "seedHash": "<sha256 hex of this file minus seedHash>",
  "lists": [
    { "id": "A", "title": "Bride-side photos", "when": "1:00", "where": "the venue", "note": null, "order": 1 },
    { "id": "C", "title": "Combined family photos", "when": "4:35", "where": "the venue", "note": "Every photo includes Guest.", "order": 3 },
    { "id": "X", "title": "Details & moments", "when": null, "where": null, "note": "From the day schedule", "order": 4 }
  ],
  "items": [
    { "id": "A12", "listId": "A", "label": "Matron of honor", "people": "Guest-Peet", "order": 12, "examplePoseIds": [] }
  ]
}
```

- Counts: A 14 (A0–A13), B 11 (B0–B10), C 9 (C1–C9), X 11 (X1–X11), total 45. `order` is the id's numeric suffix; `label` is the text before the first `:` and `people` the text after it (null with no colon).
- `examplePoseIds` stays `[]` (example thumbnails were cut, Devon D5).
- The importer fails loudly (non-zero exit, `<source>:<line>: <reason>`) on a duplicate id or list heading, a bullet outside a list, an unrecognized line inside a list, an id whose letter differs from its list, an empty list, or zero items.

### Shared state — CRDT register maps

Shared state is a state-based CRDT: a flat map from a field key to a last-writer-wins register. Two documents exist in the kv store: `event:<eventId>:doc:v1` (lists, items, item status, used marks, device names for that event) and `poses:doc:v1` (tag overrides, shared across events because the pose pool is shared).

```json
{
  "schemaVersion": 2,
  "docId": "event:sample-event",
  "seedHash": "…",
  "registers": {
    "list/A/title":      { "v": "Bride-side photos", "t": "000000000000000:00000:seed" },
    "item/A12/status":   { "v": "done",            "t": "001791652323000:00000:d-7k2q" },
    "item/u-7k2q-lq3k9z/label":   { "v": "Grandma Guest with all cousins", "t": "001791652400000:00001:d-7k2q" },
    "item/u-7k2q-lq3k9z/deleted": { "v": false,    "t": "001791652400000:00002:d-7k2q" },
    "pose/3f9c2a7b1e04/used":     { "v": true,     "t": "001791660000000:00000:d-m3xa" }
  }
}
```

- **Keys:** `list/<id>/{title,when,where,note,order,deleted}`, `item/<id>/{listId,label,people,order,examplePoseIds,deleted,status}` (status `"open"|"done"|"later"`), `pose/<poseId>/used` and `device/<deviceId>/name` in the event doc; `pose/<poseId>/{moment,looks,cue}` in the poses doc. `validateRegisterMap` enforces this grammar (`list|item|pose|device/<id>/<field>`), which also rejects `__proto__`. Every user-editable field is its own register, so concurrent edits to different fields both survive.
- **Timestamp `t`:** a hybrid logical clock serialized as `<wall ms, 15 digits>:<counter, 5 digits>:<deviceId>`, so string comparison is the total order. On a local write `wall = max(now, last wall)` and the counter increments when wall does not advance (at 100000 it rolls the wall); on merge the local clock advances past every received `t`. At load the clock is re-seeded from the newest stamp in either doc.
- **Merge:** per key keep the register with the greater `t`, ties broken by canonical JSON of `v`; commutative, associative and idempotent, so full-state exchanges in any order converge.
- **Device id:** `d-` + 4 random base36 chars, generated on first launch and stored at `app:deviceId`; user-added ids are `u-<device suffix>-<base36 ms>`, bumped until unused.
- **Seed:** registers written from `event.json`, including `status: "open"` and `deleted: false` for every seed item and list, carry `t = 000000000000000:00000:seed`, so any user edit beats the seed and both phones produce identical seed registers. A build with a changed `seedHash` writes seed registers only for absent keys.
- **Deletes are tombstones:** `deleted: true` is another register. Every edit, status change and move also force-writes `deleted: false`, so a later edit beats an earlier delete.
- **Undo** writes new registers restoring prior values with fresh stamps and never rewinds the map; undo of an add writes the tombstone.
- **Reset checklist** force-writes every seed key with a fresh stamp (even when unchanged) and tombstones every user-added list and item live on this phone; it leaves used marks and device names alone. **Clear used poses** writes `used: false` for every used mark.
- **Order:** user-added items get `max active order + 1` or the midpoint to the next neighbour; a drag or VoiceOver Move writes only the moved item's `order` (midpoint, or first − 1 / last + 1). A Later item keeps its `order`, so Restore returns it to its slot. Lists and items sort by `(order, id)`.
- **Status:** `done`, `later` (Waiting group) or `open`. Tap toggles open ↔ done and turns later into done; Later sets later; Restore always sets **open**.
- **Projection:** pure functions turn a register map into the view (`lists[]` with active and Waiting items, per-list progress, `usedPoseIds`, effective tags = poses-doc override ?? `tags.json`, who-checked initial from the status stamp's device id and the first letter of `device/<id>/name`). Pose ids missing from the manifest are kept but ignored.
- **Per-device UI state (never synced):** `ui:<eventId>:v1` = `{ tab, focusListId, poseFilter: { moment, look }, hideUsed, hideDone, checklistAnchorItemId, viewerPoseId, shuffleSeed }`, plus `app:activeEventId`, `app:deviceNamePrompted` and `sync:lastSuccessAt`. `focusListId` is `null` for the first-ever visit and `'__all__'` for the overview chosen from the switcher; `shuffleSeed` 0 means unshuffled.
- **Writes:** every command calls `setItemSync` synchronously inside the action (not in an effect). A write throw raises the sticky storage banner while in-memory state still updates; a read throw on a doc key starts that doc from seed in memory and disables writes to it for the session; corrupt JSON is copied to `<key>:corrupt:<ms>` before the seed restart (and the original is left alone if the copy fails).

## Sync design

Sync is server-only and automatic: each phone works on its own copy, and the CRDT merge makes the order and repetition of exchanges irrelevant. Each exchange carries full state (a seeded the couple body is about 23 KB).

### Relay endpoint contract (v1)

```
GET  /healthz                         → 200 "ok"            (no auth, no data)
GET  /v1/events/{eventId}/state       → 200 SyncState        (empty registers if the event has no file yet)
PUT  /v1/events/{eventId}/state       body SyncState → server merges into stored state, persists, → 200 merged SyncState
SyncState = { "schemaVersion": 1, "eventId": "sample-event", "fromDevice": "d-7k2q",
              "docs": { "event": { "registers": { …key: { "v": …, "t": "…" } } }, "poses": { "registers": { … } } } }
Errors: 401 missing/wrong key · 400 bad eventId (^[a-z0-9-]{1,64}$), bad JSON, schemaVersion, a register without a valid t, or a body eventId missing or different from the path · 413 body > 512 KiB · 500 storage failure (logged)
```

PUT is idempotent (merge), so retries and duplicate pushes are harmless and the server keeps no per-device bookkeeping; the server never stamps or rewrites registers, so its clock does not matter; `fromDevice` is logged only. Auth is one shared key sent as `Authorization: Bearer <key>`, compared as SHA-256 digests in constant time. The poses doc is shared across event ids.

### Client engine rules

- **Config:** the URL and key come from `EXPO_PUBLIC_SHOTPOCKET_RELAY_URL` and `EXPO_PUBLIC_SHOTPOCKET_API_KEY` in the Mac's gitignored `.env.local`, inlined into the bundle at build time. A missing value or a malformed URL is `misconfigured`.
- **Triggers:** push (PUT full state) 1.5 s after the last local write; pull (GET) on start, on `AppState` → `active`, and every 12 s while foregrounded; one request in flight at a time, 8 s timeout.
- **Ahead check (C4 D3):** after a pull, push only if this phone holds registers the relay lacks; this also re-sends a failed push or a previous session's edits, with no dirty flag.
- **Background flush (C4 D4):** a pending debounced push is sent immediately when the app backgrounds.
- **Pause on 401/4xx (C4 D5):** `unauthorized` and other 4xx (`rejected`) stop the loop until the next foreground.
- **Merge into current state:** every response is merged into the current local docs (writes made during the request survive) and persisted with `setItemSync`.
- **Errors:** network errors, timeouts, 5xx and a 200 whose body is not a `SyncState` (captive portal) are `offline`/`server`: no alert, "· no signal" on the Event line, retried on the next trigger. `unauthorized` ("Sync key rejected"), `rejected` ("Sync rejected (HTTP 400)"), `misconfigured` ("Sync not configured") and a storage-disabled sync ("Sync off · storage error") show red on the Event screen.

## Scope

**Cut line** (drop in this order if behind, stop as soon as the schedule fits):

1. Example pose thumbnails on checklist items. **Cut (Devon D5, 2026-10-07).**
2. User-created lists (keep editing items in A, B, C, X).
3. Shuffle.
4. In-app tag edit (fall back to `"source": "manual"` entries in `tags.json` on buildhost before the last build).
5. Who-checked D/W markers.
6. G2 Later/Waiting (keep G1 tap and G5 delete/undo).
7. Automatic relay sync (client, then server); the CRDT model stays, so the transport can return without a migration.

**Reorder (G4) is off the cut line**, because it comes free with `@expo/ui`'s `List.ForEach onMove`; if the checklist falls back to the gesture-library list, reorder goes back on at position 1.

**Never cut:** bundled offline pack, moment and look filters, used mark with undo, checklist tap-to-check with undo, focus mode on one list with its progress, add, edit and delete items with undo, the CRDT state model (HLC registers, tombstones, merge), state restored after a cold start, the storage error banner, and the Release build on both phones.

## Edge and error paths

- Empty `source_images/` or all unreadable → `pack_build.py` exits non-zero; one unreadable file is skipped and counted.
- DGX 503 / partial tagging → backoff, partial `tags.json` kept, non-zero exit; untagged images still show under "Untagged".
- Filter yields nothing → "No unused poses here" with a "Show used" button.
- Storage throws or JSON is corrupt → visible banner, corrupt copy kept, seed restart; never silent.
- New build with a changed seed → append-only merge; with a changed pack → unknown used ids kept but not counted or shown.
- Focused list deleted (possibly by the other phone) → overview. Checklist anchor item gone or hidden → top of the list (the scroll anchor is inert anyway, see Waiting pill).
- Phones diverge offline → each converges on its next successful push/pull; the "Last synced" line shows staleness.
- Conflicting writes → the later HLC wins; a skewed clock is bounded by HLC receive. A far-future clock pushes the shared clock forward until real time catches up (accepted, no skew cap).
- Relay unreachable or 5xx → quiet "· no signal"; 401, other 4xx or missing config → red Event line.
- A lost PUT response → the next pull's ahead check re-sends it. Relay storage corrupt → quarantined, restarted empty, refilled by the next push.
- Delete then Undo on one phone while the other edits → registers resolve by time; the undo is a fresh write.
- Concurrent drags → each writes only its item's `order`, so both survive; identical concurrent moves into one slot tie and sort by id (accepted; the next drag fixes it).
- Both phones add an item at once → distinct `u-<device>-…` ids, both kept.
- Reset on one phone while the other holds an unsynced user-added item → that item survives the reset (accepted; sync both phones before and after a reset).
