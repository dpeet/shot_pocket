# Wedding shot companion — PRD

**Status:** ready for plan  
**Audience:** Devon (semi-pro / hobbyist photographer; aphantasia) shooting friends-and-family events, starting with a wedding this week.

---

## Problem

At friends-and-family weddings, Notes/Docs and memory fail in two ways:

1. **Pose blank (primary):** With aphantasia, standing with the couple after the ceremony without visual references makes it hard to invent the next pose. Inspiration has to be *in situ* on the phone — real images, not imagined ones.
2. **Checklist friction (secondary but in scope):** Family groupings and detail shots the couple wants are easy to lose when the list lives inside a bigger day-schedule doc — navigate to the right spot, lock the phone for a shot, unlock, and land in the wrong place.

Generic docs are “okay”; a purpose-built offline companion should beat them under wedding pace and bad cell signal.

## Goal

A phone companion that stays **in flow** during the day: offline pose/inspiration book + dedicated shot checklist, reusable across future events, with this Saturday’s wedding as the first real artifact (fixable, not a throwaway wreck).

## Who it’s for

- **Primary user:** Devon, shooting with Canon R6 III / R6 I / RP and DJI Mavic 3, on phone at the venue.
- **Not for:** Replacing a full pro studio workflow, couple-facing galleries, or online-only inspiration browsing at the venue.

## Scope

### Pose / inspiration book (primary)

- Browse a pool of reference images quickly.
- Check off a used idea to remove it from the active pool (or leave unchecked to reuse later).
- Filters v1: **moment** + **look** only (people-count folded into moment); expand tags later from the real image set.
- Works fully offline once preloaded.

### Shot checklist (secondary, full build)

- Dedicated checklist surface — not buried in the day schedule.
- Fast checkoff that survives lock → pocket → unlock without losing place.
- Optional example images per checklist item.
- Content model: family groupings (bride/groom + parents, grandparents, aunts/uncles, siblings, etc.) and detail shots the couple cares about.

### Image intake

- Devon supplies a folder (own past shoots + curated web refs). Acquisition is out of scope.
- Builder processes for offline performance (e.g. long-edge &lt;1000px webp + thumbnails) — pipeline details belong in plan/build.

## Non-goals

- Perfect forever-architecture before Saturday.
- Online-first experience with offline as a nice-to-have.
- Thinning the checklist to Notes-quality to save time (both halves ship).
- Builder scraping/collecting inspiration images.
- Enumerating every offline edge case beyond: **everything in the companion works with no signal.**

## Constraints

- **Fully offline** at the venue (bad cell is expected).
- **Ease of use is the main quality bar** — extension of tools in hand, not a flow-breaker between shots.
- Saturday-ready first artifact; destination is reusable; don’t make something wildly hard to fix.
- Stack (native / Expo / offline web) left to plan — problem statement does not require a specific tech.

## Acceptance signal

After the wedding:

1. Pose book and checklist both did the jobs above offline.
2. Opening the companion between shots felt natural — never preferred falling back to Notes because this got in the way.

## Open questions (non-blocking for plan)

- Exact moment/look vocabulary for Saturday’s pack.
- Checklist authoring workflow (couple vs Devon; last-minute adds).
- Phone platform and delivery shape.
- Whether short text pose cues on images are needed (tentative).
- Pool size for the first event pack.

## Why (settled forks)

- Pose blank over list-miss as primary pain — biggest sting at sister’s wedding; checklist still ships in full.
- No scope compromise — enough time for pose book + purpose-built list.
- Reusable destination, Saturday first artifact — not a pure throwaway, not polish-before-ship.
- Filters start at moment + look only — expand from pictures later.
- Checklist must be its own surface with place-stable checkoff — schedule stays elsewhere.
- Offline means the whole product, not a subset.
- Image folder dump by Devon; builder owns offline-oriented derivatives.

