# Wedding shot companion — PRD

**Status:** built 2026-10-07/08 (every area live-verified in the iOS Simulator); the device install, phone review and rehearsal are open in [INDEX](INDEX.md) · **First event:** the the couple (Guest) wedding, Saturday the wedding date · **Spec:** [architecture, contracts and design rules](wedding-shot-companion-plan.md) · **Screens:** [design canvas v13](https://claude.ai/artifact/canvas-id) is the approved screen spec; this PRD does not restate layouts.

## Who it's for and the problem

Devon is a semi-pro / hobbyist photographer with aphantasia who shoots friends-and-family events with a Canon R6 III / R6 I / RP and a DJI Mavic 3; Devon's wife Guest sometimes shoots alongside. At the venue they use their iPhones one-handed, often with a camera in the other hand, in sunlight, with bad or no signal. The cameras and drone are context only; nothing integrates directly with them.

At these weddings, Notes/Docs and memory fail in two ways:

1. **Pose blank (primary):** with aphantasia, standing with the couple after the ceremony without visual references makes it hard to invent the next pose. Inspiration has to be in situ on the phone — real images, not imagined ones, and not line drawings.
2. **Checklist friction (secondary, ships in full):** family groupings and detail shots the couple wants are easy to lose when the list lives inside a bigger day-schedule doc — navigate to the right spot, lock the phone for a shot, unlock, and land in the wrong place.

Generic docs are "okay"; a purpose-built offline companion should beat them at wedding pace with bad signal.

## Goal

A phone companion that stays in flow during the day: an offline pose book plus a dedicated shot checklist, shared between both phones, reusable across future events, with Saturday's wedding as the first real artifact — fixable, not a throwaway.

## Requirements

### Pose book (primary)

- Browse a pool of real reference images quickly.
- Filter by **moment** and **look** (people-count folds into moment); untagged images stay reachable.
- Mark a pose used to drop it from the active pool, with undo; unmarked poses stay in the pool for reuse.
- Shuffle the grid order for fresh ideas; open any pose full-screen and swipe to the next, with a short physical posing cue when one exists.
- Fix a pose's tags on the phone.

### Shot checklist (secondary, full build)

- A dedicated checklist surface, not buried in the day schedule.
- Each schedule section is a first-class list (A Bride side, B Groom side, C Combined family, X Details & moments); focus mode shows one list and its progress, so shooting bride-side shows only A.
- Fast check-off that survives lock → pocket → unlock without losing place.
- Defer a shot to later and bring it back; add, edit, reorder and delete shots offline, with undo instead of confirms for single items.
- ~~Optional example pose images per item.~~ Cut for Saturday (Devon D5, 2026-10-07): no v1 screen can set them.
- Content: family groupings and the detail and moment shots the couple cares about, seeded from the [the couple schedule](../reference/the couple%20Wedding%20Schedule%20and%20Shots.md).

### Two-phone sync

- Checks, list and item edits, used marks, tag overrides and device names sync between Devon's and Guest's phones automatically: no sync button, no pending count.
- Phones not syncing while neither has signal is expected; they merge correctly when either gets signal, with the later tap winning per field.
- Each phone shows who checked a row (D or W): on first launch each phone asks "Name this phone" once, the first letter of the name is its marker, and the name stays editable on the Event screen.

### Offline and intake

- Everything in the companion works with no signal, from the first launch.
- Devon drops a folder of images (own past shoots plus curated web refs; tens expected; HEIC is fine) into the gitignored `source_images/`; the build pipeline produces offline-sized images and tags. Acquiring images is out of scope.

## Settled decisions

- **Platform: two iPhones on iOS 27.0.1, USB Release install from Devon's Mac**, because both users are on iPhone, Devon already has an Apple developer account, and USB avoids TestFlight on the critical path (TestFlight optional).
- **D11 — Expo (React Native, TypeScript) for Saturday**, because the whole gate loop runs on buildhost where the agents work, while Swift would serialize every compile through the Mac.
- **Pose pack and checklist seed bundled into the binary**, because it is the only way "fully offline" holds from the first launch with no install-time download; EAS Update is rejected because it routes assets through Expo's servers and needs network to fetch.
- **AI tagging on the local DGX vision model**, because tagging every image by hand is the largest hidden job before Saturday, and wrong tags can be fixed in-app.
- **Tag vocabulary: 8 moments, 5 looks to start**, expanded later from the real image set.
- **Shared state is a CRDT** (per-field last-writer-wins registers with a hybrid logical clock and tombstones), because it makes "diverge offline, merge later" safe in any order.
- **Server-only sync through a homelab relay** on public HTTPS behind Caddy with one shared API key, because live sync with zero signal is not needed, it is about a day of work, and neither phone needs Tailscale; the key is extractable from the app, which is accepted because the blast radius is someone editing a wedding checklist.
- **No peer-to-peer sync**, because server-only meets the need and iOS suspends local P2P sessions when the app backgrounds.
- **Homelab is the only server; no user accounts.**
- **One event in v1, keyed by event id** (`sample-event`), with per-event used marks and checklist and a shared pose pool, because Saturday needs one event and keying by id avoids a migration later.
- **Design (canvas v13, approved):** black-and-gold dark-first theme, thumb-zone controls, gestures G1–G5, confirms only for whole-event resets with Undo everywhere else, VoiceOver row actions as the accessible path; the rules code must enforce are in the spec's Design rules.
- **Native SwiftUI list look (Devon D4):** "lets stay with the native list until we test it at the end to make sure it's acceptable": the system lift preview, white swipe-button text and a count-only Waiting pill (SwiftUI `List` ignores scroll position) ship pending Devon's phone review.
- **The storage banner never moves the tabs (Devon D7):** "it should take space from the list views in the middle", so it sits under each screen's header.
- **Saturday fallback (O1):** if the app fails, Devon shoots from an Apple Note holding `docs/reference/jn-fallback-note.txt` plus a Photos album of poses.

## Non-goals

- Perfect forever-architecture before Saturday.
- Online-first with offline as a nice-to-have.
- Thinning the checklist to Notes quality to save time (both halves ship).
- The builder scraping or collecting inspiration images.
- Replacing a pro studio workflow, couple-facing galleries, or camera/drone integration.
- Event management UI in v1.

## Acceptance signal

After the wedding:

1. The pose book and checklist both did the jobs above offline, on both phones.
2. Opening the companion between shots felt natural — Devon never preferred falling back to Notes because this got in the way.

The Friday airplane-mode rehearsal (P10 in [the MVP test runbook](../MVP_Test_Runbook.md)) is the pre-wedding check of both.

## After the wedding

- **D12 — iCloud vs homelab relay, then Swift vs Expo:** decide whether CloudKit (`CKSyncEngine` + a zone-wide `CKShare`, no server of ours, background push) replaces the relay; if it does, native Swift is the natural home and the Swift vs Expo question follows. Inputs: [native vs Expo and sync research](../research/native-vs-expo-and-sync.md).
- **Event management:** create, switch and archive events.
- **Homelab pack download** for future events instead of rebuilding the binary.
- **Richer tag vocabulary** from the real image set.
- **Peer-to-peer** only as a possible add-on over whichever server option wins.
- **iOS 27 SwiftUI `reorderable()`** if the app moves to Swift.
