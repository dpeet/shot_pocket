/** @jest-environment node */
import { handle, type Store } from '../handler';
import { createMemoryStore } from '../store';
import type { RegisterMap, SyncState } from '../../src/domain/types';

const KEY = 'k'.repeat(40);
const BASE = 'http://relay.test';
const stamp = (ms: number, device = 'd-a'): string => `${String(ms).padStart(15, '0')}:00000:${device}`;

function state(event: RegisterMap, poses: RegisterMap = {}, fromDevice = 'd-a', eventId = 'sample-event'): SyncState {
  return { schemaVersion: 1, eventId, fromDevice, docs: { event: { registers: event }, poses: { registers: poses } } };
}

const auth = { authorization: `Bearer ${KEY}` };
const get = (store: Store, eventId = 'sample-event', headers: Record<string, string> = auth) =>
  handle(new Request(`${BASE}/v1/events/${eventId}/state`, { headers }), store, KEY);
const put = (store: Store, body: unknown, eventId = 'sample-event', headers: Record<string, string> = auth) =>
  handle(
    new Request(`${BASE}/v1/events/${eventId}/state`, {
      method: 'PUT',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    store,
    KEY,
  );
const bodyOf = async (response: Response): Promise<SyncState> => (await response.json()) as SyncState;

describe('relay handler', () => {
  describe('auth', () => {
    it('returns 401 without an Authorization header', async () => {
      expect((await get(createMemoryStore(), 'sample-event', {})).status).toBe(401);
    });
    it('returns 401 for a wrong key', async () => {
      expect((await get(createMemoryStore(), 'sample-event', { authorization: 'Bearer nope' })).status).toBe(401);
    });
    it('returns 401 for a Basic scheme carrying the right key', async () => {
      expect((await get(createMemoryStore(), 'sample-event', { authorization: `Basic ${KEY}` })).status).toBe(401);
    });
    it('checks auth before the eventId and the body', async () => {
      expect((await put(createMemoryStore(), 'not json', '..%2Fx', {})).status).toBe(401);
    });
  });

  describe('validation', () => {
    it.each([['..%2Fx'], ['UPPER'], ['a'.repeat(65)]])('returns 400 for eventId %s', async (eventId) => {
      expect((await get(createMemoryStore(), eventId)).status).toBe(400);
    });
    it('returns 400 for invalid JSON', async () => {
      expect((await put(createMemoryStore(), '{nope')).status).toBe(400);
    });
    it('returns 400 for a wrong schemaVersion', async () => {
      expect((await put(createMemoryStore(), { ...state({}), schemaVersion: 2 })).status).toBe(400);
    });
    it('returns 400 for a register missing t', async () => {
      const response = await put(createMemoryStore(), state({ 'item/A1/status': { v: 'done' } as never }));
      expect(response.status).toBe(400);
      expect(await response.text()).toContain('malformed t');
    });
    it('returns 400 for a malformed stamp', async () => {
      expect((await put(createMemoryStore(), state({ 'item/A1/status': { v: 'done', t: 'yesterday' } }))).status).toBe(400);
    });
    it('returns 400 for a malformed poses register map', async () => {
      expect((await put(createMemoryStore(), state({}, { 'bogus-key': { v: true, t: stamp(1) } }))).status).toBe(400);
    });
  });

  describe('body size', () => {
    const big = JSON.stringify({ pad: 'x'.repeat(600 * 1024) });
    it('returns 413 over 512 KiB without Content-Length', async () => {
      expect((await put(createMemoryStore(), big)).status).toBe(413);
    });
    it('returns 413 over 512 KiB from Content-Length before reading the body', async () => {
      const response = await handle(
        new Request(`${BASE}/v1/events/sample-event/state`, {
          method: 'PUT',
          headers: { ...auth, 'content-length': String(600 * 1024) },
          body: '{}',
        }),
        createMemoryStore(),
        KEY,
      );
      expect(response.status).toBe(413);
    });
  });

  describe('state', () => {
    it('GET of an unknown event returns empty registers', async () => {
      const response = await get(createMemoryStore());
      expect(response.status).toBe(200);
      const body = await bodyOf(response);
      expect(body.fromDevice).toBe('relay');
      expect(body.eventId).toBe('sample-event');
      expect(body.docs).toEqual({ event: { registers: {} }, poses: { registers: {} } });
    });

    it.each([
      ['done first, open later', 'done', 'open'],
      ['open first, done later', 'open', 'done'],
    ])('PUT keeps the later write per key (%s)', async (_label, first, second) => {
      // Device A writes at t1 and device B at t2 > t1; the arrival order is the variable.
      const a = state({ 'item/A1/status': { v: 'done', t: stamp(1000, 'd-a') } });
      const b = state({ 'item/A1/status': { v: 'open', t: stamp(2000, 'd-b') } }, {}, 'd-b');
      const [firstBody, secondBody] = first === 'done' ? [a, b] : [b, a];
      expect(second).not.toBe(first);
      const store = createMemoryStore();
      await put(store, firstBody);
      const merged = await bodyOf(await put(store, secondBody));
      expect(merged.docs.event.registers['item/A1/status'].v).toBe('open');
      const read = await bodyOf(await get(store));
      expect(read.docs.event.registers['item/A1/status']).toEqual({ v: 'open', t: stamp(2000, 'd-b') });
    });

    it('PUT is idempotent', async () => {
      const store = createMemoryStore();
      const body = state({ 'item/A1/status': { v: 'done', t: stamp(1000) } }, { 'pose/p1/used': { v: true, t: stamp(1001) } });
      const first = await bodyOf(await put(store, body));
      const stored = JSON.stringify([...store.docs.entries()]);
      const second = await bodyOf(await put(store, body));
      expect(second).toEqual(first);
      expect(JSON.stringify([...store.docs.entries()])).toBe(stored);
    });

    it('shares the poses doc across event ids', async () => {
      const store = createMemoryStore();
      await put(store, state({}, { 'pose/p1/used': { v: true, t: stamp(1000) } }, 'd-a', 'event-x'), 'event-x');
      const other = await bodyOf(await get(store, 'event-y'));
      expect(other.docs.poses.registers['pose/p1/used'].v).toBe(true);
      expect(other.docs.event.registers).toEqual({});
    });

    it.each([
      ['missing', undefined],
      ['for another event', 'event-x'],
    ])('returns 400 when the body eventId is %s (review G3)', async (_label, bodyEventId) => {
      const store = createMemoryStore();
      const body = { ...state({ 'item/A1/status': { v: 'done', t: stamp(1000) } }), eventId: bodyEventId };
      const response = await put(store, body);
      expect(response.status).toBe(400);
      expect((await bodyOf(await get(store))).docs.event.registers).toEqual({});
    });

    it('keeps both registers when two PUT bodies arrive interleaved (review G1)', async () => {
      // Both requests are in flight before either body arrives, so a read taken before the body would be stale.
      const store = createMemoryStore();
      const streamed = (body: SyncState) => {
        let release: () => void = () => undefined;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            release = () => {
              controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
              controller.close();
            };
          },
        });
        const request = new Request(`${BASE}/v1/events/sample-event/state`, {
          method: 'PUT',
          headers: auth,
          body: stream,
          duplex: 'half',
        } as RequestInit);
        return { pending: handle(request, store, KEY), release: () => release() };
      };
      const a = streamed(state({ 'pose/a/used': { v: true, t: stamp(1000, 'd-a') } }));
      const b = streamed(state({ 'pose/b/used': { v: true, t: stamp(1001, 'd-b') } }, {}, 'd-b'));
      a.release();
      b.release();
      const [ra, rb] = await Promise.all([a.pending, b.pending]);
      expect([ra.status, rb.status]).toEqual([200, 200]);
      const stored = (await bodyOf(await get(store))).docs.event.registers;
      expect(Object.keys(stored).sort()).toEqual(['pose/a/used', 'pose/b/used']);
    });

    it('does not write when the PUT adds nothing', async () => {
      const store = createMemoryStore();
      const write = jest.spyOn(store, 'write');
      await put(store, state({}));
      expect(write).not.toHaveBeenCalled();
    });
  });

  describe('routing', () => {
    it('serves /healthz without auth', async () => {
      const response = await handle(new Request(`${BASE}/healthz`), createMemoryStore(), KEY);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('ok');
    });
    it('returns 404 for unknown paths', async () => {
      expect((await handle(new Request(`${BASE}/nope`, { headers: auth }), createMemoryStore(), KEY)).status).toBe(404);
    });
    it('returns 405 for other methods on the state path', async () => {
      const response = await handle(new Request(`${BASE}/v1/events/sample-event/state`, { method: 'DELETE', headers: auth }), createMemoryStore(), KEY);
      expect(response.status).toBe(405);
    });
    it('returns 405 for POST /healthz', async () => {
      expect((await handle(new Request(`${BASE}/healthz`, { method: 'POST' }), createMemoryStore(), KEY)).status).toBe(405);
    });
  });

  it('returns 500 with the message when the store throws', async () => {
    const broken: Store = {
      read: () => {
        throw new Error('disk on fire');
      },
      write: () => {
        throw new Error('disk on fire');
      },
    };
    const response = await get(broken);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('disk on fire');
  });
});
