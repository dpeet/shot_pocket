import fs from 'node:fs';
import path from 'node:path';
import {
  applyUndo,
  canonicalJson,
  changedKeys,
  compareRegisters,
  emptyDoc,
  getValue,
  maxStamp,
  merge,
  mergeIntoDoc,
  setRegister,
  validateDoc,
  validateRegisterMap,
  writeRegisters,
  type WriteCtx,
} from '../crdt';
import { SEED_STAMP, STAMP_RE, createHlc } from '../hlc';
import type { RegisterMap } from '../types';

const T1 = '000000000000100:00000:d-aaaa';
const T2 = '000000000000200:00000:d-bbbb';
const T3 = '000000000000300:00000:d-aaaa';

function makeCtx(deviceId = 'd-aaaa', start = 1000): WriteCtx {
  let now = start;
  const hlc = createHlc(deviceId, () => now++);
  return { deviceId, stamp: hlc.now };
}

describe('merge', () => {
  it('keeps the register with the later t, in either argument order', () => {
    const a: RegisterMap = { k: { v: 'old', t: T1 } };
    const b: RegisterMap = { k: { v: 'new', t: T2 } };
    expect(merge(a, b).k).toEqual({ v: 'new', t: T2 });
    expect(merge(b, a).k).toEqual({ v: 'new', t: T2 });
  });

  it('breaks an equal-t tie deterministically by canonical JSON of v (S1)', () => {
    const a: RegisterMap = { k: { v: 0, t: SEED_STAMP } };
    const b: RegisterMap = { k: { v: 1, t: SEED_STAMP } };
    expect(merge(a, b)).toEqual(merge(b, a));
    expect(merge(a, b).k.v).toBe(1);
    expect(compareRegisters({ v: 'a', t: T1 }, { v: ['a'], t: T1 })).not.toBe(0);
    expect(compareRegisters({ v: 'a', t: T1 }, { v: 'a', t: T1 })).toBe(0);
  });

  it('returns a itself when b adds nothing, and unions disjoint keys', () => {
    const a: RegisterMap = { x: { v: 1, t: T2 } };
    expect(merge(a, { x: { v: 0, t: T1 } })).toBe(a);
    expect(merge(a, {})).toBe(a);
    expect(Object.keys(merge(a, { y: { v: 2, t: T1 } })).sort()).toEqual(['x', 'y']);
  });

  it('setRegister equals a singleton merge and does not mutate its input', () => {
    const a: RegisterMap = { x: { v: 1, t: T1 } };
    const frozen = JSON.stringify(a);
    expect(setRegister(a, 'x', 2, T2)).toEqual(merge(a, { x: { v: 2, t: T2 } }));
    expect(setRegister(a, 'x', 2, T2)).toEqual({ x: { v: 2, t: T2 } });
    expect(setRegister(a, 'x', 9, '000000000000050:00000:d-aaaa')).toBe(a);
    expect(JSON.stringify(a)).toBe(frozen);
  });

  it('mergeIntoDoc returns the same doc when nothing changes', () => {
    const doc = { ...emptyDoc('event:x'), registers: { k: { v: 1, t: T2 } } };
    expect(mergeIntoDoc(doc, { k: { v: 0, t: T1 } })).toBe(doc);
    const next = mergeIntoDoc(doc, { k: { v: 5, t: T3 } });
    expect(next).not.toBe(doc);
    expect(next.registers.k.v).toBe(5);
    expect(next.docId).toBe('event:x');
  });
});

describe('helpers', () => {
  it('changedKeys lists added, removed and changed keys, sorted', () => {
    const before: RegisterMap = { b: { v: 1, t: T1 }, a: { v: 1, t: T1 }, c: { v: 1, t: T1 } };
    const after: RegisterMap = { b: { v: 2, t: T2 }, a: { v: 1, t: T1 }, d: { v: 1, t: T1 } };
    expect(changedKeys(before, after)).toEqual(['b', 'c', 'd']);
    expect(changedKeys(before, before)).toEqual([]);
  });

  it('maxStamp returns the greatest t, or null for an empty map', () => {
    expect(maxStamp({})).toBeNull();
    expect(maxStamp({ a: { v: 1, t: T2 }, b: { v: 1, t: T1 }, c: { v: 1, t: T3 } })).toBe(T3);
  });

  it('getValue reads own keys only', () => {
    const map: RegisterMap = { a: { v: false, t: T1 } };
    expect(getValue(map, 'a')).toBe(false);
    expect(getValue(map, 'missing')).toBeUndefined();
    expect(getValue(map, 'constructor')).toBeUndefined();
  });

  it('canonicalJson distinguishes a string from a one-element array', () => {
    expect(canonicalJson('a')).not.toBe(canonicalJson(['a']));
    expect(canonicalJson(null)).toBe('null');
  });

  it('emptyDoc carries seedHash only when given', () => {
    expect(emptyDoc('poses')).toEqual({ schemaVersion: 2, docId: 'poses', registers: {} });
    expect(emptyDoc('event:x', 'abc').seedHash).toBe('abc');
  });

  it('keeps the inlined stamp pattern identical to hlc.ts STAMP_RE (crdt.ts cannot import it)', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'crdt.ts'), 'utf8');
    expect(source).toContain(STAMP_RE.toString());
    expect(source).not.toMatch(/^import (?!type)/m);
  });
});

describe('validation', () => {
  it('accepts a valid map including every RegisterValue shape', () => {
    const map = {
      'list/A/title': { v: 's', t: SEED_STAMP },
      'item/u-7k2q-lq3k9z/order': { v: 1.5, t: T1 },
      'pose/3f9c2a7b1e04/used': { v: true, t: T1 },
      'item/A0/people': { v: null, t: T1 },
      'item/A12/examplePoseIds': { v: ['x', 'y'], t: T1 },
      'device/d-7k2q/name': { v: 'D', t: T1 },
    };
    expect(validateRegisterMap(map)).toBeNull();
    expect(validateRegisterMap({})).toBeNull();
  });

  it.each([
    ['non-object', 'nope'],
    ['array', []],
    ['null', null],
    ['register not an object', { 'item/a/label': 5 }],
    ['missing t', { 'item/a/label': { v: 1 } }],
    ['numeric t', { 'item/a/label': { v: 1, t: 123 } }],
    ['malformed stamp', { 'item/a/label': { v: 1, t: '1:2:d-aaaa' } }],
    ['uppercase device in stamp', { 'item/a/label': { v: 1, t: '000000000000100:00000:D-AAAA' } }],
    ['object v', { 'item/a/label': { v: { x: 1 }, t: T1 } }],
    ['number[] v', { 'item/a/label': { v: [1], t: T1 } }],
    ['missing v', { 'item/a/label': { t: T1 } }],
    ['NaN v', { 'item/a/label': { v: NaN, t: T1 } }],
    ['key without slashes', { a: { v: 1, t: T1 } }],
    ['unknown key prefix', { 'foo/a/b': { v: 1, t: T1 } }],
    ['__proto__ key (review G1)', JSON.parse(`{"__proto__":{"v":1,"t":"${T1}"}}`)],
    ['constructor key', { constructor: { v: 1, t: T1 } }],
    ['toString key', { toString: { v: 1, t: T1 } }],
  ])('rejects %s', (_label, input) => {
    expect(typeof validateRegisterMap(input)).toBe('string');
  });

  it('validateDoc needs schemaVersion 2, a string docId and valid registers', () => {
    const good = emptyDoc('poses');
    expect(validateDoc(good)).toBe(true);
    expect(validateDoc({ ...good, schemaVersion: 1 })).toBe(false);
    expect(validateDoc({ ...good, docId: 7 })).toBe(false);
    expect(validateDoc({ ...good, registers: { 'item/a/label': { v: {}, t: T1 } } })).toBe(false);
    expect(validateDoc({ ...good, registers: JSON.parse(`{"__proto__":{"v":1,"t":"${T1}"}}`) })).toBe(false);
    expect(validateDoc(null)).toBe(false);
  });
});

describe('prototype-named keys and aliasing (review G1, G2, G4)', () => {
  it('merge keeps constructor and toString as own keys and stays commutative', () => {
    const a = { constructor: { v: 1, t: T1 }, toString: { v: 'x', t: T1 } } as RegisterMap;
    const out = merge({}, a);
    expect(Object.keys(out).sort()).toEqual(['constructor', 'toString']);
    expect(merge({}, a)).toEqual(merge(a, {}));
    expect(changedKeys({}, out)).toEqual(['constructor', 'toString']);
  });

  it('merge does not share string[] values with its input', () => {
    const input: RegisterMap = { 'item/A1/examplePoseIds': { v: ['p1'], t: T1 } };
    const out = merge({}, input);
    (out['item/A1/examplePoseIds'].v as string[]).push('p2');
    expect(input['item/A1/examplePoseIds'].v).toEqual(['p1']);
  });
});

describe('writeRegisters and applyUndo', () => {
  const base = {
    ...emptyDoc('event:x'),
    registers: { 'item/a/status': { v: 'open', t: SEED_STAMP }, 'item/a/deleted': { v: false, t: SEED_STAMP } },
  };

  it('skips unchanged values and returns the same doc with undo null when nothing changed', () => {
    const ctx = makeCtx();
    const stamp = jest.fn(ctx.stamp);
    const result = writeRegisters(base, { ...ctx, stamp }, 'event', [['item/a/status', 'open']]);
    expect(result.doc).toBe(base);
    expect(result.undo).toBeNull();
    expect(stamp).not.toHaveBeenCalled();
  });

  it('stamps once per written key with increasing stamps, and undo holds only keys that existed', () => {
    const ctx = makeCtx();
    const result = writeRegisters(base, ctx, 'event', [
      ['item/a/status', 'done'],
      ['item/new/label', 'Fresh'],
    ]);
    const { registers } = result.doc;
    expect(registers['item/a/status'].v).toBe('done');
    expect(registers['item/new/label'].v).toBe('Fresh');
    expect(registers['item/new/label'].t > registers['item/a/status'].t).toBe(true);
    expect(result.undo).toEqual({ doc: 'event', restore: [['item/a/status', 'open']] });
    expect(base.registers['item/a/status'].v).toBe('open');
  });

  it('writes forced keys alongside a real change (D21) but never on their own', () => {
    const ctx = makeCtx();
    const withForce = writeRegisters(base, ctx, 'event', [['item/a/status', 'done'], ['item/a/deleted', false]], ['item/a/deleted']);
    expect(withForce.doc.registers['item/a/deleted'].t).not.toBe(SEED_STAMP);
    expect(withForce.undo?.restore).toEqual([
      ['item/a/status', 'open'],
      ['item/a/deleted', false],
    ]);
    const alone = writeRegisters(base, ctx, 'event', [['item/a/status', 'open'], ['item/a/deleted', false]], ['item/a/deleted']);
    expect(alone.doc).toBe(base);
    expect(alone.undo).toBeNull();
  });

  it('a batch of only forced keys always writes, with an undo (reset, D8)', () => {
    const ctx = makeCtx();
    const result = writeRegisters(base, ctx, 'event', [['item/a/status', 'open']], ['item/a/status']);
    expect(result.doc).not.toBe(base);
    expect(result.doc.registers['item/a/status'].t).not.toBe(SEED_STAMP);
    expect(result.undo?.restore).toEqual([['item/a/status', 'open']]);
  });

  it('an empty write list is a no-op', () => {
    expect(writeRegisters(base, makeCtx(), 'event', [])).toEqual({ doc: base, undo: null });
  });

  it('applyUndo restores prior values with stamps newer than the undone write', () => {
    const ctx = makeCtx();
    const written = writeRegisters(base, ctx, 'event', [['item/a/status', 'done']]);
    const undone = applyUndo(written.doc, ctx, written.undo!);
    expect(undone.doc.registers['item/a/status'].v).toBe('open');
    expect(undone.doc.registers['item/a/status'].t > written.doc.registers['item/a/status'].t).toBe(true);
    // The redo restores the done value, so undo is itself undoable.
    expect(undone.undo?.restore).toEqual([['item/a/status', 'done']]);
  });

  it('an undone write beats the written value when merged with a stale replica', () => {
    const ctx = makeCtx();
    const written = writeRegisters(base, ctx, 'event', [['item/a/status', 'done']]);
    const undone = applyUndo(written.doc, ctx, written.undo!);
    expect(merge(written.doc.registers, undone.doc.registers)['item/a/status'].v).toBe('open');
    expect(merge(undone.doc.registers, written.doc.registers)['item/a/status'].v).toBe('open');
  });
});
