/** @jest-environment node */
// Engine rules from docs/todo/wedding-shot-companion-plan.md "Client engine rules" and the P14 test list. No network, no React:
// a fake RelayClient hands out deferred promises, so each test decides when and how a request settles.
import { changedKeys } from '../../domain/crdt';
import { steppingClock } from '../../domain/__fixtures__/domainFixtures';
import { eventDocKey, projectEvent } from '../../domain/eventDoc';
import type { CrdtDoc, EventSeed, RegisterMap, SyncState } from '../../domain/types';
import { createDocsStore, type DocsStore } from '../../storage/docsStore';
import { createMemoryKvStore, type MemoryKvStore } from '../../storage/kv';
import type { RelayClient, RelayResult } from '../relayClient';
import { createSyncEngine, isSyncDisabled, PULL_INTERVAL_MS, PUSH_DEBOUNCE_MS, type AppStateLike } from '../syncEngine';
import { createSyncStatus } from '../syncStatus';

// Not `src/pack`: that imports the gitignored pack/ JSON, which the node environment need not load.
const seed = jest.requireActual<EventSeed>('../../../content/events/sample-event/event.json');
const EVENT_ID = 'sample-event';
const T0 = 1_791_000_000_000;
const NOW = 1_791_000_123_456;

type Docs = { event: RegisterMap; poses: RegisterMap };
type Call = { kind: 'pull' | 'push'; state: SyncState | null; settled: boolean; answer(result: RelayResult): void };

const okResult = (docs: Docs): RelayResult => ({
  ok: true,
  state: { schemaVersion: 1, eventId: EVENT_ID, fromDevice: 'relay', docs: { event: { registers: docs.event }, poses: { registers: docs.poses } } },
});
const failResult = (kind: 'offline' | 'server' | 'unauthorized' | 'rejected', status: number | null = null): RelayResult => ({
  ok: false,
  kind,
  status,
  detail: `fake ${kind}`,
});

function fakeClient(): { client: RelayClient; calls: Call[]; pulls(): Call[]; pushes(): Call[] } {
  const calls: Call[] = [];
  const open = (kind: Call['kind'], state: SyncState | null): Promise<RelayResult> =>
    new Promise((resolve) => {
      const call: Call = {
        kind,
        state,
        settled: false,
        answer(result) {
          call.settled = true;
          resolve(result);
        },
      };
      calls.push(call);
    });
  return {
    client: { pull: () => open('pull', null), push: (state) => open('push', state) },
    calls,
    pulls: () => calls.filter((c) => c.kind === 'pull'),
    pushes: () => calls.filter((c) => c.kind === 'push'),
  };
}

function fakeAppState(initial = 'active'): AppStateLike & { emit(state: string): void; listenerCount(): number } {
  const listeners = new Set<(state: string) => void>();
  const appState = {
    currentState: initial,
    addEventListener(_type: 'change', listener: (state: string) => void) {
      listeners.add(listener);
      return { remove: () => void listeners.delete(listener) };
    },
    emit(state: string) {
      appState.currentState = state;
      for (const listener of [...listeners]) listener(state);
    },
    listenerCount: () => listeners.size,
  };
  return appState;
}

function makeStore(opts: { kv?: MemoryKvStore; deviceRandom?: number } = {}): { store: DocsStore; kv: MemoryKvStore } {
  const kv = opts.kv ?? createMemoryKvStore();
  const store = createDocsStore({ kv, seed, clock: steppingClock([T0]), random: () => opts.deviceRandom ?? 0.28 });
  return { store, kv };
}

function setup(opts: { client?: null; failDeviceRead?: boolean; appState?: string; now?: () => number } = {}) {
  const kv = createMemoryKvStore();
  if (opts.failDeviceRead) kv.failNext('get'); // the device id is the first key the store reads
  const { store } = makeStore({ kv });
  const fake = fakeClient();
  const status = createSyncStatus(createMemoryKvStore());
  const appState = fakeAppState(opts.appState);
  const engine = createSyncEngine({
    store,
    client: opts.client === null ? null : fake.client,
    status,
    appState,
    now: opts.now,
  });
  return { store, kv, fake, status, appState, engine };
}

const flush = async (ms = 0): Promise<void> => {
  await jest.advanceTimersByTimeAsync(ms);
};
const errorKind = (status: ReturnType<typeof createSyncStatus>): string | undefined => status.getSnapshot().error?.kind;
const viewOf = (registers: RegisterMap) => projectEvent({ ...makeStore().store.getSnapshot().eventDoc, registers } as CrdtDoc, 'x');

let warn: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.useRealTimers();
  warn.mockRestore();
});

describe('spec criteria', () => {
  it('a local write triggers exactly one PUT after 1.5 s of quiet, carrying every write', async () => {
    const { store, fake, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();

    store.actions.toggleDone('A1');
    await flush(500);
    store.actions.toggleDone('A2');
    await flush(500);
    store.actions.toggleDone('A3');
    await flush(PUSH_DEBOUNCE_MS - 1);
    expect(fake.pushes()).toHaveLength(0);
    await flush(1);
    expect(fake.pushes()).toHaveLength(1);

    const body = fake.pushes()[0].state;
    expect(body).toEqual({
      schemaVersion: 1,
      eventId: EVENT_ID,
      fromDevice: store.getSnapshot().deviceId,
      docs: { event: { registers: store.getSyncDocs().event }, poses: { registers: store.getSyncDocs().poses } },
    });
    const view = viewOf(body?.docs.event.registers ?? {});
    expect(['A1', 'A2', 'A3'].map((id) => view.itemsById[id].status)).toEqual(['done', 'done', 'done']);

    await flush(PUSH_DEBOUNCE_MS * 2);
    expect(fake.pushes()).toHaveLength(1);
  });

  it('foregrounding triggers a GET immediately', async () => {
    const { store, fake, appState, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();

    appState.emit('background');
    expect(fake.pulls()).toHaveLength(1);
    appState.emit('active');
    expect(fake.pulls()).toHaveLength(2);
  });

  it('the 12 s interval stops in the background', async () => {
    const { store, fake, appState, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();

    for (let i = 1; i <= 3; i += 1) {
      await flush(PULL_INTERVAL_MS);
      expect(fake.pulls()).toHaveLength(1 + i);
      fake.pulls()[i].answer(okResult(store.getSyncDocs()));
      await flush();
    }
    appState.emit('background');
    await flush(120_000);
    expect(fake.calls).toHaveLength(4);
  });

  it('a write made while a request is in flight survives the merge, and a PUT follows', async () => {
    const { store, kv, fake, engine } = setup();
    engine.start();
    const before = store.getSyncDocs();

    store.actions.toggleDone('A1');
    fake.pulls()[0].answer(okResult(before)); // the server's answer predates the write
    await flush();

    expect(store.getSnapshot().event.itemsById.A1.status).toBe('done');
    const stored = JSON.parse(kv.dump()[eventDocKey(EVENT_ID)]) as CrdtDoc;
    expect(projectEvent(stored, 'x').itemsById.A1.status).toBe('done');
    expect(fake.pushes()).toHaveLength(1);
    expect(viewOf(fake.pushes()[0].state?.docs.event.registers ?? {}).itemsById.A1.status).toBe('done');
  });

  it.each(['offline', 'server'] as const)('%s error changes nothing but the status line, and the next interval retries', async (kind) => {
    const { store, fake, status, engine } = setup();
    const before = store.getSyncDocs();
    engine.start();
    fake.pulls()[0].answer(failResult(kind, kind === 'server' ? 502 : null));
    await flush();

    expect(store.getSyncDocs()).toEqual(before);
    expect(errorKind(status)).toBe(kind);
    expect(status.getSnapshot().lastSuccessAt).toBeNull();
    await flush(PULL_INTERVAL_MS);
    expect(fake.pulls()).toHaveLength(2);
  });

  it.each(['unauthorized', 'rejected'] as const)('%s answer pauses the loop until the next foreground (D5)', async (kind) => {
    const { store, fake, status, appState, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(failResult(kind, kind === 'unauthorized' ? 401 : 400));
    await flush();
    expect(errorKind(status)).toBe(kind);

    await flush(60_000);
    store.actions.toggleDone('A1');
    await flush(PUSH_DEBOUNCE_MS);
    store.actions.toggleDone('A2');
    await flush(PUSH_DEBOUNCE_MS);
    expect(fake.calls).toHaveLength(1);

    appState.emit('active');
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].kind).toBe('pull');
    // The interval is back too.
    fake.calls[1].answer(okResult(store.getSyncDocs()));
    await flush(PULL_INTERVAL_MS);
    expect(fake.pulls().length).toBeGreaterThanOrEqual(3);
  });
});

describe('engine rules', () => {
  it('pulls once immediately on start and records success with now()', async () => {
    const { store, fake, status, engine } = setup({ now: () => NOW });
    engine.start();
    expect(fake.calls.map((c) => c.kind)).toEqual(['pull']);
    fake.calls[0].answer(okResult(store.getSyncDocs()));
    await engine.idle();
    expect(status.getSnapshot()).toEqual({ lastSuccessAt: NOW, error: null });
  });

  it('starts no interval when the app starts in the background, and active starts it', async () => {
    const { store, fake, appState, engine } = setup({ appState: 'background' });
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush(PULL_INTERVAL_MS * 3);
    expect(fake.calls).toHaveLength(1);

    appState.emit('active');
    fake.pulls()[1].answer(okResult(store.getSyncDocs()));
    await flush(PULL_INTERVAL_MS);
    expect(fake.pulls()).toHaveLength(3);
  });

  it('single flight: a push trigger during a pending GET sends nothing until it settles, then exactly one PUT', async () => {
    const { store, fake, engine } = setup();
    engine.start();
    store.actions.toggleDone('A1');
    await flush(PUSH_DEBOUNCE_MS);
    expect(fake.calls).toHaveLength(1);

    fake.pulls()[0].answer(okResult(store.getSyncDocs())); // remote already has the write, so only the queued push remains
    await flush();
    expect(fake.pushes()).toHaveLength(1);
    expect(fake.calls).toHaveLength(2);
  });

  it('single flight: an interval tick during a pending GET queues one more GET after it settles', async () => {
    const { store, fake, engine } = setup();
    engine.start();
    await flush(PULL_INTERVAL_MS * 2);
    expect(fake.calls).toHaveLength(1);
    fake.calls[0].answer(okResult(store.getSyncDocs()));
    await flush();
    expect(fake.pulls()).toHaveLength(2);
  });

  it('drains a queued push before a queued pull', async () => {
    const { store, fake, appState, engine } = setup();
    engine.start();
    store.actions.toggleDone('A1');
    await flush(PUSH_DEBOUNCE_MS); // queues a push
    appState.emit('active'); // queues a pull
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();
    expect(fake.calls.map((c) => c.kind)).toEqual(['pull', 'push']);
    fake.pushes()[0].answer(okResult(store.getSyncDocs()));
    await flush();
    expect(fake.calls.map((c) => c.kind)).toEqual(['pull', 'push', 'pull']);
  });

  it('D3: a local edit the GET lacks is pushed; the PUT answer causes no further request', async () => {
    const { store, fake, engine } = setup();
    const seedOnly = store.getSyncDocs();
    store.actions.toggleDone('A1'); // before start(), so no debounce is armed
    engine.start();
    fake.pulls()[0].answer(okResult(seedOnly));
    await flush();
    expect(fake.pushes()).toHaveLength(1);

    // A server that answers with a state still behind the local docs must not cause a push loop.
    fake.pushes()[0].answer(okResult(seedOnly));
    await flush();
    expect(fake.calls).toHaveLength(2);
  });

  it('D3: a GET that is a superset of the local docs sends no PUT', async () => {
    const { store, fake, engine } = setup();
    store.actions.toggleDone('A1');
    const other = makeStore({ deviceRandom: 0.31 }).store;
    other.applyRemote(store.getSyncDocs());
    other.actions.toggleDone('A2');
    engine.start();
    fake.pulls()[0].answer(okResult(other.getSyncDocs()));
    await flush();

    expect(store.getSnapshot().event.itemsById.A2.status).toBe('done');
    expect(changedKeys(other.getSyncDocs().event, store.getSyncDocs().event)).toEqual([]);
    expect(fake.pushes()).toHaveLength(0);
  });

  it('D4: backgrounding flushes an armed push immediately and stops the interval', async () => {
    const { store, fake, appState, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();

    store.actions.toggleDone('A1');
    await flush(500);
    appState.emit('background');
    expect(fake.pushes()).toHaveLength(1);

    fake.pushes()[0].answer(okResult(store.getSyncDocs()));
    await flush(PUSH_DEBOUNCE_MS + PULL_INTERVAL_MS * 2);
    expect(fake.calls).toHaveLength(2);
  });

  it('backgrounding with no armed push sends nothing', async () => {
    const { store, fake, appState, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();
    appState.emit('background');
    await flush();
    expect(fake.calls).toHaveLength(1);
  });

  it('client null records misconfigured and makes no requests', async () => {
    const { store, status, appState, engine } = setup({ client: null });
    engine.start();
    store.actions.toggleDone('A1');
    await flush(PULL_INTERVAL_MS * 2);
    expect(errorKind(status)).toBe('misconfigured');
    expect(appState.listenerCount()).toBe(0);
    await engine.idle();
  });

  it('an unreadable device id records disabled and makes no requests', async () => {
    const { store, fake, status, engine } = setup({ failDeviceRead: true });
    expect(isSyncDisabled(store.getSnapshot())).toBe(true);
    engine.start();
    store.actions.toggleDone('A1');
    await flush(PULL_INTERVAL_MS * 2);
    expect(errorKind(status)).toBe('disabled');
    expect(fake.calls).toHaveLength(0);
  });

  it('isSyncDisabled is false for a healthy store', () => {
    expect(isSyncDisabled(makeStore().store.getSnapshot())).toBe(false);
  });

  it('stop() clears timers and listeners and ignores a late response', async () => {
    const { store, fake, status, appState, engine } = setup();
    engine.start();
    store.actions.toggleDone('A1'); // arms the debounce timer
    const afterWrite = store.getSyncDocs();
    engine.stop();
    expect(appState.listenerCount()).toBe(0);

    const other = makeStore({ deviceRandom: 0.31 }).store;
    other.actions.toggleDone('A2');
    fake.pulls()[0].answer(okResult(other.getSyncDocs()));
    await flush(PULL_INTERVAL_MS * 3);

    expect(store.getSyncDocs()).toEqual(afterWrite);
    expect(status.getSnapshot()).toEqual({ lastSuccessAt: null, error: null });
    expect(fake.calls).toHaveLength(1);
    store.actions.toggleDone('A3');
    await flush(PUSH_DEBOUNCE_MS);
    expect(fake.calls).toHaveLength(1);
    await engine.idle();
  });

  it('idle() resolves only once nothing is in flight or queued', async () => {
    const { store, fake, engine } = setup();
    engine.start();
    let idle = false;
    void engine.idle().then(() => {
      idle = true;
    });
    await flush();
    expect(idle).toBe(false);
    fake.pulls()[0].answer(okResult(store.getSyncDocs()));
    await flush();
    expect(idle).toBe(true);
  });

  it('warns once per failure with kind, status and detail, and never the key', async () => {
    const { fake, engine } = setup();
    engine.start();
    fake.pulls()[0].answer(failResult('server', 502));
    await flush();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('server');
    expect(warn.mock.calls[0][0]).toContain('502');
    expect(warn.mock.calls[0][0]).toContain('fake server');
  });
});

// Review focus (C4 review): can a local write fail to reach the relay, can single flight wedge, can a pause strand sync?
describe('no lost writes, no wedge, no stranding', () => {
  it('an equal key set with a newer local t counts as ahead and is pushed', async () => {
    const { store, fake, engine } = setup();
    const seedOnly = store.getSyncDocs();
    store.actions.toggleDone('A1'); // item/A1/status already exists in the seed: same keys, newer t
    expect(Object.keys(store.getSyncDocs().event).sort()).toEqual(Object.keys(seedOnly.event).sort());
    // toggleDone also force-writes item/A1/deleted=false (C2 D21); both keys already exist, only their t moved.
    expect(changedKeys(seedOnly.event, store.getSyncDocs().event)).toEqual(['item/A1/deleted', 'item/A1/status']);
    engine.start();
    fake.pulls()[0].answer(okResult(seedOnly));
    await flush();
    expect(fake.pushes()).toHaveLength(1);
    expect(viewOf(fake.pushes()[0].state?.docs.event.registers ?? {}).itemsById.A1.status).toBe('done');
  });

  it('a lost PUT response is re-sent by the next pull', async () => {
    const { store, fake, engine } = setup();
    const seedOnly = store.getSyncDocs();
    engine.start();
    fake.pulls()[0].answer(okResult(seedOnly));
    await flush();
    store.actions.toggleDone('A1');
    await flush(PUSH_DEBOUNCE_MS);
    expect(fake.pushes()).toHaveLength(1);
    fake.pushes()[0].answer(failResult('offline')); // the PUT may or may not have reached the relay
    await flush(PULL_INTERVAL_MS);
    expect(fake.pulls()).toHaveLength(2);
    fake.pulls()[1].answer(okResult(seedOnly)); // the relay never got it
    await flush();
    expect(fake.pushes()).toHaveLength(2);
    expect(viewOf(fake.pushes()[1].state?.docs.event.registers ?? {}).itemsById.A1.status).toBe('done');
  });

  it('a write made just before the app was killed (no flush) is pushed by the next launch', async () => {
    const first = setup();
    const seedOnly = first.store.getSyncDocs();
    first.engine.start();
    first.fake.pulls()[0].answer(okResult(seedOnly));
    await flush();
    first.store.actions.toggleDone('A1'); // persisted synchronously; the debounce never fires
    first.engine.stop(); // the process dies

    const { store } = makeStore({ kv: first.kv }); // cold start on the same disk
    const fake = fakeClient();
    const engine = createSyncEngine({ store, client: fake.client, status: createSyncStatus(createMemoryKvStore()), appState: fakeAppState() });
    engine.start();
    fake.pulls()[0].answer(okResult(seedOnly));
    await flush();
    expect(fake.pushes()).toHaveLength(1);
    expect(viewOf(fake.pushes()[0].state?.docs.event.registers ?? {}).itemsById.A1.status).toBe('done');
  });

  it('a client that throws does not leave the in-flight flag stuck', async () => {
    const { store } = makeStore();
    let calls = 0;
    const client: RelayClient = {
      pull: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error('boom')) : Promise.resolve(okResult(store.getSyncDocs()));
      },
      push: () => Promise.resolve(okResult(store.getSyncDocs())),
    };
    const status = createSyncStatus(createMemoryKvStore());
    const engine = createSyncEngine({ store, client, status, appState: fakeAppState() });
    engine.start();
    await flush();
    expect(errorKind(status)).toBe('offline');
    await flush(PULL_INTERVAL_MS);
    expect(calls).toBe(2);
    await engine.idle();
    expect(status.getSnapshot().error).toBeNull();
  });

  it('a timed-out request (an offline result) frees single flight for the next trigger', async () => {
    const { fake, engine, status } = setup();
    engine.start();
    fake.pulls()[0].answer(failResult('offline')); // what relayClient returns after its 8 s timer
    await flush(PULL_INTERVAL_MS);
    expect(errorKind(status)).toBe('offline');
    expect(fake.pulls()).toHaveLength(2);
  });

  it('writes made during a 401/4xx pause reach the relay after the next foreground', async () => {
    const { store, fake, appState, engine } = setup();
    const seedOnly = store.getSyncDocs();
    engine.start();
    fake.pulls()[0].answer(failResult('rejected', 403));
    await flush();
    store.actions.toggleDone('A1');
    await flush(PULL_INTERVAL_MS * 3);
    expect(fake.calls).toHaveLength(1); // paused: nothing sent

    appState.emit('background');
    appState.emit('active'); // unlocking the phone
    fake.pulls()[1].answer(okResult(seedOnly));
    await flush();
    expect(fake.pushes()).toHaveLength(1);
    expect(viewOf(fake.pushes()[0].state?.docs.event.registers ?? {}).itemsById.A1.status).toBe('done');
  });
});
