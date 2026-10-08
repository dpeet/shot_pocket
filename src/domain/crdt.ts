// LWW-register map CRDT. Zero runtime imports (type-only from ./types), because the Bun relay server imports this
// file unchanged and must run the exact merge the phones run.
import type { CrdtDoc, Register, RegisterMap, RegisterValue } from './types';

export type Undo = { doc: 'event' | 'poses'; restore: readonly (readonly [key: string, v: RegisterValue])[] };
export type WriteCtx = { deviceId: string; stamp: () => string };
export type CommandResult = { doc: CrdtDoc; undo: Undo | null };

// Inlined from hlc.ts's STAMP_RE on purpose: crdt.ts must stay import-free at runtime, and a drift test pins the copies together.
const STAMP_PATTERN = /^\d{15}:\d{5}:[a-z0-9-]{1,32}$/;

// Register keys follow the plan's key grammar (`list|item|pose|device/<id>/<field>`). Validating it rejects `__proto__`
// and other prototype names, which a plain-object map would otherwise re-prototype instead of storing (review G1).
const KEY_PATTERN = /^(list|item|pose|device)\/[A-Za-z0-9_-]{1,64}\/[A-Za-z]{1,32}$/;

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

/** Plain JSON is stable for RegisterValue (string, number, boolean, null, string[]): no object keys to reorder. */
export function canonicalJson(v: RegisterValue): string {
  return JSON.stringify(v);
}

/** Total order: `t` first, then the canonical JSON of `v`, so equal-`t` collisions still pick one winner on every replica (S1/D4). */
export function compareRegisters(a: Register, b: Register): number {
  if (a.t !== b.t) return a.t < b.t ? -1 : 1;
  const av = canonicalJson(a.v);
  const bv = canonicalJson(b.v);
  if (av === bv) return 0;
  return av < bv ? -1 : 1;
}

export function getValue(map: RegisterMap, key: string): RegisterValue | undefined {
  return hasOwn(map, key) ? map[key].v : undefined;
}

// Arrays are copied on the way in, so a merged or written map never shares a mutable string[] with its input (review G4).
const own = (v: RegisterValue): RegisterValue => (Array.isArray(v) ? [...v] : v);

/** Per key keep the greater register. Returns `a` itself when `b` adds nothing. */
export function merge(a: RegisterMap, b: RegisterMap): RegisterMap {
  let result: RegisterMap | null = null;
  for (const key of Object.keys(b)) {
    const incoming = b[key];
    const current = hasOwn(a, key) ? a[key] : undefined;
    if (current === undefined || compareRegisters(incoming, current) > 0) {
      result ??= { ...a };
      result[key] = { v: own(incoming.v), t: incoming.t };
    }
  }
  return result ?? a;
}

export function setRegister(map: RegisterMap, key: string, v: RegisterValue, t: string): RegisterMap {
  return merge(map, { [key]: { v, t } });
}

export function mergeIntoDoc(doc: CrdtDoc, remote: RegisterMap): CrdtDoc {
  const registers = merge(doc.registers, remote);
  return registers === doc.registers ? doc : { ...doc, registers };
}

/** Keys whose register differs between the two maps (added, removed or changed), sorted. */
export function changedKeys(before: RegisterMap, after: RegisterMap): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    const x = hasOwn(before, key) ? before[key] : undefined;
    const y = hasOwn(after, key) ? after[key] : undefined;
    if (x === y) continue;
    if (x === undefined || y === undefined || compareRegisters(x, y) !== 0) changed.push(key);
  }
  return changed.sort();
}

export function maxStamp(map: RegisterMap): string | null {
  let max: string | null = null;
  for (const key of Object.keys(map)) {
    const t = map[key].t;
    if (max === null || t > max) max = t;
  }
  return max;
}

export function emptyDoc(docId: string, seedHash?: string): CrdtDoc {
  return seedHash === undefined
    ? { schemaVersion: 2, docId, registers: {} }
    : { schemaVersion: 2, docId, seedHash, registers: {} };
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isRegisterValue(v: unknown): v is RegisterValue {
  if (v === null) return true;
  switch (typeof v) {
    case 'string':
    case 'boolean':
      return true;
    case 'number':
      return Number.isFinite(v);
    case 'object':
      return Array.isArray(v) && v.every((item) => typeof item === 'string');
    default:
      return false;
  }
}

/** Error message, or null when `x` is a valid register map. P11 returns the message in its 400 body. */
export function validateRegisterMap(x: unknown): string | null {
  if (!isPlainObject(x)) return 'registers must be an object';
  for (const key of Object.keys(x)) {
    const reg = x[key];
    if (!KEY_PATTERN.test(key)) return `register key "${key}" is outside the key grammar`;
    if (!isPlainObject(reg)) return `register "${key}" must be an object`;
    if (typeof reg.t !== 'string' || !STAMP_PATTERN.test(reg.t)) return `register "${key}" has a malformed t`;
    if (!isRegisterValue(reg.v)) return `register "${key}" has an invalid v`;
  }
  return null;
}

export function validateDoc(x: unknown): x is CrdtDoc {
  return (
    isPlainObject(x) &&
    x.schemaVersion === 2 &&
    typeof x.docId === 'string' &&
    validateRegisterMap(x.registers) === null
  );
}

/**
 * Write several registers, one fresh stamp per written key (in `writes` order).
 * - A write whose value equals the current value is skipped unless its key is in `force` (D21).
 * - Undo restores the prior value of every written key that already existed (D9); new keys are omitted.
 * - If the batch has non-forced keys and none of them changed, the command is a no-op: same doc, `undo: null`,
 *   so forced companion keys (e.g. `deleted=false`) never write on their own. A batch of only forced keys
 *   (reset-to-original, D8) always writes.
 */
export function writeRegisters(
  doc: CrdtDoc,
  ctx: WriteCtx,
  docKind: Undo['doc'],
  writes: readonly (readonly [string, RegisterValue])[],
  force: readonly string[] = [],
): CommandResult {
  const forced = new Set(force);
  const hasNonForced = writes.some(([key]) => !forced.has(key));
  const anyNonForcedChanged = writes.some(([key, v]) => {
    if (forced.has(key)) return false;
    const current = getValue(doc.registers, key);
    return current === undefined || canonicalJson(current) !== canonicalJson(v);
  });
  if (writes.length === 0 || (hasNonForced && !anyNonForcedChanged)) return { doc, undo: null };

  const registers: RegisterMap = { ...doc.registers };
  const restore = new Map<string, RegisterValue>();
  for (const [key, v] of writes) {
    const prior = getValue(doc.registers, key);
    const current = getValue(registers, key);
    const unchanged = current !== undefined && canonicalJson(current) === canonicalJson(v);
    if (unchanged && !forced.has(key)) continue;
    // First write to a key wins the restore slot, so a duplicated key still undoes to the pre-command value.
    if (prior !== undefined && !restore.has(key)) restore.set(key, prior);
    registers[key] = { v: own(v), t: ctx.stamp() };
  }
  return { doc: { ...doc, registers }, undo: { doc: docKind, restore: [...restore] } };
}

/** Undo is a fresh write of the prior values, never a rewind, so it merges like any other edit. */
export function applyUndo(doc: CrdtDoc, ctx: WriteCtx, undo: Undo): CommandResult {
  return writeRegisters(doc, ctx, undo.doc, undo.restore);
}
