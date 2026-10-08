/** @jest-environment node */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyDoc } from '../../src/domain/crdt';
import type { SyncState } from '../../src/domain/types';
import { handle } from '../handler';
import { createFileStore } from '../store';

const KEY = 'k'.repeat(40);
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relay-store-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  jest.restoreAllMocks();
});

const doc = () => ({ ...emptyDoc('event:e1'), registers: { 'item/A1/status': { v: 'done', t: '000000000001000:00000:d-a' } } });

describe('file store', () => {
  it('round-trips a doc', () => {
    const store = createFileStore(dir);
    store.write('events/e1', doc());
    expect(store.read('events/e1')).toEqual(doc());
  });

  it('returns null for a missing doc', () => {
    expect(createFileStore(dir).read('events/none')).toBeNull();
  });

  it('creates events/ on demand', () => {
    expect(existsSync(join(dir, 'events'))).toBe(false);
    createFileStore(dir).write('events/e1', doc());
    expect(existsSync(join(dir, 'events', 'e1.json'))).toBe(true);
  });

  it('leaves no .tmp-* file after a write', () => {
    const store = createFileStore(dir);
    store.write('events/e1', doc());
    store.write('poses', emptyDoc('poses'));
    expect([...readdirSync(dir), ...readdirSync(join(dir, 'events'))].filter((f) => f.includes('.tmp-'))).toEqual([]);
  });

  it.each([['unparseable JSON', '{not json'], ['a doc that fails validation', JSON.stringify({ schemaVersion: 2, docId: 'x', registers: { bad: {} } })]])(
    'quarantines %s as .corrupt-<ms> and reads null',
    (_label, content) => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      mkdirSync(join(dir, 'events'));
      writeFileSync(join(dir, 'events', 'e1.json'), content);
      expect(createFileStore(dir).read('events/e1')).toBeNull();
      const files = readdirSync(join(dir, 'events'));
      expect(files.filter((f) => /^e1\.json\.corrupt-\d+$/.test(f))).toHaveLength(1);
      expect(files).not.toContain('e1.json');
      expect(console.error).toHaveBeenCalledTimes(1);
    },
  );

  it('self-heals: a PUT after quarantine restores full state', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mkdirSync(join(dir, 'events'));
    writeFileSync(join(dir, 'events', 'jn.json'), '{not json');
    const store = createFileStore(dir);
    const body: SyncState = {
      schemaVersion: 1,
      eventId: 'jn',
      fromDevice: 'd-a',
      docs: { event: { registers: doc().registers }, poses: { registers: {} } },
    };
    const response = await handle(
      new Request('http://relay.test/v1/events/jn/state', { method: 'PUT', headers: { authorization: `Bearer ${KEY}` }, body: JSON.stringify(body) }),
      store,
      KEY,
    );
    expect(response.status).toBe(200);
    expect(JSON.parse(readFileSync(join(dir, 'events', 'jn.json'), 'utf8')).registers).toEqual(doc().registers);
  });
});
