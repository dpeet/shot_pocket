// Device-local choice between the native SwiftUI checklist list and the custom React Native one (docs/todo/custom-checklist-list.md 1.1).
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
import { createDeviceChoiceStore, useDeviceChoice, type DeviceChoiceStore } from './deviceChoiceStore';
import { createSqliteKvStore, type KvStore } from './kv';

export type ChecklistListMode = 'native' | 'custom';

export const CHECKLIST_LIST_KEY = 'app:checklistList';

export type ChecklistListModeStore = DeviceChoiceStore<ChecklistListMode>;

/**
 * Reads once and caches, so both screens agree and a failing kv cannot flip the list mid-session. Nothing stored means Custom
 * (Devon D5, 2026-10-09: Custom is the accepted list); a read error or an unknown stored value means Native, the wedding-day-safe list.
 */
export function createChecklistListModeStore(kv: KvStore): ChecklistListModeStore {
  return createDeviceChoiceStore<ChecklistListMode>({
    kv,
    key: CHECKLIST_LIST_KEY,
    fallback: 'native',
    parse: (stored) => (stored === null || stored === 'custom' ? 'custom' : 'native'),
    serialize: (mode) => mode,
    readWarning: 'checklist list mode not read, using native',
    writeWarning: 'checklist list mode not saved',
  });
}

let defaultStore: ChecklistListModeStore | null = null;

/** Lazy singleton like `getDefaultDocsStore`, so the sqlite kv is not opened at import time. */
export function getDefaultChecklistListModeStore(): ChecklistListModeStore {
  defaultStore ??= createChecklistListModeStore(createSqliteKvStore());
  return defaultStore;
}

export function useChecklistListMode(): [ChecklistListMode, (mode: ChecklistListMode) => void] {
  return useDeviceChoice(getDefaultChecklistListModeStore());
}
