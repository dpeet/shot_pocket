// HTTP client for the Bun relay (GET/PUT {url}/v1/events/{eventId}/state). No React, no React Native imports.
// Never throws: every failure becomes a classified RelayResult so the engine only branches on `kind`.
import { validateRegisterMap } from '../domain/crdt';
import type { SyncState } from '../domain/types';

export type RelayConfig = { url: string; key: string }; // url has no trailing slash
export type RelayFailureKind = 'offline' | 'server' | 'unauthorized' | 'rejected';
export type RelayResult =
  | { ok: true; state: SyncState }
  | { ok: false; kind: RelayFailureKind; status: number | null; detail: string };

// Long enough for a weak venue signal, short enough that one hung request does not block the 12 s pull loop for long.
export const RELAY_TIMEOUT_MS = 8000;
// scheme://host[:port][/path], no query or fragment. A regex rather than `new URL()`, because RN 0.86's URL does not
// throw on inputs like `https://?` or `https://#x`, and a malformed URL must read as misconfigured (red), not offline.
const RELAY_URL_RE = /^https?:\/\/[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?(?::\d{1,5})?(?:\/[^\s?#]*)?$/i;

/**
 * Default reads the two EXPO_PUBLIC_ variables as literal member expressions, because babel-preset-expo inlines
 * them at bundle time and cannot see a destructured or indexed access (K1). Unset inlines to `undefined`.
 */
export function readRelayConfig(
  env: { url?: string; key?: string } = {
    url: process.env.EXPO_PUBLIC_SHOTPOCKET_RELAY_URL,
    key: process.env.EXPO_PUBLIC_SHOTPOCKET_API_KEY,
  },
): RelayConfig | null {
  const url = (env.url ?? '').trim().replace(/\/+$/, '');
  const key = (env.key ?? '').trim();
  if (url === '' || key === '') return null;
  if (!RELAY_URL_RE.test(url)) return null;
  return { url, key };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function parseSyncState(x: unknown, eventId: string): SyncState | null {
  if (!isRecord(x) || x.schemaVersion !== 1 || x.eventId !== eventId || typeof x.fromDevice !== 'string') return null;
  const docs = x.docs;
  if (!isRecord(docs) || !isRecord(docs.event) || !isRecord(docs.poses)) return null;
  if (validateRegisterMap(docs.event.registers) !== null) return null;
  if (validateRegisterMap(docs.poses.registers) !== null) return null;
  return x as SyncState;
}

export type RelayClient = { pull(eventId: string): Promise<RelayResult>; push(state: SyncState): Promise<RelayResult> };

const failure = (kind: RelayFailureKind, status: number | null, detail: string): RelayResult => ({
  ok: false,
  kind,
  status,
  detail,
});

function classifyStatus(status: number): RelayResult {
  if (status === 401) return failure('unauthorized', 401, 'HTTP 401');
  if (status >= 400 && status < 500) return failure('rejected', status, `HTTP ${status}`);
  return failure('server', status, `HTTP ${status}`);
}

export function createRelayClient(
  config: RelayConfig,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): RelayClient {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? RELAY_TIMEOUT_MS;

  async function request(eventId: string, method: 'GET' | 'PUT', body?: SyncState): Promise<RelayResult> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced against the fetch because an injected or React Native fetch may ignore the abort signal and never settle.
    const timedOut = new Promise<RelayResult>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(failure('offline', null, `timeout after ${timeoutMs} ms`));
      }, timeoutMs);
    });
    const exchange = (async (): Promise<RelayResult> => {
      let response: Response;
      try {
        response = await fetchImpl(`${config.url}/v1/events/${encodeURIComponent(eventId)}/state`, {
          method,
          headers: {
            Authorization: `Bearer ${config.key}`,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (e) {
        return failure('offline', null, e instanceof Error ? e.message : 'network error');
      }
      if (response.status !== 200) return classifyStatus(response.status);
      let json: unknown;
      try {
        json = await response.json();
      } catch {
        return failure('offline', 200, 'unexpected response');
      }
      const state = parseSyncState(json, eventId);
      return state ? { ok: true, state } : failure('offline', 200, 'unexpected response');
    })();
    try {
      return await Promise.race([exchange, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    pull: (eventId) => request(eventId, 'GET'),
    push: (state) => request(state.eventId, 'PUT', state),
  };
}
