# Checklist list: native SwiftUI List vs custom RN list (2026-10-08)

Devon chose the custom list (D5 option B, 2026-10-08) after the phone review showed the native `@expo/ui` List can't match the prototype. This note holds the evidence; the plan lives in its own todo.

## What Devon asked for (phone review items 1, 2, 7)

- (a) Swipe actions as full-colour rectangular fills edge to edge, like design canvas v13, not the iOS 26+ glass pills the native List draws.
- (b) On a trailing swipe the row content moves only as far as the buttons need; today it slides far left (screenshot on phone D, 2026-10-08).
- (c) Row separators run under the leading check icon and stay visible while a row is swiped.
- (d) Tapping the "Waiting · N ↓" pill scrolls the list to the Waiting section. Today it does nothing (reproduced on the iOS 27 simulator, build 1fea848).

## Native List findings

- (a) Not achievable. Apple ignores `UIDesignRequiresCompatibility` once an app is built against the iOS 27 SDK (Apple Frameworks Engineer, https://developer.apple.com/forums/thread/832710; Apple doc https://developer.apple.com/documentation/BundleResources/Information-Property-List/UIDesignRequiresCompatibility), and the Mac has only Xcode 27.0 (27A266a). `.swipeActions` styling is limited to Button `role` and `.tint`; `@expo/ui` 57.0.22 `SwipeActions.Actions` exposes only `edge` and `allowsFullSwipe` (`node_modules/@expo/ui/ios/Modifiers/SwipeActionsModifier.swift`).
- (b) No native fix found. The trailing edge already has `allowsFullSwipe={false}` (`src/features/checklist/ItemRow.tsx:193`). The only lead is an iPad overshoot report that `insetGrouped` avoids (https://developer.apple.com/forums/thread/798261), which changes the list's look.
- (c) The inset works natively (`alignmentGuide('listRowSeparatorLeading', 0)`, exposed by `@expo/ui`); staying visible during a swipe has no known native fix.
- (d) `List` ignores `.scrollPosition(id:)` (Apple DTS, https://developer.apple.com/forums/thread/770682), which is how `jumpToWaiting` works today (`src/features/checklist/ChecklistList.tsx:79`, `:106`). The native fix is a custom `ScrollViewReader` modifier in a local Expo module.

## Custom list: the proven combination

- `react-native-gesture-handler` `ReanimatedSwipeable` (2.32 installed; stay on 2.x, the open issues are on v3) plus `react-native-reorderable-list` (0.18.1, 2026-07), as shipped by robertying/learnX (Expo 58 preview, RN 0.87.1, Reanimated 4.6, new architecture): `src/components/CardWrapper.tsx`, `src/components/FilterList.tsx`, `patches/react-native-reorderable-list+0.18.1.patch`. Its action buttons are a custom `Animated.View` translated by the swipe, so fills are any colour and the row moves exactly the button width.
- learnX uses a separate reorder mode and `panActivateAfterLongPress={520}`; drag and swipe sharing one long-press is the untested part. It guards against the trailing tap iOS emits after a swipe with a timer.
- reorderable-list is FlatList-based: no SectionList, so active + Waiting become one flattened list with header rows; its ref forwards to FlatList, so `scrollToIndex` covers (d). Open issue #66: drag positions go wrong after mid-list inserts. Unsupported props: `removeClippedSubviews`, `scrollEventThrottle`, `CellRendererComponent`, `numColumns`.
- Avoid `react-native-draggable-flatlist` (new-architecture flicker issues #621, #602; last push 2026-01). `react-native-swipe-list-view` 4.0.0 (2026-09-28) is a two-week-old rewrite with no reorder. Gemini suggested `react-native-sortables`; its supporting evidence did not hold up when fetched.

## What the native List gives today that the custom list must re-create

From the local scout (file:line in today's code):

- Long-press drag reorder within the active section only: `ChecklistList.tsx:110` (`List.ForEach onMove`), mapping `:94-96`; Waiting has none (`:135`). `REORDER_FALLBACK` env gate in `src/features/checklist/ListMetaHeader.tsx:12,32` and `app/(tabs)/checklist.tsx:229`.
- Full-swipe Later on the leading edge (`ItemRow.tsx:190`), Restore for Waiting rows; trailing Delete + Edit without full swipe (`ItemRow.tsx:193-195`); action sets in `src/features/checklist/checklistActions.ts:80-82`, tints and roles `ItemRow.tsx:119-134`.
- VoiceOver: combined element, button trait, label, identifier (`ItemRow.tsx:162-165`); Move up/down actions when a screen reader is on (`checklistActions.ts:60-61,81`).
- Insets and separators `ItemRow.tsx:159,168-169`; plain list style `ChecklistList.tsx:104-105`; Waiting section header `ChecklistList.tsx:117-134`; tap to check `ItemRow.tsx:161`.
- Scroll-anchor store and restore `ChecklistList.tsx:14-41,63-75` (review item 3 settled on no cold-start restore, so this may go).
- Maestro flows address rows through the native accessibility tree (`docs/reference/verify-harness.md`, "What Maestro can drive"); `.maestro/c3-p8-checklist.yaml` will need updating.

## Environment

- `react-native-reanimated` 4.5.1 and `react-native-worklets` 0.10.1 are in package.json but nothing imports them; there is no babel.config.js (babel-preset-expo default). `react-native-gesture-handler` ~2.32.0 is installed and unused, so `GestureHandlerRootView` is not yet at the root.
- iPhone 18 Pro simulator on iOS 27.0; phone D is an iPhone 18 Pro Max on iOS 27.
