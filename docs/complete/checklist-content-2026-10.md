---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: low
risk: low
depends_on: []
related:
  - docs/todo/wedding-shot-companion-plan.md
  - docs/reference/the couple Wedding Schedule and Shots.md
---

# Checklist content (importer, event.json, extras)

The the couple shot list is parsed from the reference markdown plus a hand-authored `extras.md` into the committed `content/events/sample-event/event.json`: 63 items in lists A 15, B 11, P 15, C 10, X 12 (45 in P5, `c857805`; P and the Private dance added 2026-10-09, D32a). Contract: the spec's "Event and checklist" section.

## Why

- **Why it mattered:** family groupings get lost inside a long day-schedule doc; each appendix becomes a first-class list that focus mode can show alone.
- **Settled — fail loudly on any unrecognized line inside a list** (with `source:line`), because a silently short or mis-sectioned checklist is the worst failure here; lines outside list sections (schedule body, TOC, Appendix D, a trailing base64 image) are ignored.
- **Settled — list titles from a fixed map, not the appendix headings**, because the headings are long and carry extra wording.
- **Settled — event name and date from a fixed `EVENT_META` map in the CLI**, because v1 has one event and event management is a non-goal; an unknown event id errors.
- **Settled — list X is 11 grouped items** (bride details, groom details, reception details, entrances, first dances, toasts, cake cutting, father–daughter, mother–son, bouquet toss, sparkler send-off), because 34 + 11 = 45 matches the canvas's "N/45"; detail lists sit after the colon, so they render in the smaller people line (Devon can edit in-app).
- **Settled — `seedHash` is the SHA-256 of the compact JSON without it**, written with no timestamps, so a rerun is byte-identical and phones can tell a changed seed.
- **Settled — the CLI runs on node's built-in type stripping**, not a build step, so it needs no `node_modules` and ran before the scaffold existed.

## What exists

- `src/domain/checklistImport.ts`: pure parser (`parseChecklist`, `buildEvent`); tolerates escaped `\#`, trailing double-space breaks, `**bold**` ids and the `·` separator.
- `src/domain/types.ts`: the shared data-contract types (event, pack manifest, tags, CRDT registers, `SyncState`, UI state) used by the app and the relay.
- `scripts/import-checklist.ts`: `node scripts/import-checklist.ts <md> <eventId> [extras.md] [--check]`; prints `A 15 · B 11 · P 15 · C 10 · X 12 · total 63`; `--check` exits 1 with `event.json is stale` when the committed file differs.
- `content/events/sample-event/extras.md` (list X) and `content/events/sample-event/event.json` (committed).
- Tests: `src/domain/__tests__/checklistImport.test.ts` (real the couple file counts, A12/A0/B10/C note spot checks, every error with its line number) and `eventJsonDrift.test.ts` (runs the CLI with `--check`, so a hand edit to `event.json` or the sources fails Jest).

## How to run and verify

- Regenerate after editing the reference doc or `extras.md`: `node scripts/import-checklist.ts "docs/reference/the couple Wedding Schedule and Shots.md" sample-event content/events/sample-event/extras.md`, then commit `event.json`. A changed seed reaches phones only through a new build, and merges append-only (new seed items appear; edits and deletions on the phones survive).
- `npm test` covers the parser and the drift check.

## Gotchas

- **Node type stripping rules:** the runtime import carries the `.ts` extension, type-only imports use `import type`, and the parser uses no enums, namespaces or parameter properties. `tsc` accepts the `.ts` specifier only because `tsconfig.json` sets `allowImportingTsExtensions: true`. Node's `MODULE_TYPELESS_PACKAGE_JSON` warning is harmless; do not add `"type": "module"` to `package.json`, because the ESLint and Metro/Babel configs are CommonJS.
- Tests that read files use the `/** @jest-environment node */` docblock under the jest-expo preset.
