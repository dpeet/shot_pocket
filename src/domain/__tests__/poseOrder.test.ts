import * as fc from 'fast-check';
import { orderedIds, slotFill, stepVisible } from '../poseOrder';

describe('orderedIds', () => {
  it('returns manifest order when nothing is stored', () => {
    expect(orderedIds(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
  });

  it('puts stored ids first, in stored order, then the rest in manifest order', () => {
    expect(orderedIds(['a', 'b', 'c', 'd'], ['c', 'a'])).toEqual(['c', 'a', 'b', 'd']);
  });

  it('drops stored ids that are no longer in the pack', () => {
    expect(orderedIds(['a', 'b'], ['x', 'b', 'y'])).toEqual(['b', 'a']);
  });

  it('counts a duplicate stored id once', () => {
    expect(orderedIds(['a', 'b', 'c'], ['b', 'c', 'b'])).toEqual(['b', 'c', 'a']);
  });

  it('appends new pack ids at the end in manifest order', () => {
    expect(orderedIds(['a', 'b', 'c', 'd'], ['b', 'a'])).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('slotFill', () => {
  it('is a plain move when everything is visible', () => {
    expect(slotFill(['a', 'b', 'c'], ['a', 'b', 'c'], ['b', 'c', 'a'])).toEqual(['b', 'c', 'a']);
  });

  it('keeps hidden poses in their slots', () => {
    // b and d are hidden at indexes 1 and 3.
    expect(slotFill(['a', 'b', 'c', 'd', 'e'], ['a', 'c', 'e'], ['e', 'a', 'c'])).toEqual(['e', 'b', 'a', 'd', 'c']);
  });

  it('fills over a shuffled view (visible order differs from full order)', () => {
    expect(slotFill(['a', 'b', 'c', 'd'], ['c', 'a', 'd', 'b'], ['a', 'c', 'd', 'b'])).toEqual(['a', 'c', 'd', 'b']);
  });

  it('returns a new array and leaves the inputs alone', () => {
    const full = ['a', 'b'];
    const result = slotFill(full, ['a', 'b'], ['b', 'a']);
    expect(full).toEqual(['a', 'b']);
    expect(result).not.toBe(full);
  });

  it('returns null when the sets differ', () => {
    expect(slotFill(['a', 'b', 'c'], ['a', 'b'], ['a'])).toBeNull();
    expect(slotFill(['a', 'b', 'c'], ['a', 'b'], ['a', 'c'])).toBeNull();
    expect(slotFill(['a', 'b', 'c'], ['a', 'b'], ['a', 'b', 'c'])).toBeNull();
  });

  it('returns null on duplicates', () => {
    expect(slotFill(['a', 'b', 'c'], ['a', 'b'], ['a', 'a'])).toBeNull();
    expect(slotFill(['a', 'b', 'c'], ['a', 'a'], ['a', 'a'])).toBeNull();
  });

  it('returns null when a visible id is not in the full order', () => {
    expect(slotFill(['a', 'b'], ['a', 'z'], ['z', 'a'])).toBeNull();
  });

  it('handles an empty visible list', () => {
    expect(slotFill(['a', 'b'], [], [])).toEqual(['a', 'b']);
  });

  it('property: permutation of full, visible subsequence equals the new order, hidden keep their indexes', () => {
    const cases = fc
      .uniqueArray(fc.integer({ min: 0, max: 40 }), { maxLength: 30 })
      .map((numbers) => numbers.map(String))
      .chain((full) => fc.subarray(full).map((visible) => ({ full, visible })))
      .chain(({ full, visible }) =>
        fc.shuffledSubarray(visible, { minLength: visible.length }).map((newVisible) => ({ full, visible, newVisible })),
      );
    fc.assert(
      fc.property(cases, ({ full, visible, newVisible }) => {
        const result = slotFill(full, visible, newVisible);
        expect(result).not.toBeNull();
        const out = result as string[];
        expect([...out].sort()).toEqual([...full].sort());
        const visibleSet = new Set(visible);
        expect(out.filter((id) => visibleSet.has(id))).toEqual(newVisible);
        full.forEach((id, index) => {
          if (!visibleSet.has(id)) expect(out[index]).toBe(id);
        });
      }),
    );
  });
});

describe('stepVisible', () => {
  const full = ['a', 'b', 'c', 'd', 'e'];

  it('swaps with the earlier or later visible neighbour', () => {
    expect(stepVisible(full, full, 'c', 'earlier')).toEqual(['a', 'c', 'b', 'd', 'e']);
    expect(stepVisible(full, full, 'c', 'later')).toEqual(['a', 'b', 'd', 'c', 'e']);
  });

  it('returns null at either end', () => {
    expect(stepVisible(full, full, 'a', 'earlier')).toBeNull();
    expect(stepVisible(full, full, 'e', 'later')).toBeNull();
  });

  it('steps over hidden poses, which keep their slots', () => {
    // visible a, c, e; hidden b, d
    expect(stepVisible(full, ['a', 'c', 'e'], 'c', 'later')).toEqual(['a', 'b', 'e', 'd', 'c']);
    expect(stepVisible(full, ['a', 'c', 'e'], 'c', 'earlier')).toEqual(['c', 'b', 'a', 'd', 'e']);
  });

  it('returns null when the id is not visible', () => {
    expect(stepVisible(full, ['a', 'c'], 'b', 'later')).toBeNull();
    expect(stepVisible(full, ['a', 'c'], 'zzz', 'earlier')).toBeNull();
  });
});
