---
status: backlog
created: 2026-10-08
updated: 2026-10-08
impact: med
effort: low
risk: low
depends_on:
  - device-install-and-rehearsal.md
related:
  - docs/todo/wedding-shot-companion.md
  - docs/research/native-vs-expo-and-sync.md
---

# After the wedding

Decide what Shot Pocket becomes after the couple, and catch up the dependency floats deferred by the build-week cooldown. The product options (D12 iCloud vs relay then Swift vs Expo, event management, pack download, a richer tag vocabulary, peer-to-peer, `reorderable()`) are the PRD's "After the wedding" section, which stays their one home.

## Why

- **Why it matters:** the app was built as a fixable first artifact, not a throwaway; the PRD's acceptance signal ("Devon never preferred falling back to Notes") decides what is worth keeping.
- **Why tracked, not started:** nothing here helps Saturday, and D12 needs the wedding as evidence.

## Plan

- [ ] 1 Write down how the day went against the PRD's acceptance signal, plus the phone review outcomes
- [ ] 2 Decide D12 (iCloud vs homelab relay, then Swift vs Expo) with the [native vs Expo and sync research](../research/native-vs-expo-and-sync.md); split each chosen PRD follow-up into its own todo
- [ ] 3 Once the 7-day cooldown passes (about 2026-10-13), `npm update` so the `~57.0.0` Expo ranges float to the current patches and `npx expo install --check` comes back clean; rerun the gates and a simulator build
