// Device-local choice between the native SwiftUI checklist list and the custom React Native one (docs/todo/custom-checklist-list.md 1.1).
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
import { useSyncExternalStore } from 'react';
import { createSqliteKvStore, type KvStore } from './kv';

export type ChecklistListMode = 'native' | 'custom';

export const CHECKLIST_LIST_KEY = 'app:checklistList';

export type ChecklistListModeStore = {
  get(): ChecklistListMode;
  set(mode: ChecklistListMode): void;
  subscribe(listener: () => void): () => void;
};

/** Reads once and caches, so both screens agree and a failing kv cannot flip the list mid-session. Any read problem means Native, the wedding-day-safe list. */
export function createChecklistListModeStore(kv: KvStore): ChecklistListModeStore {
  let current: ChecklistListMode | null = null;
  const listeners = new Set<() => void>();
  return {
    get() {
      if (current === null) {
        try {
          current = kv.getItem(CHECKLIST_LIST_KEY) === 'custom' ? 'custom' : 'native';
        } catch (error) {
          console.warn('checklist list mode not read, using native', error);
          current = 'native';
        }
      }
      return current;
    },
    set(mode) {
      current = mode;
      try {
        kv.setItem(CHECKLIST_LIST_KEY, mode);
      } catch (error) {
        console.warn('checklist list mode not saved', error);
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

let defaultStore: ChecklistListModeStore | null = null;

/** Lazy singleton like `getDefaultDocsStore`, so the sqlite kv is not opened at import time. */
export function getDefaultChecklistListModeStore(): ChecklistListModeStore {
  defaultStore ??= createChecklistListModeStore(createSqliteKvStore());
  return defaultStore;
}

export function useChecklistListMode(): [ChecklistListMode, (mode: ChecklistListMode) => void] {
  const store = getDefaultChecklistListModeStore();
  const mode = useSyncExternalStore(store.subscribe, store.get);
  return [mode, store.set];
}
