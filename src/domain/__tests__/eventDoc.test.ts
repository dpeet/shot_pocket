import fs from 'node:fs';
import path from 'node:path';
import { applyUndo, changedKeys, getValue, mergeIntoDoc } from '../crdt';
import type { WriteCtx } from '../crdt';
import {
  addItem,
  addList,
  applySeed,
  clearUsedPoses,
  deleteItem,
  deleteList,
  editItem,
  editList,
  eventDocId,
  eventDocKey,
  mintId,
  moveItem,
  projectEvent,
  resetChecklist,
  seedRegisters,
  setDeviceName,
  setPoseUsed,
  setStatus,
  toggleDone,
} from '../eventDoc';
import { setTagOverride } from '../poses';
import { SEED_STAMP, STAMP_RE, parseStamp, seedStamp } from '../hlc';
import { DEVICE_A, DEVICE_B, fixedClock, makeCtx, tinySeed } from '../__fixtures__/domainFixtures';
import type { CrdtDoc, EventSeed } from '../types';

const BASE = 1_791_000_000_000;

// One shared "wall clock" the tests move by hand, so the order of writes across replicas is explicit.
let now = BASE;
const at = (offsetMs: number): void => {
  now = BASE + offsetMs;
};
let ctxA: WriteCtx;
let ctxB: WriteCtx;

beforeEach(() => {
  now = BASE;
  ctxA = makeCtx(DEVICE_A, () => now);
  ctxB = makeCtx(DEVICE_B, () => now);
});

const seeded = (): CrdtDoc => applySeed(null, tinySeed);
const SEED_V1 = seedStamp(tinySeed.seedVersion);
const view = (doc: CrdtDoc, self = DEVICE_A) => projectEvent(doc, self);
const values = (doc: CrdtDoc) => Object.fromEntries(Object.entries(doc.registers).map(([k, r]) => [k, r.v]));
const activeIds = (doc: CrdtDoc, listId: string, self = DEVICE_A): string[] =>
  view(doc, self)
    .lists.find((l) => l.id === listId)!
    .active.map((i) => i.id);

/** Merge both ways; asserts both orders agree and returns the merged doc. */
function converge(a: CrdtDoc, b: CrdtDoc): CrdtDoc {
  const ab = mergeIntoDoc(a, b.registers);
  const ba = mergeIntoDoc(b, a.registers);
  expect(ab.registers).toEqual(ba.registers);
  return ab;
}

describe('ids and keys', () => {
  it('builds the doc key and id from the event id', () => {
    expect(eventDocKey('x')).toBe('event:x:doc:v1');
    expect(eventDocId('x')).toBe('event:x');
  });

  it('mints u-<suffix>-<base36 ms> and bumps the ms past an id that exists', () => {
    const doc = seeded();
    expect(mintId(doc, 'item', DEVICE_A, 36)).toBe('u-aaaa-10');
    const withItem = addItem(doc, makeCtx(DEVICE_A, fixedClock(36)), { listId: 'A', label: 'x' });
    const next = mintId(withItem.doc, 'item', DEVICE_A, 36);
    expect(next).not.toBe(withItem.itemId);
    expect(next).toMatch(/^u-aaaa-/);
  });
});

describe('seed', () => {
  it('writes every seed key at seedStamp(seedVersion), with status open and deleted false (D7)', () => {
    const regs = seedRegisters(tinySeed);
    expect(regs['item/A1/status']).toEqual({ v: 'open', t: SEED_V1 });
    expect(regs['item/A1/deleted']).toEqual({ v: false, t: SEED_V1 });
    expect(regs['item/B1/people']).toEqual({ v: null, t: SEED_V1 });
    expect(regs['item/A2/examplePoseIds']).toEqual({ v: ['aaaaaaaaaaaa'], t: SEED_V1 });
    expect(regs['list/A/title']).toEqual({ v: 'Bride-side photos', t: SEED_V1 });
    expect(regs['list/B/deleted']).toEqual({ v: false, t: SEED_V1 });
    // 2 lists x 6 keys + 5 items x 7 keys
    expect(Object.keys(regs)).toHaveLength(2 * 6 + 5 * 7);
    expect(Object.values(regs).every((r) => r.t === SEED_V1)).toBe(true);
  });

  it('gives identical docs on two devices, and merging them is a no-op (same instance)', () => {
    const a = seeded();
    const b = seeded();
    expect(a).toEqual(b);
    expect(mergeIntoDoc(a, b.registers)).toBe(a);
    expect(a.docId).toBe('event:test-event');
    expect(a.seedHash).toBe(tinySeed.seedHash);
  });

  it('returns the same instance when the seed adds nothing', () => {
    const doc = seeded();
    expect(applySeed(doc, tinySeed)).toBe(doc);
  });

  it('on a new seed appends new items, keeps tombstones and edits, and updates seedHash', () => {
    let doc = seeded();
    at(1000);
    doc = setStatus(doc, ctxA, 'A1', 'done').doc;
    doc = deleteItem(doc, ctxA, 'A2').doc;
    const seed2: EventSeed = {
      ...tinySeed,
      seedHash: 'seedhash-v2',
      items: [
        ...tinySeed.items,
        { id: 'A4', listId: 'A', label: 'Cousins', people: null, order: 4, examplePoseIds: [] },
      ],
    };
    const upgraded = applySeed(doc, seed2);
    expect(upgraded.seedHash).toBe('seedhash-v2');
    const v = view(upgraded);
    expect(v.itemsById.A4.label).toBe('Cousins');
    expect(v.itemsById.A2).toBeUndefined(); // tombstone not resurrected
    expect(v.itemsById.A1.status).toBe('done'); // edit untouched
    expect(upgraded.registers['item/A1/status']).toEqual(doc.registers['item/A1/status']);
  });
});

describe('versioned seed (D33b)', () => {
  // The 1.0.0 → 1.0.1 shape: same ids, changed text; the hyphenated value sorts after the spaced one, so a tie keeps it.
  const oldSeed: EventSeed = {
    ...tinySeed,
    seedVersion: 0,
    seedHash: 'seedhash-v0',
    lists: tinySeed.lists.map((l) => (l.id === 'A' ? { ...l, where: 'Old lodge' } : l)),
    items: tinySeed.items.map((i) => (i.id === 'A1' ? { ...i, people: 'Guest Alpha-Beta' } : i)),
  };
  const newSeed: EventSeed = {
    ...tinySeed,
    items: tinySeed.items.map((i) => (i.id === 'A1' ? { ...i, people: 'Guest Alpha Beta' } : i)),
  };
  const oldDoc = (): CrdtDoc => applySeed(null, oldSeed);
  const newDoc = (): CrdtDoc => applySeed(null, newSeed);

  it('stamps version 0 with the old zero stamp and orders seed versions by plain stamp compare', () => {
    expect(seedStamp(0)).toBe(SEED_STAMP);
    expect(seedStamp(1)).toBe('000000000000001:00000:seed');
    expect(seedStamp(2) > seedStamp(1) && seedStamp(10) > seedStamp(9)).toBe(true);
    expect(() => seedStamp(-1)).toThrow();
    expect(() => seedStamp(1.5)).toThrow();
  });

  it('the bug: two seeds sharing one stamp keep the old hyphenated value on the tie-break', () => {
    const tiedNew = applySeed(null, { ...newSeed, seedVersion: 0 });
    expect(converge(oldDoc(), tiedNew).registers['item/A1/people'].v).toBe('Guest Alpha-Beta');
  });

  it('a v0 device and a v1 device merge to the v1 value of every changed field, in both orders', () => {
    const merged = converge(oldDoc(), newDoc());
    expect(values(merged)).toEqual(values(newDoc()));
    expect(merged.registers['item/A1/people']).toEqual({ v: 'Guest Alpha Beta', t: SEED_V1 });
    expect(merged.registers['list/A/where']).toEqual({ v: 'Lodge', t: SEED_V1 });
  });

  it('a person\'s edit to a seed item beats the v1 seed, in merge and in applySeed', () => {
    const edited = editItem(oldDoc(), ctxA, 'A1', { people: 'Guest Alpha' }).doc;
    const merged = converge(edited, newDoc());
    expect(merged.registers['item/A1/people'].v).toBe('Guest Alpha');
    expect(applySeed(edited, newSeed).registers['item/A1/people'].v).toBe('Guest Alpha');
  });

  it('applySeed v1 over v0 seed registers updates them, keeps registers a person wrote, and adds new keys', () => {
    let doc = oldDoc();
    doc = setStatus(doc, ctxA, 'A3', 'done').doc;
    doc = deleteItem(doc, ctxA, 'A2').doc;
    doc = editItem(doc, ctxA, 'B1', { label: 'Best man' }).doc;
    const withNew: EventSeed = {
      ...newSeed,
      items: [...newSeed.items, { id: 'A4', listId: 'A', label: 'Cousins', people: null, order: 4, examplePoseIds: [] }],
    };
    const upgraded = applySeed(doc, withNew);
    expect(upgraded.registers['item/A1/people']).toEqual({ v: 'Guest Alpha Beta', t: SEED_V1 });
    expect(upgraded.registers['list/A/where']).toEqual({ v: 'Lodge', t: SEED_V1 });
    expect(upgraded.registers['item/A3/status']).toBe(doc.registers['item/A3/status']);
    expect(upgraded.registers['item/A2/deleted']).toBe(doc.registers['item/A2/deleted']);
    expect(upgraded.registers['item/B1/label']).toBe(doc.registers['item/B1/label']);
    expect(upgraded.registers['item/A4/label']).toEqual({ v: 'Cousins', t: SEED_V1 });
    const v = view(upgraded);
    expect(v.itemsById.A2).toBeUndefined();
    expect(v.itemsById.A3.status).toBe('done');
    // Every seed register a person did not write now carries v1, so no v0 stamp is left to tie with.
    expect(Object.values(upgraded.registers).some((r) => r.t === SEED_STAMP)).toBe(false);
  });

  it('applySeed with the same version is a no-op, and an older seed never regresses a newer one', () => {
    const doc = newDoc();
    expect(applySeed(doc, newSeed)).toBe(doc);
    expect(applySeed(doc, oldSeed).registers).toBe(doc.registers);
  });

  it('relay: an old phone pushing its v0 doc into the v1 doc leaves A2 at the v1 text (sample event.json)', () => {
    const sample = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', '..', '..', 'content/events/sample/event.json'), 'utf8'),
    ) as EventSeed;
    expect(sample.seedVersion).toBeGreaterThan(0);
    expect(sample.items.find((i) => i.id === 'A2')?.people).toBe("Sam's parents");
    const v0: EventSeed = {
      ...sample,
      seedVersion: 0,
      items: sample.items.map((i) => (i.id === 'A2' ? { ...i, people: "Sam's-parents" } : i)),
    };
    const relayV1 = applySeed(null, sample);
    const phoneV0 = applySeed(null, v0);
    // mergeIntoDoc is the relay's own merge (server/handler.ts), so this is a PUT from the old phone.
    expect(mergeIntoDoc(relayV1, phoneV0.registers)).toBe(relayV1);
    // The reverse: the relay holds phone D's v0 doc and a v1 phone pushes.
    expect(mergeIntoDoc(phoneV0, relayV1.registers).registers['item/A2/people'].v).toBe("Sam's parents");
    // A 1.0.2 install over phone D's stored v0 doc upgrades locally too.
    expect(applySeed(phoneV0, sample).registers['item/A2/people'].v).toBe("Sam's parents");
  });
});

describe('concurrent edits resolve by time', () => {
  it('check vs later write: the later one wins in both merge orders', () => {
    const base = seeded();
    at(1000);
    const a = toggleDone(base, ctxA, 'A1').doc; // done @1000
    at(2000);
    const b = setStatus(base, ctxB, 'A1', 'later').doc; // later @2000
    expect(view(converge(a, b)).itemsById.A1.status).toBe('later');

    const a2 = setStatus(base, ctxA, 'A2', 'later').doc; // later @2000
    at(3000);
    const b2 = toggleDone(base, ctxB, 'A2').doc; // done @3000
    expect(view(converge(a2, b2)).itemsById.A2.status).toBe('done');
  });

  it('check then uncheck after a sync ends open', () => {
    let a = seeded();
    at(1000);
    a = toggleDone(a, ctxA, 'A1').doc;
    let b = mergeIntoDoc(seeded(), a.registers);
    at(2000);
    b = toggleDone(b, ctxB, 'A1').doc;
    expect(view(converge(a, b)).itemsById.A1.status).toBe('open');
  });

  it('delete then a later edit: the item is live with the edit (SD2, D21)', () => {
    const base = seeded();
    at(1000);
    const a = deleteItem(base, ctxA, 'A2').doc;
    at(2000);
    const b = editItem(base, ctxB, 'A2', { label: 'Father of the bride' }).doc;
    const merged = view(converge(a, b));
    expect(merged.itemsById.A2.label).toBe('Father of the bride');
  });

  it('delete then a later status tap also resurrects', () => {
    const base = seeded();
    at(1000);
    const a = deleteItem(base, ctxA, 'A2').doc;
    at(2000);
    const b = toggleDone(base, ctxB, 'A2').doc;
    expect(view(converge(a, b)).itemsById.A2.status).toBe('done');
  });

  it('an edit then a later delete: the item is deleted', () => {
    const base = seeded();
    at(1000);
    const b = editItem(base, ctxB, 'A2', { label: 'Father of the bride' }).doc;
    at(2000);
    const a = deleteItem(base, ctxA, 'A2').doc;
    expect(view(converge(a, b)).itemsById.A2).toBeUndefined();
  });

  it('a list edit after a list delete resurrects the list', () => {
    let base = seeded();
    base = deleteItem(deleteItem(base, ctxA, 'B1').doc, ctxA, 'B2').doc;
    at(1000);
    const a = deleteList(base, ctxA, 'B').doc;
    expect(view(a).lists.map((l) => l.id)).toEqual(['A']);
    at(2000);
    const b = editList(base, ctxB, 'B', { note: 'back again' }).doc;
    expect(view(converge(a, b)).lists.map((l) => l.id)).toEqual(['A', 'B']);
  });
});

describe('undo', () => {
  it('a single undo of an edit restores the prior value with a newer stamp', () => {
    const doc = seeded();
    at(1000);
    const edited = editItem(doc, ctxA, 'A1', { label: 'Mother' });
    expect(view(edited.doc).itemsById.A1.label).toBe('Mother');
    at(2000);
    const undone = applyUndo(edited.doc, ctxA, edited.undo!);
    expect(view(undone.doc).itemsById.A1.label).toBe('Mom');
    expect(undone.doc.registers['item/A1/label'].t > edited.doc.registers['item/A1/label'].t).toBe(true);
  });

  it('marking a pose used and undoing it', () => {
    const doc = seeded();
    const marked = setPoseUsed(doc, ctxA, 'aaaaaaaaaaaa', true);
    expect(view(marked.doc).usedPoseIds.has('aaaaaaaaaaaa')).toBe(true);
    const undone = applyUndo(marked.doc, ctxA, marked.undo!);
    expect(view(undone.doc).usedPoseIds.size).toBe(0);
  });

  it('undo of a first device name clears it, so the initial goes back to null', () => {
    const named = setDeviceName(seeded(), ctxA, 'Amy');
    const undone = applyUndo(named.doc, ctxA, named.undo!);
    expect(view(named.doc).deviceNames[DEVICE_A]).toBe('Amy');
    expect(view(undone.doc).deviceNames[DEVICE_A]).toBe('');
  });

  it('undo of addItem hides the item with a single tombstone entry (G4)', () => {
    const doc = seeded();
    at(1000);
    const added = addItem(doc, ctxA, { listId: 'A', label: 'Cake table' });
    expect(view(added.doc).itemsById[added.itemId]).toBeDefined();
    expect(added.undo!.restore).toEqual([[`item/${added.itemId}/deleted`, true]]);
    at(2000);
    const undone = applyUndo(added.doc, ctxA, added.undo!);
    expect(view(undone.doc).itemsById[added.itemId]).toBeUndefined();
    const deleted = undone.doc.registers[`item/${added.itemId}/deleted`];
    expect(deleted.v).toBe(true);
    expect(deleted.t > added.doc.registers[`item/${added.itemId}/deleted`].t).toBe(true);
  });

  it('undo of addList hides the list with a single tombstone entry (G4)', () => {
    const doc = seeded();
    at(1000);
    const added = addList(doc, ctxA, { title: 'Reception' });
    expect(view(added.doc).lists.map((l) => l.id)).toContain(added.listId);
    expect(added.undo!.restore).toEqual([[`list/${added.listId}/deleted`, true]]);
    at(2000);
    const undone = applyUndo(added.doc, ctxA, added.undo!);
    expect(view(undone.doc).lists.map((l) => l.id)).toEqual(['A', 'B']);
  });

  it('clearUsedPoses clears every used mark, and undo brings them back', () => {
    let doc = seeded();
    doc = setPoseUsed(doc, ctxA, 'aaaaaaaaaaaa', true).doc;
    doc = setPoseUsed(doc, ctxA, 'bbbbbbbbbbbb', true).doc;
    const cleared = clearUsedPoses(doc, ctxA);
    expect(view(cleared.doc).usedPoseIds.size).toBe(0);
    const restored = applyUndo(cleared.doc, ctxA, cleared.undo!);
    expect([...view(restored.doc).usedPoseIds].sort()).toEqual(['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
    expect(clearUsedPoses(seeded(), ctxA).undo).toBeNull();
  });
});

describe('resetChecklist', () => {
  it('resets edits, tombstones user-added entities, and undo restores every prior value', () => {
    let doc = seeded();
    at(1000);
    doc = toggleDone(doc, ctxA, 'A1').doc;
    doc = editItem(doc, ctxA, 'A2', { label: 'Papa' }).doc;
    doc = deleteItem(doc, ctxA, 'A3').doc;
    doc = addItem(doc, ctxA, { listId: 'B', label: 'Extra' }).doc;
    doc = addList(doc, ctxA, { title: 'Extra list' }).doc;
    doc = setPoseUsed(doc, ctxA, 'aaaaaaaaaaaa', true).doc;
    doc = setDeviceName(doc, ctxA, 'Amy').doc;
    const before = values(doc);

    at(2000);
    const reset = resetChecklist(doc, ctxA, tinySeed);
    const after = view(reset.doc);
    expect(after.itemsById.A1.status).toBe('open');
    expect(after.itemsById.A2.label).toBe('Dad');
    expect(after.itemsById.A3).toBeDefined();
    expect(after.total).toBe(5);
    expect(after.lists.map((l) => l.id)).toEqual(['A', 'B']);
    expect(after.usedPoseIds.has('aaaaaaaaaaaa')).toBe(true); // used marks are a separate reset
    expect(after.deviceNames[DEVICE_A]).toBe('Amy');

    at(3000);
    const undone = applyUndo(reset.doc, ctxA, reset.undo!);
    expect(values(undone.doc)).toEqual(before);
  });

  it('on a clean doc still writes every seed key with a fresh stamp (all keys forced)', () => {
    at(1000);
    const reset = resetChecklist(seeded(), ctxA, tinySeed);
    expect(reset.undo).not.toBeNull();
    expect(Object.values(reset.doc.registers).every((r) => parseStamp(r.t)?.deviceId === DEVICE_A)).toBe(true);
  });

  it('beats an earlier offline edit on the other phone, and loses to a later one (G1)', () => {
    const base = seeded();
    at(1000);
    const b = setStatus(base, ctxB, 'A1', 'done').doc; // offline edit @1000
    at(2000);
    const a = resetChecklist(base, ctxA, tinySeed).doc; // A still shows the seed value, reset @2000
    const merged = converge(a, b);
    expect(view(merged).itemsById.A1.status).toBe('open');

    at(3000);
    const bLater = setStatus(b, ctxB, 'A1', 'later').doc; // a later edit on B
    const final = converge(merged, bLater);
    expect(view(final).itemsById.A1.status).toBe('later');
  });
});

describe('ordering', () => {
  it('projects two items with identical order in id order on both replicas (G5)', () => {
    const base = seeded();
    at(1000);
    const a = addItem(base, ctxA, { listId: 'A', label: 'From A' });
    const b = addItem(base, ctxB, { listId: 'A', label: 'From B' });
    expect(a.doc.registers[`item/${a.itemId}/order`].v).toBe(b.doc.registers[`item/${b.itemId}/order`].v);
    const merged = converge(a.doc, b.doc);
    const expected = [a.itemId, b.itemId].sort();
    expect(activeIds(merged, 'A').slice(3)).toEqual(expected);
    expect(activeIds(merged, 'A', DEVICE_B)).toEqual(activeIds(merged, 'A'));
  });

  it('Later then Restore keeps the original order and position', () => {
    let doc = seeded();
    const orderBefore = doc.registers['item/A2/order'];
    doc = setStatus(doc, ctxA, 'A2', 'later').doc;
    expect(activeIds(doc, 'A')).toEqual(['A1', 'A3']);
    expect(view(doc).lists[0].waiting.map((i) => i.id)).toEqual(['A2']);
    doc = setStatus(doc, ctxA, 'A2', 'open').doc;
    expect(activeIds(doc, 'A')).toEqual(['A1', 'A2', 'A3']);
    expect(doc.registers['item/A2/order']).toEqual(orderBefore);
  });

  it('done -> Later -> Restore lands as open', () => {
    let doc = seeded();
    doc = toggleDone(doc, ctxA, 'A1').doc;
    doc = setStatus(doc, ctxA, 'A1', 'later').doc;
    doc = setStatus(doc, ctxA, 'A1', 'open').doc;
    expect(view(doc).itemsById.A1.status).toBe('open');
  });

  it('addItem after a neighbour lands between it and the next, and without one it appends', () => {
    let doc = seeded();
    const between = addItem(doc, ctxA, { listId: 'A', label: 'Between', afterItemId: 'A1' });
    expect(between.doc.registers[`item/${between.itemId}/order`].v).toBe(1.5);
    expect(activeIds(between.doc, 'A')).toEqual(['A1', between.itemId, 'A2', 'A3']);
    const last = addItem(between.doc, ctxA, { listId: 'A', label: 'Last', afterItemId: 'A3' });
    expect(last.doc.registers[`item/${last.itemId}/order`].v).toBe(4);
    doc = addItem(last.doc, ctxA, { listId: 'A', label: 'Appended' }).doc;
    expect(view(doc).lists[0].active.at(-1)!.label).toBe('Appended');
  });

  it('two adds in the same millisecond get distinct ids', () => {
    const ctx = makeCtx(DEVICE_A, fixedClock(BASE));
    const first = addItem(seeded(), ctx, { listId: 'A', label: 'one' });
    const second = addItem(first.doc, ctx, { listId: 'A', label: 'two' });
    expect(second.itemId).not.toBe(first.itemId);
    expect(view(second.doc).total).toBe(7);
  });

  it('moveItem changes one item order only (plus the forced deleted companion), at first, middle and last index', () => {
    const doc = seeded();
    const toFirst = moveItem(doc, ctxA, 'A3', 0);
    expect(toFirst.doc.registers['item/A3/order'].v).toBe(0);
    expect(activeIds(toFirst.doc, 'A')).toEqual(['A3', 'A1', 'A2']);
    expect(changedKeys(doc.registers, toFirst.doc.registers).filter((k) => !k.endsWith('/deleted'))).toEqual([
      'item/A3/order',
    ]);

    const toMiddle = moveItem(doc, ctxA, 'A3', 1);
    expect(toMiddle.doc.registers['item/A3/order'].v).toBe(1.5);
    expect(activeIds(toMiddle.doc, 'A')).toEqual(['A1', 'A3', 'A2']);

    const toLast = moveItem(doc, ctxA, 'A1', 2);
    expect(toLast.doc.registers['item/A1/order'].v).toBe(4);
    expect(activeIds(toLast.doc, 'A')).toEqual(['A2', 'A3', 'A1']);
    expect(changedKeys(doc.registers, toLast.doc.registers).filter((k) => !k.endsWith('/deleted'))).toEqual([
      'item/A1/order',
    ]);

    expect(moveItem(doc, ctxA, 'A1', 99).doc.registers['item/A1/order'].v).toBe(4); // clamps
  });

  it('moveItem is a no-op on a Waiting item, on the same position, and on an unknown item', () => {
    let doc = seeded();
    expect(moveItem(doc, ctxA, 'A2', 1)).toEqual({ doc, undo: null });
    expect(moveItem(doc, ctxA, 'nope', 0).undo).toBeNull();
    doc = setStatus(doc, ctxA, 'A2', 'later').doc;
    const result = moveItem(doc, ctxA, 'A2', 0);
    expect(result.doc).toBe(doc);
    expect(result.undo).toBeNull();
  });
});

describe('items and lists', () => {
  it('commands that change nothing return the same doc and a null undo', () => {
    const doc = seeded();
    expect(setStatus(doc, ctxA, 'A1', 'open')).toEqual({ doc, undo: null });
    expect(setStatus(doc, ctxA, 'nope', 'done').doc).toBe(doc);
    expect(editItem(doc, ctxA, 'A1', { label: 'Mom' }).doc).toBe(doc);
    expect(editItem(doc, ctxA, 'A1', {}).doc).toBe(doc);
    expect(deleteItem(doc, ctxA, 'nope').doc).toBe(doc);
    expect(setPoseUsed(doc, ctxA, 'aaaaaaaaaaaa', false).doc).toBe(doc);
    expect(editList(doc, ctxA, 'A', { title: 'Bride-side photos' }).doc).toBe(doc);
    expect(setDeviceName(setDeviceName(doc, ctxA, 'Amy').doc, ctxA, 'Amy').undo).toBeNull();
  });

  it('editItem to another list appends it there; other fields edit in place', () => {
    const doc = seeded();
    const moved = editItem(doc, ctxA, 'A1', { listId: 'B', people: null, examplePoseIds: ['bbbbbbbbbbbb'] });
    const v = view(moved.doc);
    expect(v.itemsById.A1.listId).toBe('B');
    expect(v.itemsById.A1.order).toBe(3);
    expect(v.itemsById.A1.people).toBeNull();
    expect(v.itemsById.A1.examplePoseIds).toEqual(['bbbbbbbbbbbb']);
    expect(activeIds(moved.doc, 'B')).toEqual(['B1', 'B2', 'A1']);
    const undone = applyUndo(moved.doc, ctxA, moved.undo!);
    expect(view(undone.doc).itemsById.A1.listId).toBe('A');
    expect(view(undone.doc).itemsById.A1.order).toBe(1);
  });

  it('deleteList on a non-empty list is a no-op; on an empty one it tombstones (D12)', () => {
    const doc = seeded();
    const refused = deleteList(doc, ctxA, 'B');
    expect(refused.doc).toBe(doc);
    expect(refused.undo).toBeNull();

    const added = addList(doc, ctxA, { title: 'Empty', when: '5:00', where: 'Barn', note: 'n' });
    expect(view(added.doc).lists.at(-1)).toMatchObject({ id: added.listId, title: 'Empty', when: '5:00', order: 3 });
    const deleted = deleteList(added.doc, ctxA, added.listId);
    expect(view(deleted.doc).lists.map((l) => l.id)).toEqual(['A', 'B']);
    expect(deleted.doc.registers[`list/${added.listId}/deleted`].v).toBe(true);
  });

  it('counts an item orphaned by a concurrent list delete, but does not show it (D12)', () => {
    let a = seeded();
    at(1000);
    const list = addList(a, ctxA, { title: 'Shared list' });
    a = list.doc;
    let b = mergeIntoDoc(seeded(), a.registers);
    at(2000);
    a = deleteList(a, ctxA, list.listId).doc; // empty on A
    b = addItem(b, ctxB, { listId: list.listId, label: 'Late item' }).doc; // B adds into it
    const merged = view(converge(a, b));
    expect(merged.orphanItemCount).toBe(1);
    expect(merged.lists.map((l) => l.id)).toEqual(['A', 'B']);
    expect(merged.total).toBe(5);
  });

  it('shows per-list progress and the next open item', () => {
    let doc = seeded();
    doc = toggleDone(doc, ctxA, 'A1').doc;
    doc = setStatus(doc, ctxA, 'A2', 'later').doc;
    const v = view(doc);
    const a = v.lists[0];
    expect(a).toMatchObject({ total: 3, done: 1 });
    expect(a.waiting.map((i) => i.id)).toEqual(['A2']);
    expect(a.nextOpen?.id).toBe('A3');
    expect(v.lists[1].nextOpen?.id).toBe('B1');
    expect(v).toMatchObject({ done: 1, total: 5 });
    doc = toggleDone(doc, ctxA, 'A3').doc;
    expect(view(doc).lists[0].nextOpen).toBeNull();
  });
});

describe('who checked (D16)', () => {
  it('names the stamp device and its initial, null for seed, open or unnamed', () => {
    let doc = seeded();
    at(1000);
    doc = toggleDone(doc, ctxA, 'A1').doc;
    doc = setStatus(doc, ctxB, 'A2', 'later').doc;
    doc = setDeviceName(doc, ctxA, 'amy').doc;

    const asA = view(doc, DEVICE_A).itemsById;
    expect(asA.A1).toMatchObject({ status: 'done', statusBy: DEVICE_A, statusInitial: 'A', statusBySelf: true });
    expect(asA.A2).toMatchObject({ status: 'later', statusBy: DEVICE_B, statusInitial: null, statusBySelf: false });
    expect(asA.A3).toMatchObject({ status: 'open', statusBy: null, statusInitial: null, statusBySelf: false });
    expect(view(doc, DEVICE_B).itemsById.A1.statusBySelf).toBe(false);
    expect(view(doc).deviceNames).toEqual({ [DEVICE_A]: 'amy' });
  });

  it('a seed-stamped done status names nobody', () => {
    const doc = seeded();
    const forced: CrdtDoc = {
      ...doc,
      registers: { ...doc.registers, 'item/A1/status': { v: 'done', t: SEED_STAMP } },
    };
    expect(view(forced).itemsById.A1).toMatchObject({ status: 'done', statusBy: null, statusInitial: null });
  });
});

describe('pose marks', () => {
  it('keeps a pose id that is not in any manifest and reports it in usedPoseIds', () => {
    const doc = setPoseUsed(seeded(), ctxA, 'zzzzzzzzzzzz', true).doc;
    expect(doc.registers['pose/zzzzzzzzzzzz/used'].v).toBe(true);
    expect(view(doc).usedPoseIds.has('zzzzzzzzzzzz')).toBe(true);
  });

  it('writes stamps that parse and increase', () => {
    let doc = seeded();
    doc = setPoseUsed(doc, ctxA, 'aaaaaaaaaaaa', true).doc;
    doc = setPoseUsed(doc, ctxA, 'bbbbbbbbbbbb', true).doc;
    const t1 = doc.registers['pose/aaaaaaaaaaaa/used'].t;
    const t2 = doc.registers['pose/bbbbbbbbbbbb/used'].t;
    expect(STAMP_RE.test(t1)).toBe(true);
    expect(parseStamp(t1)?.deviceId).toBe(DEVICE_A);
    expect(t2 > t1).toBe(true);
    expect(getValue(doc.registers, 'pose/aaaaaaaaaaaa/used')).toBe(true);
  });
});

describe('payload size', () => {
  it('a full-sized wedding doc (63 shots) with 30 used poses and 30 overrides serializes under 100 KB', () => {
    const sample = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../../../content/events/sample/event.json'), 'utf8'),
    ) as EventSeed;
    const extraItems = Array.from({ length: 63 - sample.items.length }, (_, idx) => ({
      id: `X${sample.items.length + idx + 1}`,
      listId: 'X',
      label: `Extra wedding shot ${idx + 1}`,
      people: 'Guest A, Guest B, Guest C',
      order: sample.items.length + idx + 1,
      examplePoseIds: [],
    }));
    const seed: EventSeed = { ...sample, items: [...sample.items, ...extraItems] };
    expect(seed.items).toHaveLength(63);
    let eventDoc = applySeed(null, seed);
    const ids = Array.from({ length: 30 }, (_, i) => `${String(i).padStart(2, '0')}abcdef0123`.slice(0, 12));
    at(1000);
    for (const item of seed.items) eventDoc = toggleDone(eventDoc, ctxA, item.id).doc; // worst case: every item touched
    for (const id of ids) eventDoc = setPoseUsed(eventDoc, ctxA, id, true).doc;
    eventDoc = setDeviceName(eventDoc, ctxA, 'Devon').doc;

    let posesDoc: CrdtDoc = { schemaVersion: 2, docId: 'poses', registers: {} };
    for (const id of ids) {
      posesDoc = setTagOverride(posesDoc, ctxA, id, {
        moment: 'couple portraits',
        looks: ['romantic', 'candid/movement'],
        cue: 'forehead touch, eyes closed, chin slightly down',
      }).doc;
    }
    const bytes = JSON.stringify(eventDoc).length + JSON.stringify(posesDoc).length;
    console.log(`payload size (event + poses docs): ${bytes} bytes (${(bytes / 1024).toFixed(1)} KB)`);
    expect(bytes).toBeLessThan(100 * 1024);
  });
});
