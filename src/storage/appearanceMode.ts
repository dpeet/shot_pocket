// Device-local Appearance choice: follow the system scheme, or force light or dark (Event screen, Display section).
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
// Same shape as checklistListMode.ts; copy-pasted rather than shared until a third store appears.
import { useSyncExternalStore } from 'react';
import { createSqliteKvStore, type KvStore } from './kv';

export type AppearanceMode = 'system' | 'light' | 'dark';

export const APPEARANCE_KEY = 'app:appearance';

export type AppearanceStore = {
  get(): AppearanceMode;
  set(mode: AppearanceMode): void;
  subscribe(listener: () => void): () => void;
};

/** Reads once and caches. Any read problem means System, so the phone behaves as it did before the toggle existed. */
export function createAppearanceStore(kv: KvStore): AppearanceStore {
  let current: AppearanceMode | null = null;
  const listeners = new Set<() => void>();
  return {
    get() {
      if (current === null) {
        try {
          const stored = kv.getItem(APPEARANCE_KEY);
          current = stored === 'light' || stored === 'dark' ? stored : 'system';
        } catch (error) {
          console.warn('appearance not read, using system', error);
          current = 'system';
        }
      }
      return current;
    },
    set(mode) {
      current = mode;
      try {
        kv.setItem(APPEARANCE_KEY, mode);
      } catch (error) {
        console.warn('appearance not saved', error);
      }
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

let defaultStore: AppearanceStore | null = null;

/** Lazy singleton like `getDefaultChecklistListModeStore`, so the sqlite kv is not opened at import time. */
export function getDefaultAppearanceStore(): AppearanceStore {
  defaultStore ??= createAppearanceStore(createSqliteKvStore());
  return defaultStore;
}

export function useAppearanceMode(): [AppearanceMode, (mode: AppearanceMode) => void] {
  const store = getDefaultAppearanceStore();
  const mode = useSyncExternalStore(store.subscribe, store.get);
  return [mode, store.set];
}
