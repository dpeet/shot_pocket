import { createMemoryKvStore, createSqliteKvStore, readJson, writeJson } from '../kv';

const isNumberArray = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number');

describe('memory kv store', () => {
  it('implements the KvStore interface', () => {
    const kv = createMemoryKvStore({ a: '1' });
    expect(kv.getItem('a')).toBe('1');
    expect(kv.getItem('nope')).toBeNull();
    kv.setItem('b', '2');
    expect(kv.getAllKeys().sort()).toEqual(['a', 'b']);
    kv.removeItem('a');
    expect(kv.dump()).toEqual({ b: '2' });
  });

  it('failNext throws once for the named operation only', () => {
    const kv = createMemoryKvStore();
    kv.failNext('set', new Error('disk full'));
    kv.getItem('x');
    expect(() => kv.setItem('x', '1')).toThrow('disk full');
    kv.setItem('x', '1');
    expect(kv.getItem('x')).toBe('1');
    kv.failNext('get');
    expect(() => kv.getItem('x')).toThrow();
    expect(kv.getItem('x')).toBe('1');
  });
});

describe('readJson', () => {
  it('returns missing, ok, corrupt and error', () => {
    const kv = createMemoryKvStore({ good: '[1,2]', junk: '{not json', wrongShape: '["a"]' });
    expect(readJson(kv, 'absent', isNumberArray)).toEqual({ kind: 'missing' });
    expect(readJson(kv, 'good', isNumberArray)).toEqual({ kind: 'ok', value: [1, 2] });

    expect(readJson(kv, 'junk', isNumberArray, 42)).toEqual({ kind: 'corrupt', quarantineKey: 'junk:corrupt:42' });
    expect(kv.getItem('junk:corrupt:42')).toBe('{not json');
    expect(kv.getItem('junk')).toBe('{not json');

    expect(readJson(kv, 'wrongShape', isNumberArray, 7)).toEqual({ kind: 'corrupt', quarantineKey: 'wrongShape:corrupt:7' });
    expect(kv.getItem('wrongShape:corrupt:7')).toBe('["a"]');

    kv.failNext('get', new Error('locked'));
    const failed = readJson(kv, 'good', isNumberArray);
    expect(failed.kind).toBe('error');
    if (failed.kind === 'error') expect(failed.error.message).toBe('locked');
  });
});

describe('readJson quarantine failure (review G1)', () => {
  it('reports quarantineKey null and leaves the original untouched when the copy cannot be written', () => {
    const kv = createMemoryKvStore({ junk: '{not json' });
    kv.failNext('set', new Error('disk full'));
    expect(readJson(kv, 'junk', isNumberArray, 5)).toEqual({ kind: 'corrupt', quarantineKey: null });
    expect(kv.getItem('junk:corrupt:5')).toBeNull();
    expect(kv.getItem('junk')).toBe('{not json');
  });
});

describe('writeJson', () => {
  it('writes and reports ms, or reports the thrown error', () => {
    const kv = createMemoryKvStore();
    const ok = writeJson(kv, 'k', { a: 1 });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.ms).toBeGreaterThanOrEqual(0);
    expect(kv.getItem('k')).toBe('{"a":1}');

    kv.failNext('set', new Error('full'));
    const bad = writeJson(kv, 'k', { a: 2 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.message).toBe('full');
    expect(kv.getItem('k')).toBe('{"a":1}');
  });
});

describe('sqlite kv store', () => {
  it('constructs without touching the native module (S4)', () => {
    expect(() => createSqliteKvStore()).not.toThrow();
  });
});
