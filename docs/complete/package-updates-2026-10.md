---
status: complete
created: 2026-10-08
updated: 2026-10-08
impact: low
effort: low
risk: med
depends_on: []
related:
  - docs/todo/phone-experience-review.md
---

# Dependency updates: quiet `npm ci` and take the SDK 57 patches

`npm ci` printed a peer-dependency conflict, an install-scripts warning, 10 deprecation lines and 66 audit findings. This pass removed the first two, took every SDK 57 patch release, and checked every major upgrade against the SDK 57 peer ranges. It shipped in phone build 2 (`1a873cc`).

## Why

- **Why it mattered:** the noise buried real warnings in every `npm ci` on the Mac and buildhost, and Devon prefers staying as close to latest as compatibility allows.
- **Settled — fix the peer conflict from the test side:** we pinned `test-renderer` `~1.2.0` rather than bumping react to 19.3, because SDK 57 pins react 19.2.3 and test-renderer is dev-only.
- **Settled — keep the cooldown, bypass it per command:** `.npmrc` keeps `min-release-age=7` as the default safety net. The SDK 57 patches (published 2026-10-06) were taken with `npm_config_min_release_age=0` on the install command only, by Devon's call on 2026-10-08.
- **Settled — non-breaking audit fixes only:** every fix `npm audit` offers for the remaining findings is a semver-major or a downgrade of expo, react-native or jest, and all of them sit in build and test tooling, not the app bundle.

## What shipped

- `8c5872d`: `test-renderer` `^1.3.0` → `~1.2.0` (its react-reconciler 0.34 peers react ^19.3.0; 1.2.0 uses 0.33, which accepts ^19.2.0, and still satisfies @testing-library/react-native 14). `allowScripts` in package.json approves `fsevents` and `unrs-resolver` by name, with no version pin, so patch updates stay approved.
- `d94ddad`: SDK 57 patches, which change native modules: expo 57.0.27, @expo/ui 57.0.22, expo-router 57.0.25, expo-sqlite 57.0.4, expo-linking 57.0.12, expo-constants 57.0.21. Transitive moves: expo-modules-core, expo-asset, expo-modules-autolinking, babel-preset-expo. After this, `npx expo install --check` exits 0. `expo install --fix` also added `expo-sqlite` to the app.json plugins; we reverted that as an unrequested native-config change.
- Verified 2026-10-08: lint, typecheck and `npm test` (428/428) pass, along with `expo install --check`, and the full real-app Maestro suite passed via `scripts/verify/mac.sh`.

## Not updated, and why (checked 2026-10-08 against registry peer ranges, not by install)

- **react / react-native / react-dom 19.3, @types/react 19.3, test-renderer 1.3:** SDK 57 pins react 19.2.3. Unpin test-renderer when an Expo SDK moves to react 19.3.
- **jest 30, @types/jest 30:** jest-expo 57 depends on babel-jest, jest-snapshot, jest-environment-jsdom and @jest/globals at ^29, and jest-watch-typeahead peers jest ≤29. Revisit when jest-expo accepts jest 30.
- **eslint 10:** eslint-plugin-react 7.37.5 (pulled in by eslint-config-expo 57.0.2) peers eslint up to ^9.7, so the `eslint@9.39.5` deprecation warning stays.
- **typescript 7:** typescript-eslint 8.71 (via eslint-config-expo) peers typescript <6.1.
- **reanimated, worklets, gesture-handler, screens, safe-area-context, @react-native/jest-preset 0.87, expo-constants 58:** Expo pins these to SDK 57; they move with the next SDK.
- **Remaining `npm ci` noise:** 10 deprecation lines (inflight, abab, glob@7 ×4, whatwg-encoding, domexception, uuid@7 — all transitive from jest or expo — plus eslint 9.39.5) and 65 audit findings (16 moderate, 49 high; roots in braces, decode-uri-component, node-forge, sprintf-js, uuid) that come in through the expo CLI and jest tooling. The next Expo SDK upgrade is the lever for both.
