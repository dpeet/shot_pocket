// Device-local switch for dragging poses to reorder them (docs/todo/pose-grid-reorder.md), the Experimental gate on the Event screen.
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
// App-wide, and on by default (Devon chose drag on by default, 2026-10-09); a stored choice wins, and turning the switch off keeps the FlatList path reachable.
import { createDeviceChoiceStore, useDeviceChoice, type DeviceChoiceStore } from './deviceChoiceStore';
import { createSqliteKvStore, type KvStore } from './kv';

export const POSE_DRAG_KEY = 'app:poseDrag';

export type PoseDragModeStore = DeviceChoiceStore<boolean>;

/** Reads once and caches. Nothing stored (or a read problem) means on; only a stored 'off' turns it off. */
export function createPoseDragModeStore(kv: KvStore): PoseDragModeStore {
  return createDeviceChoiceStore<boolean>({
    kv,
    key: POSE_DRAG_KEY,
    fallback: true,
    parse: (stored) => stored !== 'off',
    serialize: (on) => (on ? 'on' : 'off'),
    readWarning: 'pose drag mode not read, using on',
    writeWarning: 'pose drag mode not saved',
  });
}

let defaultStore: PoseDragModeStore | null = null;

/** Lazy singleton like `getDefaultDocsStore`, so the sqlite kv is not opened at import time. */
export function getDefaultPoseDragModeStore(): PoseDragModeStore {
  defaultStore ??= createPoseDragModeStore(createSqliteKvStore());
  return defaultStore;
}

export function usePoseDragMode(): [boolean, (on: boolean) => void] {
  return useDeviceChoice(getDefaultPoseDragModeStore());
}
