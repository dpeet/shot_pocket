# shot_pocket

Shot Pocket: an offline wedding pose book plus shot checklist on Devon's and Devon's wife's iPhones, first used at the original wedding (October 2026). Expo SDK 57 (React Native 0.86, TypeScript) app plus a Bun sync relay and Python pose-pack scripts.

## Docs

- PRD (who, what, settled product decisions, after-the-wedding options): `docs/todo/wedding-shot-companion.md`
- Spec (architecture, data contracts, CRDT keys and HLC format, relay contract, design rules and tokens, cut line): `docs/todo/wedding-shot-companion-plan.md`
- Open work: `docs/todo/INDEX.md` and the todos it lists.
- What was built, where, how to verify, and why (one doc per area): `docs/complete/` — `pose-pack-pipeline`, `checklist-content`, `shared-state-crdt`, `pose-book-ui`, `checklist-ui`, `relay-sync`, `app-shell-event-screen`, `verify-harness`, `package-updates` (each `-2026-10.md`).
- Simulator verification harness (`scripts/verify/mac.sh` + Maestro, configured via `scripts/verify/.env` copied from `scripts/verify/.env.example`): `docs/reference/verify-harness.md`. Per fix, run only the flows that cover what the change touched; run the full suite once before a phone build (Devon D11, 2026-10-08), because the full suite takes about 11 min.
- Asking Devon a visual question (Devon 2026-10-08): for something already built, attach a simulator screenshot or video of each option; for a "what to build" fork, mock up the options visually, because he can't judge a layout from prose.
- Research notes: `docs/research/`.

## Code layout

- Routes live in `app/` (not the template's `src/app/`); `src/` holds domain (`src/domain`), storage, sync, pack loader, features and UI; `server/` is the Bun sync relay; `content/events/sample/` holds the fictional sample event. Use relative imports, because Jest has no mapper for an `@/` alias.
- Expo SDK 57 docs: fetch https://docs.expo.dev/versions/v57.0.0/ instead of trusting memory.
- npm has `min-release-age=3`; add Expo packages with `npm install <pkg>@~57.0.0`, because `npx expo install` asks for the newest patch and fails under the cooldown.

## Event and pack selection

- `scripts/select-content.ts` (run on `postinstall` and npm `pre*` hooks) writes gitignored `content/active-event.ts` for `SHOTPOCKET_EVENT` (default `sample`, searched in `content/events/<id>/` then gitignored `content/events/private/<id>/`) and creates an empty `pack/` when none exists.
- Build for a phone with `SHOTPOCKET_EVENT=<id> npm run ios:device`, never a bare `npx expo run:ios`, because Expo CLI runs no npm hook and would bundle whichever event was selected last; `app.config.ts` enforces this by failing any Expo command whose `SHOTPOCKET_EVENT` differs from the generated `content/active-event.ts`.
- Tests assert the sample event's content by importing `content/events/sample/event.json` directly, never `activeEventSeed`, so `npm test` passes whichever event is selected.
- Regenerate an event's `event.json` from its `meta.json` and markdown sources with `node scripts/import-checklist.ts <eventDir>`.
- Pose photos live in gitignored `source_images/`: run `uv run scripts/pack_build.py` to build `pack/` (WebP images, `manifest.json`, `images.ts`), and optionally `SHOTPOCKET_DGX_URL=<url> uv run scripts/pack_tag.py` to auto-tag them through any OpenAI-compatible vision endpoint (`--init` writes a vocab-only `tags.json`).
- Host-specific notes live in a gitignored `CLAUDE.local.md`.

## Gates (run from the repo root; all must exit 0)

- TypeScript: `npm run lint`, `npm run typecheck` (app and `server/`), `npm test`. On a fresh clone, `npm ci` runs `scripts/select-content.ts` to select `sample` and generate an empty `pack/`, so no local photos are needed.
- Python: `uvx ruff check scripts/ --extend-exclude scripts/spikes`, `uvx --with pillow --with pillow-heif --with httpx --with pytest ty check scripts/`, `uv run --with pytest --with pillow --with pillow-heif --with httpx pytest scripts/tests`.

## Git

- Agents share `main`, so run `git status` first and stage explicit paths rather than `-A`. Push after a change passes its gates and review (Devon D1: push at chunk boundaries after review).
- Every phone build bumps the patch of `expo.version` (Friday's is 1.0.0) and `ios.buildNumber` by one in `app.json`, so both phones show the same "App build" (the Event row shows only the version, e.g. 0.0.3).
- Real event data (guest names, venues, schedules) never enters tracked files or commit messages; private events live in gitignored `content/events/private/`.
- A tracked pre-push hook scans every pushed commit against a denylist kept outside the repo; after cloning run `git config core.hooksPath scripts/hooks`, and never push with `--no-verify`, because a blocked push means real data is in a commit.
- `uv run scripts/scan_public.py tree|history` scans the tracked tree or the full history the same way.
- When replacing a committed image, add the new blob's hash to `scripts/approved-images.txt` and keep the old one, because the old blob stays in history and the CI history scan rejects every unapproved binary it finds there.
