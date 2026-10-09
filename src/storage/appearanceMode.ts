// Device-local Appearance choice: follow the system scheme, or force light or dark (Event screen, Display section).
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
import { createDeviceChoiceStore, useDeviceChoice, type DeviceChoiceStore } from './deviceChoiceStore';
import { createSqliteKvStore, type KvStore } from './kv';

export type AppearanceMode = 'system' | 'light' | 'dark';

export const APPEARANCE_KEY = 'app:appearance';

export type AppearanceStore = DeviceChoiceStore<AppearanceMode>;

/** Reads once and caches. Any read problem means System, so the phone behaves as it did before the toggle existed. */
export function createAppearanceStore(kv: KvStore): AppearanceStore {
  return createDeviceChoiceStore<AppearanceMode>({
    kv,
    key: APPEARANCE_KEY,
    fallback: 'system',
    parse: (stored) => (stored === 'light' || stored === 'dark' ? stored : 'system'),
    serialize: (mode) => mode,
    readWarning: 'appearance not read, using system',
    writeWarning: 'appearance not saved',
  });
}

let defaultStore: AppearanceStore | null = null;

/** Lazy singleton like `getDefaultChecklistListModeStore`, so the sqlite kv is not opened at import time. */
export function getDefaultAppearanceStore(): AppearanceStore {
  defaultStore ??= createAppearanceStore(createSqliteKvStore());
  return defaultStore;
}

export function useAppearanceMode(): [AppearanceMode, (mode: AppearanceMode) => void] {
  return useDeviceChoice(getDefaultAppearanceStore());
}
