// Device-local collapsed/expanded choice for a screen's filter panel, one kv key per screen so Poses and Checklist remember separately.
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
import { createDeviceChoiceStore, useDeviceChoice, type DeviceChoiceStore } from '../storage/deviceChoiceStore';
import { createSqliteKvStore, type KvStore } from '../storage/kv';

export type FilterPanelName = 'poses' | 'checklist';

export const filterPanelKey = (name: FilterPanelName): string => `app:filterPanelCollapsed:${name}`;

/** True when the panel is collapsed to its grabber. */
export type FilterPanelStore = DeviceChoiceStore<boolean>;

/** Reads once and caches. Any read problem means expanded, because a hidden filter bar on a wedding day looks like a broken app. */
export function createFilterPanelStore(kv: KvStore, name: FilterPanelName): FilterPanelStore {
  return createDeviceChoiceStore<boolean>({
    kv,
    key: filterPanelKey(name),
    fallback: false,
    parse: (stored) => stored === 'collapsed',
    serialize: (collapsed) => (collapsed ? 'collapsed' : 'expanded'),
    readWarning: `filter panel ${name} state not read, using expanded`,
    writeWarning: `filter panel ${name} state not saved`,
  });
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
  return useDeviceChoice(getDefaultFilterPanelStore(name));
}
