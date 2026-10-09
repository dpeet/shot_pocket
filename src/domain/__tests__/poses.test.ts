import { applyUndo, mergeIntoDoc } from '../crdt';
import type { WriteCtx } from '../crdt';
import { DEVICE_A, DEVICE_B, makeCtx, tinyManifest, tinyTags } from '../__fixtures__/domainFixtures';
import {
  POSES_DOC_ID,
  POSES_DOC_KEY,
  UNTAGGED,
  effectiveTag,
  projectPoses,
  seededShuffle,
  setTagOverride,
} from '../poses';
import type { PoseFilter } from '../poses';
import type { CrdtDoc, Tags } from '../types';

const [P1, P2, P3, P4] = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc', 'dddddddddddd'];
// P1 couple portraits [romantic, classic] · P2 details [editorial] (manual) · P3 ceremony [] · P4 untagged

let now = 1_791_000_000_000;
let ctx: WriteCtx;
const emptyPoses = (): CrdtDoc => ({ schemaVersion: 2, docId: POSES_DOC_ID, registers: {} });
const noUsed: ReadonlySet<string> = new Set();
const open: PoseFilter = { moment: null, look: null, hideUsed: false };
const ids = (view: ReturnType<typeof projectPoses>): string[] => view.poses.map((p) => p.id);

beforeEach(() => {
  now = 1_791_000_000_000;
  ctx = makeCtx(DEVICE_A, () => now);
});

it('exports the doc key and id', () => {
  expect(POSES_DOC_KEY).toBe('poses:doc:v1');
  expect(POSES_DOC_ID).toBe('poses');
});

describe('effectiveTag', () => {
  it('uses tags.json when there is no override, and empty values when there is no entry', () => {
    expect(effectiveTag(P1, tinyTags, emptyPoses())).toEqual({
      moment: 'couple portraits',
      looks: ['romantic', 'classic'],
      cue: 'forehead touch, eyes closed',
      peopleCount: 2,
      overridden: false,
    });
    expect(effectiveTag(P4, tinyTags, emptyPoses())).toEqual({
      moment: null,
      looks: [],
      cue: null,
      peopleCount: null,
      overridden: false,
    });
  });

  it('lets an override beat tags.json per field (moment overridden, looks inherited), manual entries included', () => {
    const doc = setTagOverride(emptyPoses(), ctx, P2, { moment: 'reception' }).doc;
    expect(effectiveTag(P2, tinyTags, doc)).toMatchObject({
      moment: 'reception',
      looks: ['editorial'],
      overridden: true,
    });
    const aiDoc = setTagOverride(emptyPoses(), ctx, P1, { looks: [], cue: 'new cue' }).doc;
    expect(effectiveTag(P1, tinyTags, aiDoc)).toMatchObject({
      moment: 'couple portraits',
      looks: [],
      cue: 'new cue',
      overridden: true,
    });
  });

  it('treats an empty-string cue as no cue and a null override as no override', () => {
    const doc = setTagOverride(emptyPoses(), ctx, P1, { cue: '' }).doc;
    expect(effectiveTag(P1, tinyTags, doc).cue).toBeNull();
    const cleared = setTagOverride(doc, ctx, P1, { cue: null }).doc;
    expect(effectiveTag(P1, tinyTags, cleared)).toMatchObject({ cue: 'forehead touch, eyes closed', overridden: false });
  });

  it('can tag an untagged pose by override', () => {
    const doc = setTagOverride(emptyPoses(), ctx, P4, { moment: 'first look', looks: ['playful'] }).doc;
    expect(effectiveTag(P4, tinyTags, doc)).toMatchObject({ moment: 'first look', looks: ['playful'], peopleCount: null });
  });
});

describe('setTagOverride', () => {
  it('writes one register per patched field and is a no-op when nothing changes', () => {
    const first = setTagOverride(emptyPoses(), ctx, P1, { moment: 'details', cue: 'x' });
    expect(Object.keys(first.doc.registers).sort()).toEqual([`pose/${P1}/cue`, `pose/${P1}/moment`]);
    const again = setTagOverride(first.doc, ctx, P1, { moment: 'details', cue: 'x' });
    expect(again.doc).toBe(first.doc);
    expect(again.undo).toBeNull();
    expect(setTagOverride(first.doc, ctx, P1, {}).undo).toBeNull();
  });

  it('undo of a first-time override falls back to tags.json, and undo of a later one restores the earlier override', () => {
    const first = setTagOverride(emptyPoses(), ctx, P1, { moment: 'details' });
    now += 1000;
    const undoneFirst = applyUndo(first.doc, ctx, first.undo!);
    expect(undoneFirst.undo).not.toBeNull();
    expect(effectiveTag(P1, tinyTags, undoneFirst.doc)).toMatchObject({ moment: 'couple portraits', overridden: false });

    const second = setTagOverride(first.doc, ctx, P1, { moment: 'reception' });
    now += 1000;
    const undoneSecond = applyUndo(second.doc, ctx, second.undo!);
    expect(effectiveTag(P1, tinyTags, undoneSecond.doc).moment).toBe('details');
  });

  it('merges two phones: the later override wins per field', () => {
    const ctxB = makeCtx(DEVICE_B, () => now);
    const a = setTagOverride(emptyPoses(), ctx, P1, { moment: 'details', cue: 'from A' }).doc;
    now += 1000;
    const b = setTagOverride(emptyPoses(), ctxB, P1, { moment: 'reception' }).doc;
    const ab = mergeIntoDoc(a, b.registers);
    const ba = mergeIntoDoc(b, a.registers);
    expect(ab.registers).toEqual(ba.registers);
    expect(effectiveTag(P1, tinyTags, ab)).toMatchObject({ moment: 'reception', cue: 'from A' });
  });
});

describe('projectPoses', () => {
  const project = (filter: PoseFilter, used: ReadonlySet<string> = noUsed, doc = emptyPoses(), seed = 0, order: readonly string[] = []) =>
    projectPoses(tinyManifest, tinyTags, doc, used, filter, seed, order);

  it('lists the whole manifest in order by default, with counts and vocab', () => {
    const view = project(open);
    expect(ids(view)).toEqual([P1, P2, P3, P4]);
    expect(view).toMatchObject({ total: 4, unusedTotal: 4, hasUntagged: true });
    expect(view.moments).toBe(tinyTags.vocab.moments);
    expect(view.looks).toBe(tinyTags.vocab.looks);
    expect(view.poses[0]).toMatchObject({ id: P1, used: false, image: tinyManifest.images[0] });
  });

  it('combines moment x look x hideUsed, including an empty result', () => {
    const used = new Set([P1]);
    expect(ids(project({ moment: 'couple portraits', look: null, hideUsed: false }, used))).toEqual([P1]);
    expect(ids(project({ moment: 'couple portraits', look: null, hideUsed: true }, used))).toEqual([]);
    expect(ids(project({ moment: null, look: 'editorial', hideUsed: false }))).toEqual([P2]);
    expect(ids(project({ moment: null, look: 'classic', hideUsed: true }, used))).toEqual([]);
    expect(ids(project({ moment: 'details', look: 'editorial', hideUsed: true }, used))).toEqual([P2]);
    expect(ids(project({ moment: 'details', look: 'romantic', hideUsed: false }))).toEqual([]);
    expect(ids(project({ moment: null, look: null, hideUsed: true }, used))).toEqual([P2, P3, P4]);
    expect(project({ moment: 'details', look: 'romantic', hideUsed: false }).total).toBe(4);
  });

  it('UNTAGGED returns only untagged poses, and hasUntagged toggles', () => {
    expect(ids(project({ moment: UNTAGGED, look: null, hideUsed: false }))).toEqual([P4]);
    const tagged = setTagOverride(emptyPoses(), ctx, P4, { moment: 'reception' }).doc;
    const view = project({ moment: UNTAGGED, look: null, hideUsed: false }, noUsed, tagged);
    expect(ids(view)).toEqual([]);
    expect(view.hasUntagged).toBe(false);
  });

  it('applies overrides when filtering', () => {
    const doc = setTagOverride(emptyPoses(), ctx, P2, { moment: 'reception' }).doc;
    expect(ids(project({ moment: 'reception', look: null, hideUsed: false }, noUsed, doc))).toEqual([P2]);
    expect(ids(project({ moment: 'details', look: null, hideUsed: false }, noUsed, doc))).toEqual([]);
  });

  it('counts total and unusedTotal over the whole manifest, and ignores unknown used ids', () => {
    const view = project({ moment: 'details', look: null, hideUsed: false }, new Set([P1, P3, 'zzzzzzzzzzzz']));
    expect(view).toMatchObject({ total: 4, unusedTotal: 2 });
    expect(view.poses.map((p) => p.used)).toEqual([false]);
  });

  it('ignores tag and override ids that are not in the manifest', () => {
    const tags: Tags = { ...tinyTags, tags: { ...tinyTags.tags, ffffffffffff: { moment: 'reception', looks: [], peopleCount: 1, source: 'ai' } } };
    const doc = setTagOverride(emptyPoses(), ctx, 'eeeeeeeeeeee', { moment: 'reception' }).doc;
    const view = projectPoses(tinyManifest, tags, doc, noUsed, { moment: 'reception', look: null, hideUsed: false }, 0, []);
    expect(ids(view)).toEqual([]);
    expect(view.total).toBe(4);
  });

  it('an empty order projects exactly manifest order', () => {
    expect(ids(project(open, noUsed, emptyPoses(), 0, []))).toEqual([P1, P2, P3, P4]);
    expect(ids(project(open, noUsed, emptyPoses(), 42, []))).toEqual(ids(project(open, noUsed, emptyPoses(), 42)));
  });

  it('applies a custom order before the filter', () => {
    const order = [P4, P3, P2, P1];
    expect(ids(project(open, noUsed, emptyPoses(), 0, order))).toEqual(order);
    expect(ids(project({ moment: null, look: null, hideUsed: true }, new Set([P3]), emptyPoses(), 0, order))).toEqual([P4, P2, P1]);
    expect(project(open, noUsed, emptyPoses(), 0, order)).toMatchObject({ total: 4, unusedTotal: 4 });
  });

  it('shuffles the custom-ordered filtered list with the same seed', () => {
    const order = [P4, P3, P2, P1];
    const hideUsed = { moment: null, look: null, hideUsed: true };
    const expected = seededShuffle([P4, P3, P1], 42);
    expect(ids(project(hideUsed, new Set([P2]), emptyPoses(), 42, order))).toEqual(expected);
  });

  it('shuffles by seed, reproducibly, and keeps manifest order at seed 0', () => {
    const a = ids(project(open, noUsed, emptyPoses(), 42));
    expect(a).toEqual(ids(project(open, noUsed, emptyPoses(), 42)));
    expect([...a].sort()).toEqual([P1, P2, P3, P4]);
    expect(ids(project(open, noUsed, emptyPoses(), 0))).toEqual([P1, P2, P3, P4]);
  });
});

describe('seededShuffle', () => {
  const input = Array.from({ length: 20 }, (_, i) => i);

  it('is deterministic per seed and a permutation of the input', () => {
    const a = seededShuffle(input, 7);
    expect(a).toEqual(seededShuffle(input, 7));
    expect([...a].sort((x, y) => x - y)).toEqual(input);
    expect(a).not.toEqual(input);
  });

  it('gives different orders for different seeds', () => {
    expect(seededShuffle(input, 1)).not.toEqual(seededShuffle(input, 2));
  });

  it('seed 0 returns a copy in input order, and the input is never mutated', () => {
    const zero = seededShuffle(input, 0);
    expect(zero).toEqual(input);
    expect(zero).not.toBe(input);
    seededShuffle(input, 5);
    expect(input).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it('handles empty and single-element input', () => {
    expect(seededShuffle([], 3)).toEqual([]);
    expect(seededShuffle(['x'], 3)).toEqual(['x']);
  });
});
