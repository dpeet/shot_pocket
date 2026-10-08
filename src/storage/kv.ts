// Synchronous key-value adapter. The app uses expo-sqlite's kv-store (sync API, so a write finishes inside the tap handler);
// tests inject the in-memory store, because the native module cannot run under Jest.
import Storage from 'expo-sqlite/kv-store';

export interface KvStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  getAllKeys(): string[];
}

/** Touches `Storage` only inside the methods, because it throws "NativeDatabase is not a constructor" under Jest (S4). */
export function createSqliteKvStore(): KvStore {
  return {
    getItem: (key) => Storage.getItemSync(key),
    setItem: (key, value) => Storage.setItemSync(key, value),
    removeItem: (key) => Storage.removeItemSync(key),
    getAllKeys: () => Storage.getAllKeysSync(),
  };
}

export type MemoryKvStore = KvStore & {
  dump(): Record<string, string>;
  /** The next call of that operation throws, once. 'get' covers getItem; 'set' covers setItem. */
  failNext(op: 'get' | 'set', error?: Error): void;
};

export function createMemoryKvStore(initial: Record<string, string> = {}): MemoryKvStore {
  const data = new Map<string, string>(Object.entries(initial));
  const pending: { get: Error | null; set: Error | null } = { get: null, set: null };
  const takeFailure = (op: 'get' | 'set'): void => {
    const error = pending[op];
    if (error !== null) {
      pending[op] = null;
      throw error;
    }
  };
  return {
    getItem(key) {
      takeFailure('get');
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      takeFailure('set');
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
    getAllKeys() {
      return [...data.keys()];
    },
    dump() {
      return Object.fromEntries(data);
    },
    failNext(op, error = new Error(`memory kv: injected ${op} failure`)) {
      pending[op] = error;
    },
  };
}

export type ReadResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'missing' }
  | { kind: 'corrupt'; quarantineKey: string | null } // null: the raw copy could not be written, so the original is the only copy
  | { kind: 'error'; error: Error };

function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

/**
 * Parse and validate one JSON value. Corrupt data (bad JSON or failing `isValid`) is copied raw to
 * `<key>:corrupt:<ms>` and the original key is left alone: the caller decides what to rewrite.
 */
export function readJson<T>(
  kv: KvStore,
  key: string,
  isValid: (x: unknown) => x is T,
  nowMs: number = Date.now(),
): ReadResult<T> {
  let raw: string | null;
  try {
    raw = kv.getItem(key);
  } catch (e) {
    return { kind: 'error', error: asError(e) };
  }
  if (raw === null) return { kind: 'missing' };
  let parsed: unknown;
  let parsedOk = true;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsedOk = false;
  }
  if (parsedOk && isValid(parsed)) return { kind: 'ok', value: parsed };
  const quarantineKey = `${key}:corrupt:${nowMs}`;
  try {
    kv.setItem(quarantineKey, raw);
  } catch (e) {
    // Reported as null so the caller keeps the original untouched instead of overwriting the only copy (review G1).
    console.warn(`kv: could not quarantine ${key}`, e);
    return { kind: 'corrupt', quarantineKey: null };
  }
  return { kind: 'corrupt', quarantineKey };
}

/** `ms` is how long the write took (shown by the debug route as "last write"). */
export function writeJson(kv: KvStore, key: string, value: unknown): { ok: true; ms: number } | { ok: false; error: Error } {
  const start = performance.now();
  try {
    kv.setItem(key, JSON.stringify(value));
  } catch (e) {
    return { ok: false, error: asError(e) };
  }
  return { ok: true, ms: performance.now() - start };
}
