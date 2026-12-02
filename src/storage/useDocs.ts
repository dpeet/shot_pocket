// Thin React hooks over the framework-free docs store (D2). `.ts` rather than `.tsx`, so the provider uses createElement.
import { createContext, createElement, useContext, useMemo, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { UiState } from '../domain/types';
import { ACTIVE_EVENT_ID, activeEventSeed, getEventSeed } from '../pack';
import {
  ACTIVE_EVENT_KEY,
  createDocsStore,
  type DocsActions,
  type DocsSnapshot,
  type DocsStore,
  type StorageHealth,
} from './docsStore';
import { createSqliteKvStore } from './kv';

const DocsContext = createContext<DocsStore | null>(null);

export function DocsProvider(props: { store: DocsStore; children: ReactNode }): ReactElement {
  return createElement(DocsContext.Provider, { value: props.store }, props.children);
}

let defaultStore: DocsStore | null = null;

/** Lazy singleton, so screens work before app/_layout.tsx mounts a provider (D3). Tests that skip the provider hit sqlite and fail loudly. */
export function getDefaultDocsStore(): DocsStore {
  if (defaultStore === null) {
    const kv = createSqliteKvStore();
    let storedEventId: string | null = null;
    try {
      storedEventId = kv.getItem(ACTIVE_EVENT_KEY);
    } catch {
      // An unreadable active-event key falls back to the active bundled event.
    }
    let seed = activeEventSeed;
    if (storedEventId !== null) {
      try {
        seed = getEventSeed(storedEventId);
      } catch {
        seed = activeEventSeed;
        try {
          kv.setItem(ACTIVE_EVENT_KEY, ACTIVE_EVENT_ID);
        } catch {
          // A failed KV rewrite must not block boot; the store still opens on the active event.
        }
      }
    }
    defaultStore = createDocsStore({ kv, seed });
  }
  return defaultStore;
}

export function useDocsStore(): DocsStore {
  const provided = useContext(DocsContext);
  return provided ?? getDefaultDocsStore();
}

export function useDocs(): DocsSnapshot & { actions: DocsActions } {
  const store = useDocsStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  // Memoized so consumers see a stable object between store changes.
  return useMemo(() => ({ ...snapshot, actions: store.actions }), [snapshot, store]);
}

export function useUiState(): [UiState, (patch: Partial<UiState>) => void] {
  const store = useDocsStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return [snapshot.ui, store.updateUi];
}

export function useStorageHealth(): StorageHealth {
  const store = useDocsStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot).health;
}
