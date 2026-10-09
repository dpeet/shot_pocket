// A device-local choice kept under its own kv key and read through useSyncExternalStore (Appearance, checklist list mode, filter panels).
// Each has its own key, not a field of UiState, because `isUiState` rejects a stored object missing a new field, which would reset focus and filters on upgrade.
import { useSyncExternalStore } from 'react';
import type { KvStore } from './kv';

export type DeviceChoiceStore<T> = {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
};

/**
 * Reads once and caches, so every screen agrees and a failing kv cannot flip the choice mid-session. `fallback` is what a read error
 * means (each caller picks the wedding-day-safe value); `parse` turns the stored string, or null when nothing is stored, into the value.
 * A failed write keeps the new value in memory for the session and still notifies.
 */
export function createDeviceChoiceStore<T>(options: {
  kv: KvStore;
  key: string;
  fallback: T;
  parse(raw: string | null): T;
  serialize(value: T): string;
  readWarning: string;
  writeWarning: string;
}): DeviceChoiceStore<T> {
  const { kv, key, fallback, parse, serialize, readWarning, writeWarning } = options;
  let current: T | undefined;
  let loaded = false;
  const listeners = new Set<() => void>();
  return {
    get() {
      if (!loaded) {
        try {
          current = parse(kv.getItem(key));
        } catch (error) {
          console.warn(readWarning, error);
          current = fallback;
        }
        loaded = true;
      }
      return current as T;
    },
    set(value) {
      current = value;
      loaded = true;
      try {
        kv.setItem(key, serialize(value));
      } catch (error) {
        console.warn(writeWarning, error);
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

export function useDeviceChoice<T>(store: DeviceChoiceStore<T>): [T, (value: T) => void] {
  const value = useSyncExternalStore(store.subscribe, store.get);
  return [value, store.set];
}
