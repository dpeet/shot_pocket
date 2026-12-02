# Live-build verification harness

Every build chunk proves its work by running the real app in the iOS Simulator on the Mac, driving it with Maestro over ssh from the build host, and reading the screenshots on the build host. `scripts/verify/mac.sh` wraps every step (configured through `scripts/verify/.env`, copied from `scripts/verify/.env.example`). Chunk C0 proved it end to end on 2026-10-07 with a throwaway SDK 57 hello app (an `@expo/ui` SwiftUI `List` with leading and trailing `SwipeActions` and `List.ForEach onMove`, plus a plain RN tab).

## How a chunk verifies

1. `scripts/verify/mac.sh sync . app` then `scripts/verify/mac.sh install` (installs only when `package-lock.json` changed).
2. `scripts/verify/mac.sh build Release` (about 20–35 s incremental; it runs prebuild and pod install automatically when `app.json` or `package.json` changed).
3. `scripts/verify/mac.sh reset-app` first if the check needs a clean first launch, then rebuild.
4. Write a flow in `.maestro/<chunk>.yaml` that asserts on visible text and calls `takeScreenshot`, then run `scripts/verify/mac.sh flow .maestro/<chunk>.yaml`.
5. Read `.verify/shots/<chunk>/*.png` on the build host (downscale a 1206×2622 shot by 3–4× before reading it), and run `scripts/verify/mac.sh logs` if anything looks wrong.

## Proven setup

- **Simulator:** iPhone 18 Pro, iOS 27.0 runtime (24A434), UDID `5F514482-85E6-4C54-B3AC-A5DA5CC69AD9`. The Mac also has iOS 26.4 and 26.5 runtimes, which are unused. The harness resolves the device by name (`SIM_DEVICE`, `SIM_RUNTIME`) and boots it if needed.
- **Mac:** macOS 27.0.1, Xcode 27.0 (27A266a), node 26.10.0, npm 11.19.1, Maestro 2.11.0. `Simulator.app` no longer exists (Xcode ships `DeviceHub.app`). Booted simulators run headless, and `simctl` and Maestro work without a window.
- **Build root:** configured via `MAC_ROOT` in `scripts/verify/.env` (a throwaway directory on the Mac such as `/Users/you/shotpocket-sim/`). The harness uses `app/` (the default `APP_SUBDIR`, which must be relative with no `..`) for the real app and `hello/` for the C0 probe. Derived data lives in `dd/<subdir>`, outside the synced tree, so `sync --delete` never wipes incremental build state. The harness never touches your git checkout on the Mac, because `sync` mirrors the build host's tree with `--delete`.
- **CocoaPods:** the Mac had none, and SDK 57 still needs it (the generated `ios/Podfile`). `install` puts the latest CocoaPods (1.17.0 at C0; the Gemfile floats on purpose) into `shotpocket-sim/.bundle` through bundler (`scripts/verify/Gemfile`) and writes a `shotpocket-sim/bin/pod` shim onto the harness PATH, so nothing is installed system-wide. Devon's own checkout uses Homebrew's CocoaPods (`/opt/homebrew/bin/pod`) for the device build, not this shim.
- **iOS 27 scene lifecycle:** `expo-build-properties` `ios.enableSceneSupport: true` makes prebuild write `UIApplicationSceneManifest` with `EXExpoAppSceneDelegate`. With it, Debug and Release builds both launch on the iOS 27.0 simulator. `build` fails fast if the manifest is missing.

## Commands (`scripts/verify/mac.sh`, run from the repo root on the build host)

| Subcommand | What it does |
|---|---|
| `sync <local-dir> <mac-subdir>` | Runs rsync with `--delete`. It never sends `node_modules`, `ios`, `android` (top level), `.git`, `.verify`, `.expo`, `source_images/` (originals never leave the build host) or `.env*`. `pack/` is sent because the app bundles it; `content/events/private/` is excluded unless `SHOTPOCKET_EVENT` selects a private event. `SYNC_ENV_LOCAL=1` also sends `.env.local` (only that file) for a build that needs `EXPO_PUBLIC_*`. A previously sent `.env.local` survives later syncs because excluded paths are protected from `--delete`. It refuses `source_images/` (or anything inside it) as the source, and a mac-subdir that is absolute or contains `..`. |
| `install` | Sets up CocoaPods through bundler (above), checks that `.npmrc` has `min-release-age`, then runs `npm ci`. It skips `npm ci` when `node_modules/.package-lock.json` is newer than the synced lockfile, because a full `npm ci` took 9 min on the Mac's slow link. `FORCE=1` reinstalls anyway. |
| `build <Debug\|Release>` | Runs `expo prebuild -p ios --no-install` + `pod install` when `ios/` is missing or `app.json`/`package.json` is newer than `Podfile.lock`, then `xcodebuild -sdk iphonesimulator -destination id=<udid>` + `simctl install`. Full log: `.verify/logs/build-<subdir>-<config>.log`. |
| `launch` | Terminates and relaunches the app by its bundle id from `app.json`. |
| `shot <name>` | Runs `simctl io screenshot` and copies it to `.verify/shots/<name>.png`. |
| `flow <yaml>` | Copies the flow to the Mac, runs `maestro --device <udid> test`, and flattens its `takeScreenshot` PNGs into `.verify/shots/<flow-name>/`. Log: `.verify/logs/flow-<name>.log`. Fails loudly on a failed step, after pulling the screenshots. |
| `logs [minutes]` | Takes whole minutes only (`5`, not `5m`). Tails the Metro log (where Debug JS `console.log` goes) and the app's native errors and faults from the simulator's unified log. Release builds forward no `console.log` anywhere (checked), so debug JS in Release through visible UI state or a Debug build. |
| `reset-app` | Uninstalls the app (erases its data), giving a clean first launch after the next `build`. |
| `metro <start\|stop>` | Starts or stops Metro on port 8081 in a Mac tmux session `shotpocket-metro-<subdir>`. A Debug build needs it running before `launch`. Release needs none. `stop` kills an 8081 listener only when its cwd is under `MAC_ROOT`, so a Metro Devon runs from his own checkout survives. |

## Build timings (hello app, Mac on a ~100–200 KB/s internet link)

| Build | Wall clock |
|---|---|
| Cold Debug via `npx expo run:ios` (first prebuild + pod install, nothing cached) | ~23 min. About 20 min of that was pod install downloading the React Native prebuilt core tarballs (~99 MB debug + ~31 MB release, now cached in `~/Library/Caches/ReactNative`); the Xcode compile took ~2–3 min. |
| Release, fresh derived data, pods already installed | 3.1 min |
| Release, `ios/` regenerated (prebuild + pod install with warm caches + build) | 2.9 min |
| Release incremental after a JS edit | 19–30 s (the new JS was confirmed in the embedded bundle) |
| Release, no change | 34 s |
| Debug via harness, fresh derived data | 1.9 min |
| Debug incremental | 19–21 s |
| `npm ci` on the Mac (609 packages) | 4–9 min |

The real app's first build in `app/` will hit warm React Native caches, so expect roughly 5 min plus `npm ci`.

## Release embeds the JS bundle

The Release `.app` contains `main.jsbundle` (3.5 MB for the hello app). With nothing listening on 8081 or 8082, the app launched, rendered, and passed the full Maestro flow, including a JS edit that showed up after an incremental Release build.

## What Maestro can drive on `@expo/ui` SwiftUI rows (iOS 27.0 simulator, Debug, Release and Expo Go)

- **Hierarchy:** `testID` on RN views and the `accessibilityIdentifier('row-x')` modifier on an `@expo/ui` `Text` both show up as Maestro `id`. A row's text shows up as its accessibility text, so `tapOn: "Done"` and `assertVisible: "last: …"` work. Bounds are in points: on iPhone 18 Pro the rows are 52 pt tall starting at y=151. Dump the hierarchy with `ssh "$MAC_HOST" '/opt/homebrew/bin/maestro --device <udid> hierarchy'`.
- **Swipes:** `swipe: {from: {id: row-x}, direction: LEFT}` reveals the trailing `SwipeActions`, and `direction: RIGHT` reveals the leading ones. Tapping the revealed button by its label fires the JS handler, as verified by asserted state text.
- **Long-press drag reorder:** works without edit mode on iOS 27 through a slow coordinate swipe, `swipe: {start: "50%, 32%", end: "50%, 46%", duration: 4000}`, which fired `onMove(2→5)` in C0. C3 found 4000 ms drags sometimes scrolled instead, so use `duration: 6000`, which was reliable. A drag that starts while any row's swipe actions are open only scrolls, so close the open swipe first (tap elsewhere) and assert it closed. A 400 ms swipe does not reorder. `longPressOn` alone holds and releases with no visible effect. Aim the end point at the target row's slot, computed from hierarchy bounds.
- **Tabs:** the expo-router `Tabs` buttons expose accessibility text like `"Checklist, tab, 2 of 2"`, so a bare `tapOn: "Checklist"` matches nothing (C3). Tap by regex: `tapOn: "Checklist, tab.*"` (see `.maestro/c1-tabs.yaml`). In the C0 hello app `tapOn: "List"` did work, so do not rely on bare labels.
- **Not tested:** full-swipe (`allowsFullSwipe`) behaviour, VoiceOver custom actions, and whether custom `SwipeActions` suppress the synthesized `.onDelete` swipe.

## Expo Go (optional check)

`npx expo start --ios --go` fetched and installed Expo Go for SDK 57 on the iOS 27.0 simulator, and the hello app loaded from Metro. The `@expo/ui` List rendered, and the same swipe-left, swipe-right and slow-drag reorder assertions passed in a Maestro flow against `appId: host.exp.Exponent`. So `@expo/ui` works inside Expo Go for SDK 57 in the simulator. A real phone is still unverified.

## `npx expo run:ios` vs the xcodebuild path

`npx expo run:ios --device <udid> --configuration Debug` worked against the booted iOS 27.0 simulator, with no "Can't determine id of Simulator app" error. Even with `--no-bundler` it still started Metro and then streamed device logs without exiting. The harness uses prebuild + `xcodebuild` + `simctl` instead because that path exits, works the same for Debug and Release, and keeps derived data in a known place.

## Gotchas

- Non-interactive ssh to the Mac skips `~/.zshrc`. The harness runs `bash -s` with `PATH=$MAC_ROOT/bin:$HOME/.bun/bin:/opt/homebrew/bin:$PATH`. The Mac's login shell is zsh, so an ad-hoc `kill $pids` with several pids fails there (zsh does not word-split), while the same line inside the harness, which runs bash, works.
- Maestro prints Java final-field warnings, which are harmless. The harness filters them from the console, but they remain in the log.
- Maestro nests screenshots under `out/<timestamp>/<flow>/takeScreenshot/`, and the harness flattens them. A flow that fails to parse creates no `out/`; `flow` still reports the failure with its exit code.
- A Debug build needs `metro start` before `launch` or a flow; C0 always ran Debug with Metro up, so the no-Metro failure mode was not observed.
- Native screenshots are 1206×2622. Downscale them before reading so they don't eat context.
- A swiped row's text renders invisibly while its actions are revealed (cosmetic, seen in screenshots).
- App state persists across flows and builds (`ui.focusListId`, the filter panels' collapsed state, list mode, pose order), so a flow that dies mid-run poisons the next one: a collapsed panel hides its content from XCUITest and every later `switcher-*` tap fails. Assert each flow's starting screen, restore state in `onFlowComplete`, and `reset-app` before a suite (2026-10-09: one bad precondition cascaded into four "failures").
- Several simulators can run at once: create one per job (`xcrun simctl create`) and give the harness its device env vars plus its own `APP_SUBDIR` build root. Build once and install that `.app` on each, because parallel Release builds saturate the Mac's 14 cores (load ~485 with three at once, 2026-10-09) while Maestro runs are light.
- Never leave untracked files in the build host's checkout: they block the next `git merge --ff-only`, and the permission classifier refuses an agent's `rm` of them, so only Devon can clear it. Bring screenshots back with one `rsync` of a folder, because a hook blocks ssh/scp inside shell loops.
