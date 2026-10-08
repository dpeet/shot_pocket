// Relay request handler: a pure (Request, Store, key) -> Response function, so Jest tests it without a server.
// Contract: docs/todo/wedding-shot-companion-plan.md "Relay endpoint contract (v1)". The merge is the phones' own
// `src/domain/crdt.ts`, imported unchanged. No env, clock or console here; main.ts owns those.
import { createHash, timingSafeEqual } from 'node:crypto';
import { emptyDoc, mergeIntoDoc, validateRegisterMap } from '../src/domain/crdt.ts';
import type { CrdtDoc, SyncState } from '../src/domain/types.ts';

export type Store = { read(name: string): CrdtDoc | null; write(name: string, doc: CrdtDoc): void };

export const MAX_BODY_BYTES = 512 * 1024;
const EVENT_ID_PATTERN = /^[a-z0-9-]{1,64}$/;
const STATE_PATH = /^\/v1\/events\/([^/]+)\/state$/;
const POSES_NAME = 'poses';

const json = (body: unknown, status = 200): Response => Response.json(body, { status });
const text = (body: string, status: number): Response =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

// Hashing both sides first gives timingSafeEqual equal-length inputs, so key length never leaks.
const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();
function authorized(request: Request, key: string): boolean {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer (.+)$/.exec(header);
  return match !== null && timingSafeEqual(sha256(match[1]), sha256(key));
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export async function handle(request: Request, store: Store, key: string): Promise<Response> {
  try {
    return await route(request, store, key);
  } catch (error) {
    // G10: a storage failure must reach the caller as 500 (main.ts logs it), never crash the server loop.
    return text(`storage failure: ${(error as Error).message}`, 500);
  }
}

async function route(request: Request, store: Store, key: string): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (pathname === '/healthz') {
    return request.method === 'GET' ? text('ok', 200) : text('method not allowed', 405);
  }

  const match = STATE_PATH.exec(pathname);
  if (match === null) return text('not found', 404);

  if (!authorized(request, key)) return text('unauthorized', 401);
  if (request.method !== 'GET' && request.method !== 'PUT') return text('method not allowed', 405);

  const eventId = match[1];
  if (!EVENT_ID_PATTERN.test(eventId)) return text('eventId must match ^[a-z0-9-]{1,64}$', 400);

  const eventName = `events/${eventId}`;
  const eventDocId = `event:${eventId}`; // same docId the phones use (eventDoc.ts eventDocId)

  // G1 (C3 review): read the stored docs only after the body is in hand, with no await between read, merge and write,
  // because Bun interleaves handlers at every await and a read taken before `await readIncoming` can be stale.
  let incoming: Incoming | null = null;
  if (request.method === 'PUT') {
    const parsed = await readIncoming(request, eventId);
    if (parsed instanceof Response) return parsed;
    incoming = parsed;
  }

  let eventDoc = store.read(eventName) ?? emptyDoc(eventDocId);
  let posesDoc = store.read(POSES_NAME) ?? emptyDoc(POSES_NAME);
  if (incoming !== null) {
    const mergedEvent = mergeIntoDoc(eventDoc, incoming.event);
    const mergedPoses = mergeIntoDoc(posesDoc, incoming.poses);
    if (mergedEvent !== eventDoc) store.write(eventName, mergedEvent);
    if (mergedPoses !== posesDoc) store.write(POSES_NAME, mergedPoses);
    eventDoc = mergedEvent;
    posesDoc = mergedPoses;
  }

  const state: SyncState = {
    schemaVersion: 1,
    eventId,
    fromDevice: 'relay',
    docs: { event: { registers: eventDoc.registers }, poses: { registers: posesDoc.registers } },
  };
  return json(state);
}

type Incoming = { event: SyncState['docs']['event']['registers']; poses: SyncState['docs']['poses']['registers'] };

async function readIncoming(request: Request, pathEventId: string): Promise<Response | Incoming> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return text('body too large', 413);

  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) return text('body too large', 413);

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return text('body is not valid JSON', 400);
  }
  if (!isObject(parsed) || parsed.schemaVersion !== 1) return text('schemaVersion must be 1', 400);
  // G3 (C3 review): a body for another event must not merge into this event's document.
  if (parsed.eventId !== pathEventId) return text('body eventId must match the path', 400);
  const docs = parsed.docs;
  if (!isObject(docs) || !isObject(docs.event) || !isObject(docs.poses)) return text('docs.event and docs.poses are required', 400);

  const eventError = validateRegisterMap(docs.event.registers);
  if (eventError !== null) return text(`docs.event: ${eventError}`, 400);
  const posesError = validateRegisterMap(docs.poses.registers);
  if (posesError !== null) return text(`docs.poses: ${posesError}`, 400);

  return {
    event: docs.event.registers as SyncState['docs']['event']['registers'],
    poses: docs.poses.registers as SyncState['docs']['poses']['registers'],
  };
}
