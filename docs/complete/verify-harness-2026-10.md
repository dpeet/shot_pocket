---
status: complete
created: 2026-10-07
updated: 2026-10-08
impact: high
effort: med
risk: low
depends_on: []
related:
  - docs/reference/verify-harness.md
---

# Live verification harness (Mac simulator + Maestro)

`scripts/verify/mac.sh` drives the Mac from the build host over ssh: sync a tree, install, build Debug or Release with prebuild + `xcodebuild`, launch, screenshot, run Maestro flows, read logs and reset the app, on an iPhone 18 Pro / iOS 27.0 simulator (C0, `0bc89a3`). The how-to, commands, timings and Maestro facts live in [docs/reference/verify-harness.md](../reference/verify-harness.md); this doc keeps the why.

## Why

- **Why it mattered:** the phones get a Release build only at the end, so every area had to be proven in a real native build first; the harness made the first native build a Wednesday spike instead of a Thursday-night surprise, and gave agents screenshots to compare against the canvas.
- **Settled — prebuild + `xcodebuild` + `simctl`, not `npx expo run:ios`, for the simulator:** `run:ios` against a simulator never exits (it streams logs even with `--no-bundler`), while the xcodebuild path exits, works the same for Debug and Release, and keeps derived data in a known place. The phone install still uses `npx expo run:ios --device` (it exits after installing).
- **Settled — a throwaway build root on the Mac** (`MAC_ROOT` in `scripts/verify/.env`), never a git checkout, because `sync` mirrors the build host's tree with `--delete`; `source_images/` and `.env*` never leave the build host unless `SYNC_ENV_LOCAL=1` sends `.env.local` alone.
- **Settled — CocoaPods for the harness through bundler inside the build root**, so nothing is installed system-wide; the Gemfile floats (CocoaPods is not a migration boundary). Devon's own checkout uses Homebrew's `pod` instead.
- **Settled — Maestro flows are committed under `.maestro/`** as the regression suite for later fix builds.

## What exists

- `scripts/verify/mac.sh` (subcommands `sync`, `install`, `build`, `launch`, `shot`, `flow`, `logs`, `reset-app`, `metro`), `scripts/verify/Gemfile`.
- `.maestro/`: `hello-*.yaml` (the C0 probe app), `c1-tabs.yaml`, `c3-p7-poses.yaml`, `c3-p8-spike.yaml`, `c3-p8-checklist.yaml`, `c45-event.yaml`.
- Screenshots and logs land in `.verify/` (gitignored).
- Proven 2026-10-07/08: Debug and Release launch on iOS 27.0 with the scene manifest, the Release `.app` embeds the JS bundle (runs with Metro stopped), Maestro drives `@expo/ui` swipes and slow-drag reorder, and Expo Go for SDK 57 runs `@expo/ui` in the simulator.

## How to run

- From the repo root on the build host (with `scripts/verify/.env` configured from `scripts/verify/.env.example`); the sequence is in `docs/reference/verify-harness.md` ("How a chunk verifies"). Ask before taking the simulator: one simulator and one bundle id are shared, and every run ends with `mac.sh reset-app` or a note of what was left installed.

## Gotchas

- Non-interactive ssh to the Mac skips `~/.zshrc`, so remote commands need `PATH=$HOME/.bun/bin:/opt/homebrew/bin:$PATH`.
- Drags need `duration: 6000`; tab buttons are tapped by regex (`"Checklist, tab.*"`); full swipes, VoiceOver, haptics and a real lock are not drivable and stay device checks.
- Release builds forward no `console.log`; debug through visible UI state or a Debug build with `mac.sh metro start`.
