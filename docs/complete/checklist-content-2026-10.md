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
---

# Checklist content (importer, event.json, extras)

The shot list for the original wedding (October 2026) is parsed from a markdown schedule plus a hand-authored `extras.md` into `event.json`: 63 items in lists A 15, B 11, P 15, C 10, X 12 (45 in P5, `1fc091f`; P and the private dance added 2026-10-09, D32a). The public repo ships a fictional sample event under `content/events/sample/`, while private events live under gitignored `content/events/private/`. Contract: the spec's "Event and checklist" section.

## Why

- **Why it mattered:** family groupings get lost inside a long day-schedule doc; each appendix becomes a first-class list that focus mode can show alone.
- **Settled — fail loudly on any unrecognized line inside a list** (with `source:line`), because a silently short or mis-sectioned checklist is the worst failure here; lines outside list sections (schedule body, TOC, Appendix D, a trailing base64 image) are ignored.
- **Settled — list titles from a fixed map, not the appendix headings**, because the headings are long and carry extra wording.
- **Settled — event name and date from `meta.json` beside the markdown sources**, because v1 bundles one event at build time and event management is a non-goal; an unknown or mismatched event id errors.
- **Settled — list X is 11 grouped items** (bride details, groom details, reception details, entrances, first dances, toasts, cake cutting, father–daughter, mother–son, bouquet toss, sparkler send-off), because 34 + 11 = 45 matches the canvas's "N/45"; detail lists sit after the colon, so they render in the smaller people line (Devon can edit in-app).
- **Settled — `seedHash` is the SHA-256 of the compact JSON without it**, written with no timestamps, so a rerun is byte-identical and phones can tell a changed seed.
- **Settled — the CLI runs on node's built-in type stripping**, not a build step, so it needs no `node_modules` and runs cleanly in any Node 22.18+ checkout.

## What exists

- `src/domain/checklistImport.ts`: pure parser (`parseChecklist`, `buildEvent`); tolerates escaped `\#`, trailing double-space breaks, `**bold**` ids and the `·` separator.
- `src/domain/types.ts`: the shared data-contract types (event, pack manifest, tags, CRDT registers, `SyncState`, UI state) used by the app and the relay.
- `scripts/import-checklist.ts`: `node scripts/import-checklist.ts <eventDir> [--check]`; reads `meta.json` and markdown files in `<eventDir>`, writes `<eventDir>/event.json`, refuses to write under `content/events/private/` unless gitignored, and with `--check` exits 1 with `event.json is stale` when the file differs.
- `content/events/sample/{meta.json,schedule.md,extras.md,event.json}` (committed sample event); real events live in gitignored `content/events/private/<id>/`.
- Tests: `src/domain/__tests__/checklistImport.test.ts` (sample event counts, spot checks, every error with its line number) and `eventJsonDrift.test.ts` (runs the CLI with `--check`, so a hand edit to `event.json` or the sources fails Jest).

## How to run and verify

- Regenerate after editing an event's markdown sources or `meta.json`: `node scripts/import-checklist.ts content/events/<id>` (or `content/events/private/<id>`), then commit `event.json` for public events. A changed seed reaches phones only through a new build, and merges append-only (new seed items appear; edits and deletions on the phones survive).
- `npm test` covers the parser and the drift check.

## Gotchas

- **Node type stripping rules:** the runtime import carries the `.ts` extension, type-only imports use `import type`, and the parser uses no enums, namespaces or parameter properties. `tsc` accepts the `.ts` specifier only because `tsconfig.json` sets `allowImportingTsExtensions: true`. Node's `MODULE_TYPELESS_PACKAGE_JSON` warning is harmless; do not add `"type": "module"` to `package.json`, because the ESLint and Metro/Babel configs are CommonJS.
- Tests that read files use the `/** @jest-environment node */` docblock under the jest-expo preset.
