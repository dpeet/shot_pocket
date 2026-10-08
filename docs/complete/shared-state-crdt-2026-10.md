---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: med
risk: med
depends_on: []
related:
  - docs/todo/wedding-shot-companion-plan.md
---

# Shared state (HLC, CRDT, event and poses docs, storage)

The shared-state core both phones and the relay stand on: a hybrid logical clock, a per-field last-writer-wins register CRDT, the event and poses document commands and projections, a synchronous kv adapter, one app-wide docs store with React hooks, and the typed pack loader (P6: core `d15eb0f`, rest `f1ce922`). Contract: the spec's "Shared state — CRDT register maps".

## Why

- **Why it mattered:** two phones diverge offline at a venue with no signal and must merge correctly in any order; "the later tap wins per field" is the product rule (PRD).
- **Settled — hand-rolled LWW registers + HLC + tombstones over Yjs and Automerge (SD1):** the state is a few hundred scalar registers with no collaborative text, the merge is about 40 lines that property tests prove, it is plain JSON for the kv store and the relay, and it adds no dependency. Rejected Yjs (`Y.Map` concurrent sets resolve by client-id order, not time, so a later uncheck can lose; recalled from memory, not the docs) and Automerge (needs `/slim`, Metro package exports and a `WebAssembly` global Hermes on RN 0.86 may lack). Yjs would be the pick if free-text collaboration ever appears.
- **Settled — later write wins per field, including check vs uncheck and delete vs edit (SD2)**, because at a wedding the most recent tap reflects reality.
- **Settled — equal-`t` tie-break on canonical JSON of `v`:** a fast-check property found `{t:""}` with different values non-commutative, and it is real: two builds with different seed text stamp the same key `…:seed`, so without the tie-break phones on different builds never converge.
- **Settled — every edit force-writes `deleted: false`:** pure per-field LWW would leave an item deleted after the other phone's later edit, contradicting SD2; the cost is one extra register per tap.
- **Settled — reset writes every seed key fresh, with no reset epoch:** a reset then beats any earlier offline edit on the other phone and loses to any later one; an epoch register would be new protocol for an action run once per event. Accepted residual: a user-added item the other phone has not yet synced survives the reset, so sync both phones before and after a reset.
- **Settled — seed includes `status: "open"` and `deleted: false`**, so reset is uniform and a missing status never needs a special case.
- **Settled — `setItemSync` inside the action, never in an effect**, because iOS can kill a suspended app between render and commit.
- **Settled — a read failure disables writes to that key for the session**, because a transient read glitch must not let the next tap overwrite the real doc with seed plus one edit; a device-id read failure disables both docs and sync, so nothing is stamped with a throwaway id. Corrupt UI state resets quietly (no banner), because losing a filter loses no shot data.
- **Settled — one framework-free store (`docsStore.ts`) under thin hooks**, because every screen must share one copy and the sync engine must reach it outside React; the provider is optional (tests inject a memory store, the app uses a lazy sqlite singleton).
- **Settled — the HLC is re-seeded from the newest stored stamp at load** instead of persisting the clock, because every stamp the phone issued is already in the docs.
- **Accepted POC debt:** float `order` midpoints exhaust precision after about 50 inserts at one spot; identical concurrent moves tie and sort by id; a far-future phone clock drags the shared clock forward (no skew cap).

## What exists

- `src/domain/hlc.ts` (stamps, `tick`, `observe`, `createHlc`), `src/domain/crdt.ts` (merge, `writeRegisters` with forced keys and undo, `changedKeys`, `validateRegisterMap` with the key grammar; type-only imports so Bun imports it unchanged), `src/domain/eventDoc.ts` (seed, commands, `projectEvent`), `src/domain/poses.ts` (tag overrides, effective tags, filters with an `UNTAGGED` sentinel, mulberry32 `seededShuffle`).
- `src/storage/kv.ts` (`KvStore`, lazy `expo-sqlite/kv-store` adapter, memory adapter with `failNext`), `src/storage/docsStore.ts` (load, actions, health, `getSyncDocs`, `applyRemote`, `onLocalWrite`), `src/storage/useDocs.ts` (`DocsProvider`, `useDocs`, `useUiState`, `useStorageHealth`).
- `src/pack/index.ts`: validates and exports the bundled manifest, tags, image requires and event seed (`pack`, `getEventSeed`).
- Tests under `src/domain/__tests__/` and `src/storage/__tests__/`, fixtures in `src/domain/__fixtures__/domainFixtures.ts`: fast-check properties (merge commutative, associative, idempotent; HLC strictly increasing under backwards clocks; two-replica convergence over random command sequences, 200 runs, passed once at 20000), plus reset-vs-offline-edit, undo of adds, equal-order determinism, corrupt and failed-storage recovery, write-then-reload, and payload size (33 KB with 30 used poses and 30 overrides).
- Live proof (C3 simulator run, Release): a used mark, a filter, list focus and a check survived `simctl terminate` and relaunch.

## How to verify

- `npm test` (the properties run in the normal suite). The real-sqlite path is exercised only in a Release build (Jest cannot run it); see `docs/reference/verify-harness.md`.

## Gotchas

- **`expo-sqlite/kv-store` throws `NativeDatabase is not a constructor` under Jest** when called (importing is fine), so the adapter touches `Storage` only inside its methods and every test injects `createMemoryKvStore()`; a test that forgets fails loudly.
- **`pack/tags.json` must exist before tsc, Jest or Metro run**, because `src/pack/index.ts` imports it statically (`pack_tag.py --init` writes one).
- fast-check: `import * as fc from 'fast-check'` (a default import trips `import/no-named-as-default-member`). RNTL 14 `renderHook`, `rerender` and `unmount` are async: `await renderHook(...)`, `await act(...)`.
- Fixtures live in `__fixtures__/`, not `__tests__/`, because jest-expo runs every file under `__tests__` as a suite.
