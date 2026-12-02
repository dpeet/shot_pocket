# shot_pocket

Shot Pocket: an offline wedding pose book plus shot checklist on Devon's and Devon's wife's iPhones, first used at the the couple wedding (the wedding date). Expo SDK 57 (React Native 0.86, TypeScript) app plus a Bun sync relay on buildhost. All code is built; what remains is on the phones.

## Docs

- PRD (who, what, settled product decisions, after-the-wedding options): `docs/todo/wedding-shot-companion.md`
- Spec (architecture, data contracts, CRDT keys and HLC format, relay contract, design rules and tokens, cut line): `docs/todo/wedding-shot-companion-plan.md`
- Open work: `docs/todo/INDEX.md` and the todos it lists.
- What was built, where, how to verify, and why (one doc per area): `docs/complete/` — `pose-pack-pipeline`, `checklist-content`, `shared-state-crdt`, `pose-book-ui`, `checklist-ui`, `relay-sync`, `app-shell-event-screen`, `verify-harness`, `package-updates` (each `-2026-10.md`).
- Phone install, review, rehearsal and fallback (Devon, by hand): `docs/MVP_Test_Runbook.md`
- Simulator verification harness (`scripts/verify/mac.sh` + Maestro): `docs/reference/verify-harness.md`. Per fix, run only the flows that cover what the change touched; run the full suite once before a phone build (Devon D11, 2026-10-08), because the full suite takes about 11 min and re-running it after every batch made each fix round trip 45–60 min.
- Asking Devon a visual question (Devon 2026-10-08): for something already built, attach a simulator screenshot or video of each option; for a "what to build" fork, draw the options on design canvas v13 (below) and update the canvas once decided, because he can't judge a layout from prose and the canvas is the screen spec.
- Reference: `docs/reference/the couple Wedding Schedule and Shots.md` (checklist source), `docs/reference/jn-fallback-note.txt` (Apple Note fallback), `docs/research/`, design canvas v13 (approved screen spec, read with the Artifact tool): https://claude.ai/artifact/canvas-id

## Code layout

- Routes live in `app/` (not the template's `src/app/`); `src/` holds domain (`src/domain`), storage, sync, pack loader, features and UI; `server/` is the relay. Use relative imports, because Jest has no mapper for an `@/` alias.
- Expo SDK 57 docs: fetch https://docs.expo.dev/versions/v57.0.0/ instead of trusting memory.
- npm has `min-release-age=3`; add Expo packages with `npm install <pkg>@~57.0.0`, because `npx expo install` asks for the newest patch and fails under the cooldown.

## Gates (run from the repo root; all must exit 0)

- TypeScript: `npm run lint`, `npm run typecheck` (app and `server/`), `npm test`. They need `pack/` (manifest.json, images.ts, tags.json); a fresh buildhost clone runs `uv run scripts/pack_build.py && uv run scripts/pack_tag.py --init` first.
- Python: `uvx ruff check scripts/ --extend-exclude scripts/spikes`, `uvx --with pillow --with pillow-heif --with httpx --with pytest ty check scripts/`, `uv run --with pytest --with pillow --with pillow-heif --with httpx pytest scripts/tests`.

## Which host does what

- **buildhost (Linux, agents' home):** holds `source_images/` (Devon's originals, gitignored, never leave buildhost) and runs the pack pipelines `scripts/pack_build.py` and `scripts/pack_tag.py`; calls the DGX vision endpoint (tailnet-only, verified from buildhost); runs the relay Docker compose at `/srv/apps/docker/shotpocket-relay/` (its `.env` holds the API key) behind Caddy at `https://relay.example.com`; drives the simulator harness over ssh.
- **Devon's Mac (`ssh mac`):** Xcode builds, the iOS Simulator harness and USB device installs (`~/git_repos/personal/shot_pocket`, whose gitignored `.env.local` holds the relay URL and key). `pack/` is gitignored, so after any pack or tag change rsync it from buildhost (command in the runbook) before building.
- **Only on buildhost:** rebuilding or retagging the pack, redeploying the relay, and reading the relay key. An agent on the Mac runs those over `ssh buildhost` (non-interactive works, verified 2026-10-08), because `source_images/`, the compose and the key exist only there; e.g. refresh the Mac's pack with `ssh buildhost "rsync -a --delete /srv/apps/git/shot_pocket/pack/ mac:/Users/me/git_repos/personal/shot_pocket/pack/"`, and pull on buildhost first if the pipelines changed.

## Git

- Agents share `main`, so run `git status` first and stage explicit paths rather than `-A`. Push after a change passes its gates and review (Devon D1: push at chunk boundaries after review).
- Every phone build bumps the patch of `expo.version` (Friday's is 1.0.0) and `ios.buildNumber` by one in `app.json`, so both phones show the same "App build" (the Event row shows only the version, e.g. 0.0.3).
- Real event data (guest names, venues, schedules) never enters tracked files or commit messages; private events live in gitignored `content/events/private/`.
- A tracked pre-push hook scans every pushed commit against a denylist kept outside the repo; after cloning run `git config core.hooksPath scripts/hooks`, and never push with `--no-verify`, because a blocked push means real data is in a commit.
- `uv run scripts/scan_public.py tree|history` scans the tracked tree or the full history the same way.
