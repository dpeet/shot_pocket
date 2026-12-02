# Shot Pocket

Shot Pocket is an offline-first wedding pose book and shot checklist for iOS (Expo SDK 57 / React Native, TypeScript), paired with a self-hosted Bun sync relay and Python scripts that normalize and auto-tag pose reference photos through any OpenAI-compatible vision model.

## Used for real

Built for Devon and Devon's wife to shoot a friends-and-family wedding in October 2026 on two iPhones, one-handed, in bright sun, with unreliable venue signal. Devon has aphantasia and needed real visual pose references in situ rather than text prompts, plus a dedicated shot checklist that stays in place across lock → pocket → unlock instead of getting lost inside a long schedule document. On the day, both phones ran an offline Release build bundled with 33 local pose photos and a 63-item shot list across 5 focused lists, converging automatically through a self-hosted Bun CRDT relay whenever either phone reached signal.

## Screenshots

Poses come from Devon's local photo pack (the photos themselves are never committed); the checklist and event screens show the fictional sample event.

<p>
  <img src="docs/images/poses-grid.jpg" width="200" alt="Poses grid with moment and look filters">
  <img src="docs/images/pose-viewer.jpg" width="200" alt="Full-screen pose viewer with tags and a pose tip">
  <img src="docs/images/checklist.jpg" width="200" alt="Checklist overview with per-list progress">
  <img src="docs/images/event.jpg" width="200" alt="Event screen with sync and display settings">
</p>

## Features

- **Offline pose book:** Browse bundled reference photos in a 3-column grid, filter by moment and look (with untagged poses still reachable), open full-screen with pinch-to-zoom and swipe paging, read a short physical posing cue, mark poses used with undo, edit tags in-app, run a one-time shuffle, or long-press drag tiles to build your own run order per phone.
- **Dedicated shot checklist:** Overview cards per schedule section plus focus mode for one list at a time, whole-row tap to check off, swipe right to defer a shot into the Waiting group (or restore it to its original slot), swipe left to edit or delete with undo, long-press drag to reorder, custom lists, and who-checked initial badges for two-photographer shoots.
- **Automatic two-phone CRDT sync:** Shared state is a per-field last-writer-wins register map with hybrid logical clocks and tombstones (`src/domain/crdt.ts`), reused directly by both the app and the Bun relay (`server/`). Both phones work completely offline and converge automatically whenever either has a network path—no sync button and no pending count.
- **Zero-asset public checkout:** Clones boot immediately with a fictional sample event (`content/events/sample/`) and an empty-pack guide on the Poses tab, while your own pose photos (`source_images/`, `pack/`) and private events (`content/events/private/`) stay local and gitignored.

## How it was built with AI

Shot Pocket was built end to end by coding agents—Claude Code orchestrating plans, implementation, and verification passes, with Codex and Gemini as peer reviewers—and the repo keeps the real engineering trail alongside the code:

- **Product and technical specs:** [PRD](docs/todo/wedding-shot-companion.md), [architecture, contracts, and design rules](docs/todo/wedding-shot-companion-plan.md), [native Swift vs Expo and sync research](docs/research/native-vs-expo-and-sync.md), and active follow-ups in [docs/todo/INDEX.md](docs/todo/INDEX.md).
- **Area build logs (`docs/complete/`):** [pose pack pipeline](docs/complete/pose-pack-pipeline-2026-10.md), [checklist content](docs/complete/checklist-content-2026-10.md), [shared-state CRDT](docs/complete/shared-state-crdt-2026-10.md), [pose book UI](docs/complete/pose-book-ui-2026-10.md), [checklist UI](docs/complete/checklist-ui-2026-10.md), [relay sync](docs/complete/relay-sync-2026-10.md), [app shell and Event screen](docs/complete/app-shell-event-screen-2026-10.md), [verification harness](docs/complete/verify-harness-2026-10.md), and [package updates](docs/complete/package-updates-2026-10.md).
- **Live simulator verification:** Every build chunk ran against a real Release build on the iOS Simulator via [`scripts/verify/mac.sh`](scripts/verify/mac.sh) and Maestro flows in `.maestro/` (documented in [docs/reference/verify-harness.md](docs/reference/verify-harness.md)), with screenshots inspected directly by agents.
- **Local-VLM photo tagging:** [`scripts/pack_tag.py`](scripts/pack_tag.py) tags normalized WebP reference photos against the app's moment/look vocabulary through an OpenAI-compatible vision endpoint (`SHOTPOCKET_DGX_URL`), preserving any `"source": "manual"` overrides across reruns.

## Quickstart

Requires Node 22.18+ (for built-in TypeScript stripping in build scripts), Xcode for iOS builds, and [uv](https://docs.astral.sh/uv/) if you run the Python pose-pack pipeline.

```bash
npm ci
npm run ios
```

`npm ci` runs `scripts/select-content.ts` via `postinstall`, which selects the fictional `sample` event and writes an empty `pack/` when none exists. The app opens with the sample checklist and an empty-pack prompt on the Poses tab.

To bundle your own pose photos:

```bash
mkdir -p source_images
# Copy HEIC, JPEG, or PNG reference photos into source_images/ (top level or one subfolder deep)

uv run scripts/pack_build.py

# Option A: auto-tag with any OpenAI-compatible vision endpoint
SHOTPOCKET_DGX_URL=https://your-vision-endpoint/v1/chat/completions uv run scripts/pack_tag.py

# Option B: skip AI tagging and write a vocab-only tags.json (tag photos in-app or by hand)
uv run scripts/pack_tag.py --init

npm run ios
```

## Using your own event

Real event schedules stay local inside gitignored `content/events/private/<id>/`:

1. Create `content/events/private/<id>/` with `meta.json` (`eventId`, `name`, `date`, `seedVersion`), `schedule.md`, and `extras.md`, following [`content/events/sample/`](content/events/sample/).
2. Generate `<eventDir>/event.json` with `node scripts/import-checklist.ts content/events/private/<id>` (the importer refuses to write under `content/events/private/` unless the destination is gitignored).
3. Run the app, tests, or build with `SHOTPOCKET_EVENT=<id>`:

```bash
SHOTPOCKET_EVENT=my-event npm run ios
```

## Self-hosting the sync relay

The relay (`server/`) is a small Bun HTTP service that imports `src/domain/crdt.ts` directly and stores one JSON file per event. Create a compose directory beside your repo checkout containing `docker-compose.yml`, `.env` (copied from [`server/.env.example`](server/.env.example), mode `600`), and `data/`:

```bash
# Generate a shared API key (at least 32 characters) for the relay's .env
openssl rand -base64 48 | tr '+/' '-_' | tr -d '='
```

```yaml
services:
  relay:
    build:
      context: /path/to/shot_pocket
      dockerfile: server/Dockerfile
    ports:
      - "127.0.0.1:8787:8787"
    volumes:
      - ./data:/data
    env_file:
      - path: .env
        required: false
    user: "1000:1000"
    restart: unless-stopped
```

Put the relay behind a reverse proxy (such as Caddy) serving HTTPS, then copy [`.env.example`](.env.example) to gitignored `.env.local` in your checkout with `EXPO_PUBLIC_SHOTPOCKET_RELAY_URL` and the matching `EXPO_PUBLIC_SHOTPOCKET_API_KEY` before building for devices. Without `.env.local`, the app runs completely offline and reports "Sync not configured" on the Event screen.

## Privacy and safety

- **No pose photos or real events in git:** `source_images/`, `/pack/`, `content/events/private/`, `content/active-event.ts`, and `.env.local` are all gitignored.
- **Pre-push leak guard:** Enable the tracked pre-push hook after cloning with `git config core.hooksPath scripts/hooks`. [`scripts/scan_public.py`](scripts/scan_public.py) checks every newly reachable commit against an out-of-repo denylist (`~/.config/shotpocket/denylist.txt`) and blocks unapproved binary files before anything leaves your machine.

## License

[MIT](LICENSE)
