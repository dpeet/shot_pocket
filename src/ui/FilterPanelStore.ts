// Device-local collapsed/expanded choice for a screen's filter panel, one kv key per screen so Poses and Checklist remember separately.
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
// Same shape as checklistListMode.ts; copy-pasted rather than shared until a third store appears.
import { useSyncExternalStore } from 'react';
import { createSqliteKvStore, type KvStore } from '../storage/kv';

export type FilterPanelName = 'poses' | 'checklist';

export const filterPanelKey = (name: FilterPanelName): string => `app:filterPanelCollapsed:${name}`;

export type FilterPanelStore = {
  /** True when the panel is collapsed to its grabber. */
  get(): boolean;
  set(collapsed: boolean): void;
  subscribe(listener: () => void): () => void;
};

/** Reads once and caches. Any read problem means expanded, because a hidden filter bar on a wedding day looks like a broken app. */
export function createFilterPanelStore(kv: KvStore, name: FilterPanelName): FilterPanelStore {
  const key = filterPanelKey(name);
  let current: boolean | null = null;
  const listeners = new Set<() => void>();
  return {
    get() {
      if (current === null) {
        try {
          current = kv.getItem(key) === 'collapsed';
        } catch (error) {
          console.warn(`filter panel ${name} state not read, using expanded`, error);
          current = false;
        }
      }
      return current;
    },
    set(collapsed) {
      current = collapsed;
      try {
        kv.setItem(key, collapsed ? 'collapsed' : 'expanded');
      } catch (error) {
        console.warn(`filter panel ${name} state not saved`, error);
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

const defaults = new Map<FilterPanelName, FilterPanelStore>();

/** Lazy singleton per screen, so the sqlite kv is not opened at import time. */
export function getDefaultFilterPanelStore(name: FilterPanelName): FilterPanelStore {
  let store = defaults.get(name);
  if (store === undefined) {
    store = createFilterPanelStore(createSqliteKvStore(), name);
    defaults.set(name, store);
  }
  return store;
}

export function useFilterPanelCollapsed(name: FilterPanelName): [boolean, (collapsed: boolean) => void] {
  const store = getDefaultFilterPanelStore(name);
  const collapsed = useSyncExternalStore(store.subscribe, store.get);
  return [collapsed, store.set];
}
