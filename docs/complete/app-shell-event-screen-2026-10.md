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
  - docs/MVP_Test_Runbook.md
---

# App shell and Event screen (scaffold, integration, release build)

The Expo SDK 57 two-tab scaffold with its toolchain and gates (P1, `95dca31`) and the integration pass: Event screen, per-screen storage banner, device-name prompt, tab restore, icon, splash and build number (P9, `7292444`). The phone install itself is open in [device-install-and-rehearsal](../todo/device-install-and-rehearsal.md).

## Why

- **Why it mattered:** everything ships as one Release build installed over USB on both phones, offline from the first launch; the Event screen is the one place sync, storage and build state are visible.
- **Settled — Expo (React Native, TypeScript) for Saturday (PRD D11)**, because the gate loop runs on buildhost where the agents work; Swift would serialize every compile through the Mac.
- **Settled — the storage banner takes its space from the middle and never moves the tabs (Devon D7):** "the tabs should be at the bottom, so no we don't want the not saving banner to push everything _including_ the tabs down. it should take space from the list views in the middle". So each screen renders the banner in flow under its header (Poses, Checklist, viewer, Event); a root-level banner was rejected. System red on the action sheet, the App build row and the generated icon were also accepted by Devon.
- **Settled — ask "Name this phone" once on first launch**, because the first letter is the who-checked marker and only the person holding the phone knows whether it is D or W (iOS reports every device name as "iPhone"); while a setter is unnamed, rows show no disc rather than an empty ring that reads as a bug.
- **Settled — `ios.buildNumber` goes up by one for every phone build, shown as "App build 1.0.0 (N)"**, so Devon can see both phones run the same build during a fix-forward loop.
- **Settled — resets confirm with the native action sheet** (`ActionSheetIOS`), accessible and Maestro-tappable; the destructive label is system red, not the `danger` token. With zero used poses, "Clear used poses" shows a toast instead of a sheet.
- **Settled — the Event summary and the clear-used sheet count only used marks on poses in the current pack**, because a mark on a pose removed from the pack is kept but must not inflate the count; "Clear used poses" still clears every stored mark.
- **Settled — the Event "Saving" row reads "Failing" with one "kind · key" caption line per failure plus the device id**, because the banner tells Devon to screenshot, and this screen is the screenshot that makes a failure diagnosable.
- **Settled — JS `Tabs` styled per canvas, not `NativeTabs`**, because iOS 27's glass tab bar cannot match the canvas's flat themed bar and JS tabs render in Jest.
- **Settled — keep every template dependency** (react-native-web, gesture-handler and reanimated as the checklist fallback, expo-glass-effect, expo-symbols) and drop the template's `AGENTS.md`, `.claude/`, `.vscode/` and demo files, because removing native modules changes the proven native build and the template's `.claude/settings.json` would switch on an Expo plugin for every agent session.
- **Settled — icon and splash are generated geometry** (a gold check ring on `#0B0B0B`), because the canvas leaves them undrawn and gold-check-on-black is the app's own "done" language.

## What exists

- Config: `package.json` (scripts `lint`, `typecheck` = `tsc --noEmit && tsc --noEmit -p server`, `test`), `.npmrc` (`min-release-age=7`), `app.json` (name Shot Pocket, bundle id `com.devonpeet.shotpocket`, portrait, `userInterfaceStyle: automatic`, no tablet, `ITSAppUsesNonExemptEncryption: false`, `expo-build-properties` `ios.enableSceneSupport: true`, `ios.buildNumber`), `tsconfig.json`, `eslint.config.js`.
- `app/_layout.tsx` (root `Stack`, token navigation theme, `useAutoSync()`, the warning haptic hook, the device-name prompt, `app:activeEventId` default), `app/index.tsx` (redirects to the last tab), `app/(tabs)/_layout.tsx`, `app/event.tsx` (Event, Sync, On this phone and Reset cards with their captions).
- `src/features/event/eventModel.ts` (summary line, paired device, pack stats, reset copy, device-name rules), `src/features/event/useDeviceNamePrompt.ts`, `src/ui/ErrorBanner.tsx` (banner + `useStorageAlertHaptic`), `assets/images/icon.png`, `assets/images/splash-icon.png`.
- Tests: `src/__tests__/smoke.test.tsx`, `src/features/event/__tests__/`, `src/ui/__tests__/ErrorBanner.test.tsx`; Maestro `.maestro/c1-tabs.yaml` and `.maestro/c45-event.yaml` (Event screen, both resets with sheet, toast and Undo).
- Live-verified 2026-10-08 on a Release simulator build with Metro stopped: scene manifest present, both tabs, a fresh install shows the name prompt, tab restore after relaunch, the forced banner on all four screens with the bottom controls pixel-identical to the healthy state, and a first launch showing "33 of 33 unused · the couple" and "the couple · 0/45 done" with cards A 14, B 11, C 9, X 11.

## How to run and verify

- Gates on buildhost: `npm run lint`, `npm run typecheck`, `npm test` (they need `pack/`; see `AGENTS.md`). `CI=1 npx expo export -p ios --output-dir <scratch>` proves Metro bundles every pack asset (66 = 2 × 33) without a Mac.
- Simulator: `docs/reference/verify-harness.md`. Phones: `docs/MVP_Test_Runbook.md`. Bump `ios.buildNumber` in `app.json` for every fix build.

## Gotchas

- **npm cooldown vs Expo pins:** `min-release-age=7` rejected the template's newest SDK 57 patch pins (`ETARGET`), so every `~57.0.N` range became `~57.0.0` and `expo` `~57.0.23` (the scene-support floor). `npx expo install <pkg>` fails under the cooldown because it asks for the newest patch, so add Expo packages with `npm install <pkg>@~57.0.0`. `npx expo install --check` lists a few packages one patch behind until the cooldown passes; that is expected, not a gate.
- **TypeScript 6 defaults `types` to `[]`:** `tsconfig.json` sets `types: ["jest", "node"]` (with `@types/node`), or `tsc` fails on `test`/`expect` and `node:` imports.
- **RNTL 14 `render` is async:** `await renderRouter(...)` and `await fireEvent.press(...)`, or `screen` throws "render function has not been called". Jest stays on 29 because `jest-expo@57` is built on it.
- **Jest ignore patterns are anchored** (`<rootDir>/pack/` etc.), because a bare `/pack/` silently dropped `src/pack/__tests__`; likewise `.gitignore` uses `/pack/`, because an unanchored `pack/` ignored `src/pack/`. `.gitignore` also has `!.env.example` under `.env*`, so the two example files are committed while `.env.local` stays ignored.
- **iOS 27 needs the scene lifecycle:** without `enableSceneSupport` the iOS 27 SDK build does not launch correctly; prebuild then writes `UIApplicationSceneManifest` with `EXExpoAppSceneDelegate`.
- `expo lint`'s cache can keep a stale unresolved-import error; rerun `npx expo lint --no-cache` when an error looks wrong.
- Maestro flows from a fresh install add `tapOn: { text: "Later", optional: true }` after `launchApp` to pass the name prompt; wait for an alert's title before tapping its button, and for a toast to clear before tapping a reset row.
