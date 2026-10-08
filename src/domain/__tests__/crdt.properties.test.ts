import * as fc from 'fast-check';
import { changedKeys, compareRegisters, merge } from '../crdt';
import { SEED_STAMP, STAMP_RE, createHlc, formatStamp, parseStamp } from '../hlc';
import type { Register, RegisterMap, RegisterValue } from '../types';

// A small pool of stamps (seed plus a few real ones) so equal-t / different-v collisions actually occur.
const STAMP_POOL = [
  SEED_STAMP,
  '001791652323000:00000:d-aaaa',
  '001791652323000:00001:d-aaaa',
  '001791652323000:00000:d-bbbb',
  '001791652400000:00002:d-bbbb',
];
const KEY_POOL = ['item/a/status', 'item/a/label', 'item/b/status', 'pose/p1/used', 'list/A/title'];

const registerValueArb: fc.Arbitrary<RegisterValue> = fc.oneof(
  fc.constantFrom('open', 'done', 'later', ''),
  fc.integer({ min: 0, max: 3 }),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.constantFrom('x', 'y'), { maxLength: 2 }),
);
const registerArb: fc.Arbitrary<Register> = fc.record({
  v: registerValueArb,
  t: fc.constantFrom(...STAMP_POOL),
});
const mapArb: fc.Arbitrary<RegisterMap> = fc
  .uniqueArray(fc.constantFrom(...KEY_POOL), { maxLength: KEY_POOL.length })
  .chain((keys) =>
    fc.tuple(...keys.map(() => registerArb)).map((regs) => Object.fromEntries(keys.map((k, i) => [k, regs[i]]))),
  );

describe('merge properties', () => {
  it('is commutative', () => {
    fc.assert(fc.property(mapArb, mapArb, (a, b) => expect(merge(a, b)).toEqual(merge(b, a))));
  });

  it('is associative', () => {
    fc.assert(
      fc.property(mapArb, mapArb, mapArb, (a, b, c) =>
        expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c))),
      ),
    );
  });

  it('is idempotent', () => {
    fc.assert(
      fc.property(mapArb, mapArb, (a, b) => {
        expect(merge(a, a)).toEqual(a);
        expect(merge(merge(a, b), b)).toEqual(merge(a, b));
      }),
    );
  });

  it('has exactly the union of the keys', () => {
    fc.assert(
      fc.property(mapArb, mapArb, (a, b) => {
        const union = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
        expect(Object.keys(merge(a, b)).sort()).toEqual(union);
      }),
    );
  });

  it('changedKeys(a, merge(a, b)) is exactly the keys where b won', () => {
    fc.assert(
      fc.property(mapArb, mapArb, (a, b) => {
        const bWon = Object.keys(b)
          .filter((k) => !Object.prototype.hasOwnProperty.call(a, k) || compareRegisters(b[k], a[k]) > 0)
          .sort();
        expect(changedKeys(a, merge(a, b))).toEqual(bWon);
      }),
    );
  });
});

describe('hlc properties', () => {
  type Step = { kind: 'now'; ms: number } | { kind: 'receive'; wall: number; counter: number; ms: number };
  const stepArb: fc.Arbitrary<Step> = fc.oneof(
    fc.record({ kind: fc.constant('now' as const), ms: fc.integer({ min: 0, max: 5000 }) }),
    fc.record({
      kind: fc.constant('receive' as const),
      wall: fc.integer({ min: 0, max: 8000 }),
      counter: fc.oneof(fc.integer({ min: 0, max: 5 }), fc.constant(99999)),
      ms: fc.integer({ min: 0, max: 5000 }),
    }),
  );

  it('issues strictly increasing stamps that exceed every stamp received before them', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 60 }), (steps) => {
        let ms = 0;
        const hlc = createHlc('d-aaaa', () => ms);
        let previous: string | null = null;
        let maxReceived: string | null = null;
        for (const step of steps) {
          ms = step.ms; // random, so the clock regularly jumps backwards
          if (step.kind === 'receive') {
            const t = formatStamp({ wall: step.wall, counter: step.counter }, 'd-bbbb');
            hlc.receive(t);
            if (maxReceived === null || t > maxReceived) maxReceived = t;
          } else {
            const stamp = hlc.now();
            expect(STAMP_RE.test(stamp)).toBe(true);
            expect(parseStamp(stamp)).not.toBeNull();
            if (previous !== null) expect(stamp > previous).toBe(true);
            if (maxReceived !== null) expect(stamp > maxReceived).toBe(true);
            previous = stamp;
          }
        }
      }),
    );
  });
});
