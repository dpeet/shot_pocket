// The auto-sync loop: debounced push, pull on start / foreground / every 12 s, single flight, merge via applyRemote.
// Framework-free (no React, no React Native) so fake-timer tests and the two-phone test run in the node Jest environment (D2).
// Rules and decisions D3 (ahead check), D4 (background flush), D5 (pause on 401/4xx): docs/todo/wedding-shot-companion-plan.md "Client engine rules".
import { changedKeys } from '../domain/crdt';
import type { SyncState } from '../domain/types';
import { DEVICE_ID_KEY, type DocsSnapshot, type DocsStore } from '../storage/docsStore';
import type { RelayClient, RelayResult } from './relayClient';
import type { SyncStatusStore } from './syncStatus';

export const PUSH_DEBOUNCE_MS = 1500;
export const PULL_INTERVAL_MS = 12000;

export type AppStateLike = {
  currentState: string;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
};
export type SyncEngineDeps = {
  store: DocsStore;
  client: RelayClient | null;
  status: SyncStatusStore;
  appState: AppStateLike;
  now?: () => number;
  debounceMs?: number;
  intervalMs?: number;
};
export type SyncEngine = {
  start(): void;
  stop(): void;
  /** Resolves when no request is in flight and none is queued (an armed debounce timer does not count). For tests. */
  idle(): Promise<void>;
};

/** True when C2 could not read the device id: edits are then unsynced (the store suppresses onLocalWrite too). */
export function isSyncDisabled(snapshot: DocsSnapshot): boolean {
  return snapshot.health.failures.some((f) => f.kind === 'read-failed' && f.key === DEVICE_ID_KEY);
}

type Kind = 'push' | 'pull';

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { store, client, status, appState } = deps;
  const now = deps.now ?? Date.now;
  const debounceMs = deps.debounceMs ?? PUSH_DEBOUNCE_MS;
  const intervalMs = deps.intervalMs ?? PULL_INTERVAL_MS;

  let started = false;
  let stopped = false;
  // Set by a 401 / other 4xx: no interval pulls and no debounced pushes until the next `active` (D5).
  let paused = false;
  let inFlight = false;
  let pendingPush = false;
  let pendingPull = false;
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let pullInterval: ReturnType<typeof setInterval> | null = null;
  let unsubscribeWrites: (() => void) | null = null;
  let appStateSubscription: { remove(): void } | null = null;
  let idleWaiters: (() => void)[] = [];

  const clearPushTimer = (): void => {
    if (pushTimer !== null) clearTimeout(pushTimer);
    pushTimer = null;
  };
  const clearPullInterval = (): void => {
    if (pullInterval !== null) clearInterval(pullInterval);
    pullInterval = null;
  };
  const startPullInterval = (): void => {
    clearPullInterval();
    pullInterval = setInterval(requestPull, intervalMs);
  };

  function resolveIdleIfQuiet(): void {
    if (inFlight || pendingPush || pendingPull) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  function warnFailure(kind: Kind, result: Extract<RelayResult, { ok: false }>): void {
    // Never the key: relayClient's detail strings are key-free by contract.
    console.warn(`syncEngine: ${kind} failed: ${result.kind} status=${result.status ?? 'none'} ${result.detail}`);
  }

  function requestPush(): void {
    if (stopped || paused) return;
    pendingPush = true;
    drain();
  }
  function requestPull(): void {
    if (stopped || paused) return;
    pendingPull = true;
    drain();
  }

  // Push first, because a pull's merge would otherwise run before the edits that triggered it were sent.
  function drain(): void {
    if (inFlight) return;
    if (stopped || paused) {
      pendingPush = false;
      pendingPull = false;
    } else if (pendingPush) {
      pendingPush = false;
      void run('push');
      return;
    } else if (pendingPull) {
      pendingPull = false;
      void run('pull');
      return;
    }
    resolveIdleIfQuiet();
  }

  async function run(kind: Kind): Promise<void> {
    if (client === null) return;
    inFlight = true;
    let result: RelayResult;
    try {
      if (kind === 'push') {
        // The body carries every register, so an armed debounce timer would only resend the same data.
        clearPushTimer();
        const { deviceId, eventId } = store.getSnapshot();
        const docs = store.getSyncDocs();
        const body: SyncState = {
          schemaVersion: 1,
          eventId,
          fromDevice: deviceId,
          docs: { event: { registers: docs.event }, poses: { registers: docs.poses } },
        };
        result = await client.push(body);
      } else {
        result = await client.pull(store.getSnapshot().eventId);
      }
    } catch (error) {
      // The client contract is "never throws"; a violation must not wedge single flight.
      result = { ok: false, kind: 'offline', status: null, detail: error instanceof Error ? error.message : String(error) };
    }
    inFlight = false;
    if (!stopped) {
      try {
        handleResult(kind, result);
      } catch (error) {
        console.warn(`syncEngine: handling ${kind} result failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    drain();
  }

  function handleResult(kind: Kind, result: RelayResult): void {
    if (!result.ok) {
      warnFailure(kind, result);
      status.recordFailure(result.kind, result.detail, result.status, now());
      if (result.kind === 'unauthorized' || result.kind === 'rejected') {
        paused = true;
        clearPullInterval();
        clearPushTimer();
        pendingPush = false;
        pendingPull = false;
      }
      return;
    }
    const remote = result.state.docs;
    // Merges into the CURRENT docs, so a write made while the request was in flight survives.
    store.applyRemote({ event: remote.event.registers, poses: remote.poses.registers });
    status.recordSuccess(now());
    if (kind !== 'pull') return; // D3: no ahead check after a PUT, so a misbehaving server cannot cause a push loop
    const local = store.getSyncDocs();
    const ahead =
      changedKeys(remote.event.registers, local.event).length > 0 || changedKeys(remote.poses.registers, local.poses).length > 0;
    if (ahead) pendingPush = true;
  }

  function onAppStateChange(state: string): void {
    if (state === 'active') {
      paused = false;
      requestPull();
      startPullInterval();
    } else if (state === 'background') {
      clearPullInterval();
      if (pushTimer !== null) {
        clearPushTimer();
        requestPush(); // D4
      }
    }
  }

  return {
    start() {
      if (started || stopped) return;
      started = true;
      if (client === null) {
        console.warn('syncEngine: relay URL or key missing, sync is off');
        status.recordFailure('misconfigured', 'relay URL or key missing', null, now());
        return;
      }
      if (isSyncDisabled(store.getSnapshot())) {
        console.warn('syncEngine: device id unreadable, sync is off');
        status.recordFailure('disabled', 'device id unreadable', null, now());
        return;
      }
      unsubscribeWrites = store.onLocalWrite(() => {
        if (stopped || paused) return;
        clearPushTimer();
        pushTimer = setTimeout(() => {
          pushTimer = null;
          requestPush();
        }, debounceMs);
      });
      appStateSubscription = appState.addEventListener('change', onAppStateChange);
      requestPull();
      if (appState.currentState !== 'background') startPullInterval();
    },
    stop() {
      stopped = true;
      clearPushTimer();
      clearPullInterval();
      unsubscribeWrites?.();
      unsubscribeWrites = null;
      appStateSubscription?.remove();
      appStateSubscription = null;
      pendingPush = false;
      pendingPull = false;
      resolveIdleIfQuiet(); // an in-flight request still settles later; its result is ignored
    },
    idle() {
      if (!inFlight && !pendingPush && !pendingPull) return Promise.resolve();
      return new Promise<void>((resolve) => {
        idleWaiters.push(resolve);
      });
    },
  };
}
