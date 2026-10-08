// Developer preview of the storage banner (docs/todo/custom-checklist-list.md 1.75). In memory only, so a restart always clears it.
// It is separate from `useStorageHealth()` on purpose: the real health is what Event "Saving" and the failure captions report, and a preview must not fake it.
import { useSyncExternalStore } from 'react';

let forced = false;
const listeners = new Set<() => void>();

export function setStorageBannerPreview(on: boolean): void {
  if (forced === on) return;
  forced = on;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useStorageBannerPreview(): boolean {
  return useSyncExternalStore(subscribe, () => forced);
}
