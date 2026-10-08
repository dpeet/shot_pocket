/** @jest-environment node */
// Two simulated phones talk to the REAL relay handler (server/handler.ts + server/store.ts, C3's work) through the
// real relayClient and syncEngine. This test depends on C3's server/ commit: it fails if those files are absent.
// Real timers on purpose: the handler reads request bodies through undici streams, which fake timers can starve.
import { projectEvent } from '../../domain/eventDoc';
import type { CrdtDoc, EventSeed } from '../../domain/types';
import { createDocsStore, type DocsStore } from '../../storage/docsStore';
import { createMemoryKvStore } from '../../storage/kv';
import { createRelayClient } from '../relayClient';
import { createSyncEngine, type AppStateLike, type SyncEngine } from '../syncEngine';
import { createSyncStatus, type SyncStatusStore } from '../syncStatus';

// D15: loaded with requireActual and typed locally, so server/ stays out of the app's tsc graph.
type RelayStore = { read(name: string): CrdtDoc | null; write(name: string, doc: CrdtDoc): void; docs: Map<string, CrdtDoc> };
type Handle = (request: Request, store: RelayStore, key: string) => Promise<Response>;
const { handle } = jest.requireActual<{ handle: Handle }>('../../../server/handler');
const { createMemoryStore } = jest.requireActual<{ createMemoryStore: () => RelayStore }>('../../../server/store');
const seed = jest.requireActual<EventSeed>('../../../content/events/sample-event/event.json');

const KEY = 'k'.repeat(40);
const URL = 'https://relay.test';
const T0 = 1_791_000_000_000;
const POSE_ID = 'aaaaaaaaaaaa';

type Phone = {
  store: DocsStore;
  status: SyncStatusStore;
  engine: SyncEngine;
  wall: { ms: number };
  net: { online: boolean };
  appState: AppStateLike & { emit(state: string): void };
};

/** `deviceRandom` makes the device id: floor(36 * 0.28) = 10 = 'a' (d-aaaa), floor(36 * 0.31) = 11 = 'b' (d-bbbb). */
function makePhone(relay: RelayStore, deviceRandom: number, key = KEY): Phone {
  const wall = { ms: T0 };
  const net = { online: false };
  const store = createDocsStore({ kv: createMemoryKvStore(), seed, clock: () => wall.ms, random: () => deviceRandom });
  const status = createSyncStatus(createMemoryKvStore());
  const listeners = new Set<(state: string) => void>();
  const appState = {
    currentState: 'active',
    addEventListener(_type: 'change', listener: (state: string) => void) {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
    emit(state: string) {
      appState.currentState = state;
      for (const listener of [...listeners]) listener(state);
    },
  };
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (!net.online) throw new TypeError('Network request failed');
    return handle(new Request(url, init), relay, KEY);
  }) as unknown as typeof fetch;
  const client = createRelayClient({ url: URL, key }, { fetchImpl });
  // A short debounce lets offline edits attempt (and fail) a push; the long interval keeps pulls to explicit foregrounds.
  const engine = createSyncEngine({ store, client, status, appState, debounceMs: 5, intervalMs: 600_000 });
  return { store, status, engine, wall, net, appState };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function foreground(phone: Phone): Promise<void> {
  phone.net.online = true;
  phone.appState.emit('active');
  await phone.engine.idle();
}

const view = (phone: Phone, selfId = 'x') => projectEvent(phone.store.getSnapshot().eventDoc, selfId);

let phones: Phone[] = [];
let warn: jest.SpyInstance;
beforeEach(() => {
  phones = [];
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const phone of phones) phone.engine.stop();
  warn.mockRestore();
});

function track(phone: Phone): Phone {
  phones.push(phone);
  return phone;
}

describe('two phones against the real relay handler', () => {
  it('converge after interleaved offline edits', async () => {
    const relay = createMemoryStore();
    const d = track(makePhone(relay, 0.28));
    const w = track(makePhone(relay, 0.31));
    expect(d.store.getSnapshot().deviceId).toBe('d-aaaa');
    expect(w.store.getSnapshot().deviceId).toBe('d-bbbb');

    // Both start online and pull.
    d.net.online = true;
    w.net.online = true;
    d.engine.start();
    w.engine.start();
    await d.engine.idle();
    await w.engine.idle();
    expect(d.status.getSnapshot().error).toBeNull();
    expect(w.status.getSnapshot().error).toBeNull();

    // The first pulls found an empty relay, so the seeded docs were pushed (the ahead check, D3).
    const seededRelay = JSON.stringify([...relay.docs.entries()]);

    // Both go offline and edit; the debounced pushes fail with a network error and change nothing.
    d.net.online = false;
    w.net.online = false;
    d.wall.ms = T0 + 10_000;
    d.store.actions.toggleDone('A1');
    d.store.actions.deleteItem('A8');
    d.store.actions.setPoseUsed(POSE_ID, true);
    d.store.actions.setDeviceName('Devon');
    d.store.actions.setStatus('A5', 'later'); // first writer of A5
    w.wall.ms = T0 + 12_000; // 2 s later on the same wall scale, so W wins A5
    w.store.actions.toggleDone('A2');
    w.store.actions.editItem('A3', { label: 'Groom side, W edit' });
    w.store.actions.setDeviceName('Guest');
    w.store.actions.setStatus('A5', 'done');
    await sleep(40);
    await d.engine.idle();
    await w.engine.idle();
    expect(d.status.getSnapshot().error?.kind).toBe('offline');
    expect(w.status.getSnapshot().error?.kind).toBe('offline');
    expect(JSON.stringify([...relay.docs.entries()])).toBe(seededRelay);

    // D comes online and syncs, then W, then D pulls W's edits.
    await foreground(d);
    expect(d.status.getSnapshot().error).toBeNull();
    await foreground(w);
    expect(w.status.getSnapshot().error).toBeNull();
    await foreground(d);

    expect(d.store.getSyncDocs()).toEqual(w.store.getSyncDocs());
    expect(view(d)).toEqual(view(w));
    expect(view(d).itemsById.A5.status).toBe('done'); // W's later write
    expect(view(d).itemsById.A2.statusInitial).toBe('W');
    expect(view(w).itemsById.A1.statusInitial).toBe('D');
    expect(view(d).itemsById.A8).toBeUndefined();
    expect(view(w).itemsById.A3.label).toBe('Groom side, W edit');
    expect(view(w).usedPoseIds.has(POSE_ID)).toBe(true);
    expect(view(d).deviceNames).toEqual({ 'd-aaaa': 'Devon', 'd-bbbb': 'Guest' });
    // The relay holds the same converged docs.
    expect(relay.docs.get('events/sample-event')?.registers).toEqual(d.store.getSyncDocs().event);
  });

  it('a wrong key leaves W unauthorized and the relay docs unchanged', async () => {
    const relay = createMemoryStore();
    const d = track(makePhone(relay, 0.28));
    const w = track(makePhone(relay, 0.31, 'w'.repeat(40)));

    d.net.online = true;
    d.engine.start();
    await d.engine.idle();
    d.store.actions.toggleDone('A1');
    await sleep(40);
    await d.engine.idle();
    expect(relay.docs.size).toBeGreaterThan(0);
    const stored = JSON.stringify([...relay.docs.entries()]);

    w.net.online = true;
    w.engine.start();
    w.store.actions.toggleDone('A2');
    await sleep(40);
    await w.engine.idle();

    expect(w.status.getSnapshot().error?.kind).toBe('unauthorized');
    expect(w.status.getSnapshot().lastSuccessAt).toBeNull();
    expect(JSON.stringify([...relay.docs.entries()])).toBe(stored);
    expect(w.store.getSnapshot().event.itemsById.A1.status).toBe('open'); // never merged D's edit
  });
});
