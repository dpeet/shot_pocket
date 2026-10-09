// This phone's pose order (docs/todo/pose-grid-reorder.md): a JSON array of pose ids, never synced.
// Its own kv key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
// App-wide rather than per event, because the pose pool (`poses:doc:v1`) and the pack are app-wide.
import { createDeviceChoiceStore, useDeviceChoice, type DeviceChoiceStore } from './deviceChoiceStore';
import { createSqliteKvStore, type KvStore } from './kv';

export const POSE_ORDER_KEY = 'app:poseOrder';

export type PoseOrderStore = DeviceChoiceStore<string[]>;

/**
 * Reads once and caches. Anything that is not a JSON array of strings reads as `[]` (pack order) with a warning,
 * because a corrupt key must never block the grid. A bad shape throws inside `parse`, which the store turns into the fallback plus `readWarning`.
 */
export function createPoseOrderStore(kv: KvStore): PoseOrderStore {
  return createDeviceChoiceStore<string[]>({
    kv,
    key: POSE_ORDER_KEY,
    fallback: [],
    parse: (stored) => {
      if (stored === null) return [];
      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === 'string')) throw new Error('stored pose order is not an array of strings');
      return parsed as string[];
    },
    serialize: (order) => JSON.stringify(order),
    readWarning: 'pose order not read, using pack order',
    writeWarning: 'pose order not saved',
  });
}

let defaultStore: PoseOrderStore | null = null;

/** Lazy singleton like `getDefaultDocsStore`, so the sqlite kv is not opened at import time. */
export function getDefaultPoseOrderStore(): PoseOrderStore {
  defaultStore ??= createPoseOrderStore(createSqliteKvStore());
  return defaultStore;
}

export function usePoseOrder(): [string[], (order: string[]) => void] {
  return useDeviceChoice(getDefaultPoseOrderStore());
}
