import type { SyncState } from '../../domain/types';
import { createRelayClient, parseSyncState, readRelayConfig, RELAY_TIMEOUT_MS } from '../relayClient';

const EVENT_ID = 'sample-event';
const URL = 'https://relay.test';
const KEY = 'super-secret-key-1234567890';
const STAMP = '000001791000000:00000:d-aaaa';

const state: SyncState = {
  schemaVersion: 1,
  eventId: EVENT_ID,
  fromDevice: 'd-aaaa',
  docs: {
    event: { registers: { 'item/A1/done': { v: true, t: STAMP } } },
    poses: { registers: { 'pose/aaaaaaaaaaaa/used': { v: false, t: STAMP } } },
  },
};

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const textResponse = (body: string, status: number): Response => new Response(body, { status });

function clientWith(fetchImpl: jest.Mock, timeoutMs?: number) {
  return createRelayClient({ url: URL, key: KEY }, { fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs });
}

describe('requests', () => {
  it('GETs {url}/v1/events/{eventId}/state with the Bearer header and no key in the URL', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse(state));
    await clientWith(fetchImpl).pull(EVENT_ID);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${URL}/v1/events/${EVENT_ID}/state`);
    expect(url).not.toContain(KEY);
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
  });

  it('PUTs the JSON body with a Content-Type header', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse(state));
    await clientWith(fetchImpl).push(state);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${URL}/v1/events/${EVENT_ID}/state`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body as string)).toEqual(state);
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers.Authorization).toBe(`Bearer ${KEY}`);
  });
});

describe('classification', () => {
  it('200 with a valid state is ok and carries the parsed state', async () => {
    const result = await clientWith(jest.fn().mockResolvedValue(jsonResponse(state))).pull(EVENT_ID);
    expect(result).toEqual({ ok: true, state });
  });

  it('401 is unauthorized', async () => {
    const result = await clientWith(jest.fn().mockResolvedValue(textResponse('no', 401))).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'unauthorized', status: 401 });
  });

  it.each([400, 404, 405, 413])('%i is rejected and keeps the status', async (status) => {
    const result = await clientWith(jest.fn().mockResolvedValue(textResponse('bad', status))).push(state);
    expect(result).toMatchObject({ ok: false, kind: 'rejected', status });
  });

  it.each([500, 502, 503])('%i is server', async (status) => {
    const result = await clientWith(jest.fn().mockResolvedValue(textResponse('down', status))).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'server', status });
  });

  it('a rejected fetch is offline', async () => {
    const fetchImpl = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    const result = await clientWith(fetchImpl).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'offline', status: null, detail: 'Network request failed' });
  });

  it('a 200 HTML body (captive portal) is offline with "unexpected response"', async () => {
    const result = await clientWith(jest.fn().mockResolvedValue(textResponse('<html>Login</html>', 200))).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'offline', detail: 'unexpected response' });
  });

  it('a 200 JSON body for another eventId is offline', async () => {
    const other = { ...state, eventId: 'someone-else' };
    const result = await clientWith(jest.fn().mockResolvedValue(jsonResponse(other))).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'offline', detail: 'unexpected response' });
  });

  it('a 200 JSON body with a register missing t is offline', async () => {
    const broken = { ...state, docs: { ...state.docs, event: { registers: { 'item/A1/done': { v: true } } } } };
    const result = await clientWith(jest.fn().mockResolvedValue(jsonResponse(broken))).pull(EVENT_ID);
    expect(result).toMatchObject({ ok: false, kind: 'offline', detail: 'unexpected response' });
  });
});

describe('timeout', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('a fetch that never resolves is offline after exactly 8000 ms', async () => {
    expect(RELAY_TIMEOUT_MS).toBe(8000);
    const fetchImpl = jest.fn(() => new Promise<Response>(() => {}));
    let settled: unknown = null;
    void clientWith(fetchImpl as unknown as jest.Mock)
      .pull(EVENT_ID)
      .then((r) => {
        settled = r;
      });
    await jest.advanceTimersByTimeAsync(7999);
    expect(settled).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    expect(settled).toMatchObject({ ok: false, kind: 'offline', status: null });
  });

  it('aborts the request signal on timeout and clears the timer after a normal response', async () => {
    let signal: AbortSignal | undefined;
    const hung = jest.fn((_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      return new Promise<Response>(() => {});
    });
    void clientWith(hung as unknown as jest.Mock).pull(EVENT_ID);
    await jest.advanceTimersByTimeAsync(8000);
    expect(signal?.aborted).toBe(true);

    await clientWith(jest.fn().mockResolvedValue(jsonResponse(state))).pull(EVENT_ID);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('key hygiene', () => {
  it('no failure detail ever contains the key', async () => {
    const responses: (() => Promise<Response>)[] = [
      () => Promise.reject(new TypeError('Network request failed')),
      () => Promise.resolve(textResponse(KEY, 401)),
      () => Promise.resolve(textResponse(KEY, 400)),
      () => Promise.resolve(textResponse(KEY, 502)),
      () => Promise.resolve(textResponse(`<html>${KEY}</html>`, 200)),
    ];
    for (const next of responses) {
      const result = await clientWith(jest.fn(next)).pull(EVENT_ID);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.detail).not.toContain(KEY);
    }
  });
});

describe('readRelayConfig', () => {
  it('returns null for a missing URL, a missing key and a non-http URL', () => {
    expect(readRelayConfig({ key: KEY })).toBeNull();
    expect(readRelayConfig({ url: URL })).toBeNull();
    expect(readRelayConfig({ url: URL, key: '' })).toBeNull();
    expect(readRelayConfig({ url: 'ftp://relay.test', key: KEY })).toBeNull();
  });

  it('returns null for a URL with no host, a query or a fragment (review G1)', () => {
    for (const url of ['https://?', 'https://#x', 'https://', 'https:///path', 'https://relay.test?x=1', 'https://relay.test#x', 'https://re lay.test']) {
      expect(readRelayConfig({ url, key: KEY })).toBeNull();
    }
  });

  it('accepts a host with a port and a path', () => {
    expect(readRelayConfig({ url: 'http://192.0.2.10:8787', key: KEY })).toEqual({ url: 'http://192.0.2.10:8787', key: KEY });
    expect(readRelayConfig({ url: 'https://relay.example.com/relay/', key: KEY })).toEqual({
      url: 'https://relay.example.com/relay',
      key: KEY,
    });
  });

  it('strips trailing slashes', () => {
    expect(readRelayConfig({ url: 'https://relay.test//', key: KEY })).toEqual({ url: URL, key: KEY });
  });

  it('with no argument reads the EXPO_PUBLIC_ env (unset in Jest) as null', () => {
    const saved = [process.env.EXPO_PUBLIC_SHOTPOCKET_RELAY_URL, process.env.EXPO_PUBLIC_SHOTPOCKET_API_KEY];
    delete process.env.EXPO_PUBLIC_SHOTPOCKET_RELAY_URL;
    delete process.env.EXPO_PUBLIC_SHOTPOCKET_API_KEY;
    try {
      expect(readRelayConfig()).toBeNull();
    } finally {
      if (saved[0] !== undefined) process.env.EXPO_PUBLIC_SHOTPOCKET_RELAY_URL = saved[0];
      if (saved[1] !== undefined) process.env.EXPO_PUBLIC_SHOTPOCKET_API_KEY = saved[1];
    }
  });
});

describe('parseSyncState', () => {
  it('rejects a wrong schemaVersion and non-objects', () => {
    expect(parseSyncState({ ...state, schemaVersion: 2 }, EVENT_ID)).toBeNull();
    expect(parseSyncState(null, EVENT_ID)).toBeNull();
    expect(parseSyncState('x', EVENT_ID)).toBeNull();
    expect(parseSyncState(state, EVENT_ID)).toEqual(state);
  });
});
