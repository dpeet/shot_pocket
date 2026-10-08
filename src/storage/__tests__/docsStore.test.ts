import { formatStamp } from '../../domain/hlc';
import { eventDocKey } from '../../domain/eventDoc';
import { POSES_DOC_KEY } from '../../domain/poses';
import type { CrdtDoc, EventSeed } from '../../domain/types';
import { steppingClock, tinySeed } from '../../domain/__fixtures__/domainFixtures';
import { createDocsStore, DEFAULT_UI, DEVICE_ID_KEY, uiKey } from '../docsStore';
import { createMemoryKvStore, type KvStore } from '../kv';

const T0 = 1_791_000_000_000;
const EVENT_KEY = eventDocKey(tinySeed.eventId);
const UI_KEY = uiKey(tinySeed.eventId);

/** Produces 'd-1aly' for the device id: floor(36 * [0.05, 0.3, 0.6, 0.95]) = [1, 10, 21, 34]. */
function idRandom(): () => number {
  const values = [0.05, 0.3, 0.6, 0.95];
  let i = 0;
  return () => values[i++ % values.length];
}

function makeStore(kv: KvStore, opts: { seed?: EventSeed; startMs?: number } = {}) {
  return createDocsStore({
    kv,
    seed: opts.seed ?? tinySeed,
    clock: steppingClock([opts.startMs ?? T0]),
    random: idRandom(),
  });
}

const storedEventDoc = (kv: { dump(): Record<string, string> }): CrdtDoc => JSON.parse(kv.dump()[EVENT_KEY]) as CrdtDoc;
const a1Status = (store: ReturnType<typeof makeStore>) => store.getSnapshot().event.itemsById.A1.status;

describe('device id', () => {
  it('generates a d-xxxx id on first launch, writes it, and a second store reuses it', () => {
    const kv = createMemoryKvStore();
    const first = makeStore(kv);
    expect(first.getSnapshot().deviceId).toBe('d-1aly');
    expect(kv.dump()[DEVICE_ID_KEY]).toBe('d-1aly');
    const second = createDocsStore({ kv, seed: tinySeed, random: () => 0.99 });
    expect(second.getSnapshot().deviceId).toBe('d-1aly');
  });

  it('replaces an invalid stored id, keeps a raw copy and raises corrupt-recovered', () => {
    const kv = createMemoryKvStore({ [DEVICE_ID_KEY]: 'not an id' });
    const store = makeStore(kv);
    const { deviceId, health } = store.getSnapshot();
    expect(deviceId).toMatch(/^d-[0-9a-z]{4}$/);
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith(`${DEVICE_ID_KEY}:corrupt:`))).toHaveLength(1);
    expect(health.failures[0].kind).toBe('corrupt-recovered');
  });
});

describe('persistence', () => {
  it('round-trips actions and ui through a new store on the same kv', () => {
    const kv = createMemoryKvStore();
    const one = makeStore(kv);
    one.actions.toggleDone('A1');
    one.actions.setPoseUsed('aaaaaaaaaaaa', true);
    one.actions.setDeviceName('Devon');
    one.updateUi({ tab: 'checklist', poseFilter: { moment: 'details', look: null }, shuffleSeed: 7 });

    const two = makeStore(kv, { startMs: T0 + 10_000 });
    expect(two.getSnapshot().event).toEqual(one.getSnapshot().event);
    expect(two.getSnapshot().ui).toEqual(one.getSnapshot().ui);
    expect(two.getSnapshot().ui.shuffleSeed).toBe(7);
    expect(a1Status(two)).toBe('done');
  });

  it('writes synchronously inside the action call', () => {
    const kv = createMemoryKvStore();
    const store = makeStore(kv);
    store.actions.toggleDone('A1');
    // No await between the action and this read.
    expect(storedEventDoc(kv).registers['item/A1/status'].v).toBe('done');
    store.updateUi({ hideDone: true });
    expect(JSON.parse(kv.dump()[UI_KEY]).hideDone).toBe(true);
  });

  it('keeps the poses doc untouched by event actions and writes it for tag overrides', () => {
    const kv = createMemoryKvStore();
    const store = makeStore(kv);
    store.actions.toggleDone('A1');
    expect(JSON.parse(kv.dump()[POSES_DOC_KEY]).registers).toEqual({});
    store.actions.setTagOverride('aaaaaaaaaaaa', { moment: 'details' });
    expect(Object.keys(JSON.parse(kv.dump()[POSES_DOC_KEY]).registers)).not.toHaveLength(0);
  });
});

describe('onLocalWrite', () => {
  it('fires once per changing action, not on a no-op, ui change or applyRemote', () => {
    const store = makeStore(createMemoryKvStore());
    const fired = jest.fn();
    const off = store.onLocalWrite(fired);
    store.actions.toggleDone('A1');
    expect(fired).toHaveBeenCalledTimes(1);
    store.actions.setStatus('A2', 'open'); // already open: no-op
    expect(fired).toHaveBeenCalledTimes(1);
    store.updateUi({ tab: 'checklist' });
    expect(fired).toHaveBeenCalledTimes(1);
    const remote = { 'item/A2/status': { v: 'done' as const, t: formatStamp({ wall: T0 + 5, counter: 0 }, 'd-bbbb') } };
    expect(store.applyRemote({ event: remote, poses: {} })).toEqual({ changed: true });
    expect(fired).toHaveBeenCalledTimes(1);
    store.actions.setPoseUsed('aaaaaaaaaaaa', true);
    expect(fired).toHaveBeenCalledTimes(2);
    off();
    store.actions.setPoseUsed('aaaaaaaaaaaa', false);
    expect(fired).toHaveBeenCalledTimes(2);
  });

  it('notifies subscribers once per action and hands out a stable snapshot between changes', () => {
    const store = makeStore(createMemoryKvStore());
    const listener = jest.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    expect(store.getSnapshot()).toBe(before);
    store.actions.toggleDone('A1');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).not.toBe(before);
  });
});

describe('failure policy (D15)', () => {
  it('recovers from corrupt JSON in the event doc: quarantine, seeded view, banner, rewritten valid', () => {
    const fresh = makeStore(createMemoryKvStore());
    const kv = createMemoryKvStore({ [EVENT_KEY]: '{garbage' });
    const store = makeStore(kv);
    const { health, event } = store.getSnapshot();
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith(`${EVENT_KEY}:corrupt:`))).toHaveLength(1);
    expect(event).toEqual(fresh.getSnapshot().event);
    expect(health.failures[0].kind).toBe('corrupt-recovered');
    expect(health.ok).toBe(false);
    expect(storedEventDoc(kv).schemaVersion).toBe(2);
  });

  it('keeps write-failed sticky across later successful writes, and the edit stays in memory', () => {
    const kv = createMemoryKvStore();
    const store = makeStore(kv);
    kv.failNext('set', new Error('disk full'));
    store.actions.toggleDone('A1');
    expect(a1Status(store)).toBe('done');
    expect(store.getSnapshot().health.failures[0]).toMatchObject({ kind: 'write-failed', key: EVENT_KEY, message: 'disk full' });
    store.actions.toggleDone('A2');
    const { health } = store.getSnapshot();
    expect(health.ok).toBe(false);
    expect(health.failures.map((f) => f.kind)).toEqual(['write-failed']);
    // The later write succeeded and carried both edits.
    expect(storedEventDoc(kv).registers['item/A1/status'].v).toBe('done');
  });

  it('on a read throw: read-failed, seeded view, and no write to that key afterwards', () => {
    const real = createMemoryKvStore();
    const earlier = makeStore(real);
    earlier.actions.toggleDone('A1');
    const stored = real.dump()[EVENT_KEY];

    const flaky: KvStore = {
      getItem(key) {
        if (key === EVENT_KEY) throw new Error('locked');
        return real.getItem(key);
      },
      setItem: (key, value) => real.setItem(key, value),
      removeItem: (key) => real.removeItem(key),
      getAllKeys: () => real.getAllKeys(),
    };
    const store = createDocsStore({ kv: flaky, seed: tinySeed, clock: steppingClock([T0 + 1000]), random: idRandom() });
    expect(store.getSnapshot().health.failures[0]).toMatchObject({ kind: 'read-failed', key: EVENT_KEY });
    expect(a1Status(store)).toBe('open'); // seed, not the stored 'done'
    store.actions.toggleDone('A2');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('done');
    expect(real.dump()[EVENT_KEY]).toBe(stored);
  });

  it('keeps corrupt data in place and stops saving that doc when the quarantine copy fails (review G1)', () => {
    const kv = createMemoryKvStore({ [DEVICE_ID_KEY]: 'd-orig', [EVENT_KEY]: '{garbage' });
    kv.failNext('set', new Error('disk full')); // the first set is the quarantine copy
    const store = makeStore(kv);
    const { health } = store.getSnapshot();
    expect(Object.keys(kv.dump()).filter((k) => k.includes(':corrupt:'))).toHaveLength(0);
    expect(kv.getItem(EVENT_KEY)).toBe('{garbage');
    expect(health.failures[0]).toMatchObject({ kind: 'corrupt-recovered', key: EVENT_KEY });
    expect(health.failures[0].message).not.toMatch(/raw copy at/);
    store.actions.toggleDone('A1');
    expect(a1Status(store)).toBe('done');
    expect(kv.getItem(EVENT_KEY)).toBe('{garbage');
  });

  it('keeps an invalid device id in place when its quarantine copy fails (review G1)', () => {
    const kv = createMemoryKvStore({ [DEVICE_ID_KEY]: 'not an id' });
    kv.failNext('set', new Error('disk full'));
    const store = makeStore(kv);
    expect(store.getSnapshot().deviceId).toMatch(/^d-[0-9a-z]{4}$/);
    expect(kv.getItem(DEVICE_ID_KEY)).toBe('not an id');
    expect(store.getSnapshot().health.failures[0].message).not.toMatch(/raw copy at/);
  });

  it('on a device id read throw: edits stay in memory, nothing is persisted or synced (review G2)', () => {
    const real = createMemoryKvStore({ [DEVICE_ID_KEY]: 'd-orig' });
    makeStore(real); // seeds the docs under d-orig
    const before = real.dump();
    const flaky: KvStore = {
      getItem(key) {
        if (key === DEVICE_ID_KEY) throw new Error('locked');
        return real.getItem(key);
      },
      setItem: (key, value) => real.setItem(key, value),
      removeItem: (key) => real.removeItem(key),
      getAllKeys: () => real.getAllKeys(),
    };
    const store = createDocsStore({ kv: flaky, seed: tinySeed, clock: steppingClock([T0 + 1000]), random: idRandom() });
    const localWrites = jest.fn();
    store.onLocalWrite(localWrites);
    store.actions.toggleDone('A1');
    expect(a1Status(store)).toBe('done');
    expect(store.getSnapshot().health.failures[0]).toMatchObject({ kind: 'read-failed', key: DEVICE_ID_KEY });
    expect(localWrites).not.toHaveBeenCalled();
    expect(real.dump()).toEqual(before);
  });

  it('resets corrupt ui state to defaults without a banner', () => {
    const kv = createMemoryKvStore({ [UI_KEY]: '{"tab": 5' });
    const store = makeStore(kv);
    expect(store.getSnapshot().ui).toEqual(DEFAULT_UI);
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith(`${UI_KEY}:corrupt:`))).toHaveLength(1);
    expect(store.getSnapshot().health.ok).toBe(true);
    expect(store.getSnapshot().health.failures).toEqual([]);
  });
});

describe('seed and clock', () => {
  it('appends new seed items on a seed upgrade and keeps earlier edits', () => {
    const kv = createMemoryKvStore();
    const one = makeStore(kv);
    one.actions.toggleDone('A1');
    const upgraded: EventSeed = {
      ...tinySeed,
      seedHash: 'seedhash-v2',
      items: [...tinySeed.items, { id: 'A4', listId: 'A', label: 'Aunt', people: null, order: 4, examplePoseIds: [] }],
    };
    const two = makeStore(kv, { seed: upgraded, startMs: T0 + 10_000 });
    const listA = two.getSnapshot().event.lists.find((l) => l.id === 'A');
    expect(listA?.active.map((i) => i.id)).toEqual(['A1', 'A2', 'A3', 'A4']);
    expect(a1Status(two)).toBe('done');
    expect(two.getSnapshot().eventDoc.seedHash).toBe('seedhash-v2');
    expect(storedEventDoc(kv).seedHash).toBe('seedhash-v2');
  });

  it('re-seeds the HLC from the docs so a stamp 1 h in the future is exceeded (D5)', () => {
    const kv = createMemoryKvStore();
    makeStore(kv);
    const doc = storedEventDoc(kv);
    const future = formatStamp({ wall: T0 + 3_600_000, counter: 0 }, 'd-1aly');
    doc.registers['item/A3/status'] = { v: 'later', t: future };
    kv.setItem(EVENT_KEY, JSON.stringify(doc));

    const store = makeStore(kv, { startMs: T0 + 1000 });
    store.actions.toggleDone('A1');
    const stamp = store.getSnapshot().eventDoc.registers['item/A1/status'].t;
    expect(stamp > future).toBe(true);
  });
});

describe('applyRemote', () => {
  it('merges, persists, advances the clock past the remote max and keeps a write made during the request', () => {
    const kv = createMemoryKvStore();
    const store = makeStore(kv);
    const snapshotDocs = store.getSyncDocs(); // the push body, taken before the request
    store.actions.toggleDone('A1'); // local write while the request is in flight

    const remoteStamp = formatStamp({ wall: T0 + 7_200_000, counter: 3 }, 'd-bbbb');
    const remote = {
      event: { ...snapshotDocs.event, 'item/B2/status': { v: 'done' as const, t: remoteStamp } },
      poses: {},
    };
    expect(store.applyRemote(remote)).toEqual({ changed: true });
    expect(store.getSnapshot().event.itemsById.B2.status).toBe('done');
    expect(a1Status(store)).toBe('done'); // the stale remote A1 (seed stamp) did not win
    expect(storedEventDoc(kv).registers['item/B2/status'].v).toBe('done');

    store.actions.toggleDone('A2');
    expect(store.getSnapshot().eventDoc.registers['item/A2/status'].t > remoteStamp).toBe(true);
    expect(store.applyRemote(remote)).toEqual({ changed: false });
  });

  it('ignores a malformed remote map instead of corrupting the doc', () => {
    const store = makeStore(createMemoryKvStore());
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad = { 'item/A1/status': { v: 'done', t: 'not-a-stamp' } };
    expect(store.applyRemote({ event: bad as never, poses: {} })).toEqual({ changed: false });
    expect(a1Status(store)).toBe('open');
    warn.mockRestore();
  });
});

describe('undo', () => {
  it('undoes resetChecklist through the store', () => {
    const store = makeStore(createMemoryKvStore());
    store.actions.toggleDone('A1');
    store.actions.setStatus('A2', 'later');
    const undo = store.actions.resetChecklist();
    expect(undo).not.toBeNull();
    expect(a1Status(store)).toBe('open');
    store.actions.undo(undo!);
    expect(a1Status(store)).toBe('done');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('later');
  });
});
