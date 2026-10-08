// Sync status store: when the last successful sync happened and the latest error. Framework-free (same shape as
// docsStore) so the engine and tests need no React; `useSyncStatus` is the thin hook over it.
import { useSyncExternalStore } from 'react';
import { createSqliteKvStore, type KvStore } from '../storage/kv';
import type { RelayFailureKind } from './relayClient';

export type SyncErrorKind = RelayFailureKind | 'misconfigured' | 'disabled';
export type SyncStatusSnapshot = {
  lastSuccessAt: number | null;
  error: { kind: SyncErrorKind; status: number | null; detail: string; at: number } | null;
};

// Per device, never synced. Persisted so a relaunch with no signal still says "4:52 PM · 14 min ago", not "Never" (D7).
export const LAST_SYNC_KEY = 'sync:lastSuccessAt';

export type SyncStatusStore = {
  getSnapshot(): SyncStatusSnapshot;
  subscribe(listener: () => void): () => void;
  recordSuccess(at: number): void;
  recordFailure(kind: SyncErrorKind, detail: string, status: number | null, at: number): void;
};

export function createSyncStatus(kv: KvStore): SyncStatusStore {
  let lastSuccessAt: number | null = null;
  try {
    const raw = kv.getItem(LAST_SYNC_KEY);
    const parsed = raw === null ? NaN : Number(raw);
    lastSuccessAt = Number.isFinite(parsed) ? parsed : null;
  } catch (e) {
    console.warn(`sync status: could not read ${LAST_SYNC_KEY}`, e);
  }
  let snapshot: SyncStatusSnapshot = { lastSuccessAt, error: null };
  const listeners = new Set<() => void>();
  const publish = (next: SyncStatusSnapshot): void => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    recordSuccess(at) {
      // A failed write only loses the persisted timestamp; it must not raise the storage banner, so it just warns.
      try {
        kv.setItem(LAST_SYNC_KEY, String(at));
      } catch (e) {
        console.warn(`sync status: could not write ${LAST_SYNC_KEY}`, e);
      }
      publish({ lastSuccessAt: at, error: null });
    },
    recordFailure(kind, detail, status, at) {
      publish({ ...snapshot, error: { kind, status, detail, at } });
    },
  };
}

let defaultStore: SyncStatusStore | null = null;
/** Lazy, because createSqliteKvStore() is only safe to call inside the app, never at import time under Jest. */
export function getDefaultSyncStatus(): SyncStatusStore {
  defaultStore ??= createSyncStatus(createSqliteKvStore());
  return defaultStore;
}

export function useSyncStatus(store: SyncStatusStore = getDefaultSyncStatus()): SyncStatusSnapshot {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export type SyncLine = { text: string; tone: 'normal' | 'danger' };

function formatClock(ms: number): string {
  const d = new Date(ms);
  const hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}`;
}

export function formatSyncLine(s: SyncStatusSnapshot, nowMs: number): SyncLine {
  const error = s.error;
  if (error) {
    switch (error.kind) {
      case 'misconfigured':
        return { text: 'Sync not configured', tone: 'danger' };
      case 'unauthorized':
        return { text: 'Sync key rejected', tone: 'danger' };
      case 'rejected':
        return { text: `Sync rejected (HTTP ${error.status})`, tone: 'danger' };
      case 'disabled':
        return { text: 'Sync off · storage error', tone: 'danger' };
    }
  }
  let base: string;
  if (s.lastSuccessAt === null) {
    base = 'Never';
  } else {
    const elapsedS = Math.max(0, Math.floor((nowMs - s.lastSuccessAt) / 1000));
    if (elapsedS < 60) {
      base = 'Just now';
    } else {
      const minutes = Math.floor(elapsedS / 60);
      const ago = minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : `${Math.floor(minutes / 1440)} d ago`;
      base = `${formatClock(s.lastSuccessAt)} · ${ago}`;
    }
  }
  const noSignal = error !== null && (error.kind === 'offline' || error.kind === 'server');
  return { text: noSignal ? `${base} · no signal` : base, tone: 'normal' };
}
