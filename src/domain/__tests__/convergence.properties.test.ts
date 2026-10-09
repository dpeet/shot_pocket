import * as fc from 'fast-check';
import { applyUndo, maxStamp, mergeIntoDoc } from '../crdt';
import type { CommandResult, Undo, WriteCtx } from '../crdt';
import {
  addItem,
  addList,
  applySeed,
  clearUsedPoses,
  deleteItem,
  deleteList,
  editItem,
  editList,
  moveItem,
  projectEvent,
  resetChecklist,
  setDeviceName,
  setPoseUsed,
  setStatus,
  toggleDone,
} from '../eventDoc';
import { createHlc } from '../hlc';
import type { Hlc } from '../hlc';
import { POSES_DOC_ID, projectPoses, setTagOverride } from '../poses';
import { DEVICE_A, DEVICE_B, TINY_POSE_IDS, steppingClock, tinyManifest, tinySeed, tinyTags } from '../__fixtures__/domainFixtures';
import type { CrdtDoc, ItemStatus, RegisterMap } from '../types';

const BASE = 1_791_000_000_000;
const KINDS = [
  'setStatus',
  'toggleDone',
  'addItem',
  'editItem',
  'deleteItem',
  'moveItem',
  'setPoseUsed',
  'clearUsedPoses',
  'resetChecklist',
  'applyUndo',
  'setTagOverride',
  'addList',
  'editList',
  'deleteList',
  'setDeviceName',
  'sync',
] as const;

type Command = { replica: 0 | 1; kind: (typeof KINDS)[number]; a: number; b: number; c: number; flag: boolean };

const commandArb: fc.Arbitrary<Command> = fc.record({
  replica: fc.constantFrom<0 | 1>(0, 1),
  kind: fc.constantFrom(...KINDS),
  a: fc.nat(1000),
  b: fc.nat(1000),
  c: fc.nat(1000),
  flag: fc.boolean(),
});

// Clock deltas can be negative, so each replica's wall clock jumps backwards now and then.
const clockArb: fc.Arbitrary<number[]> = fc.array(fc.integer({ min: -3000, max: 5000 }), { minLength: 1, maxLength: 150 });

type Replica = { deviceId: string; hlc: Hlc; ctx: WriteCtx; event: CrdtDoc; poses: CrdtDoc; undos: Undo[] };

function makeReplica(deviceId: string, deltas: number[]): Replica {
  let wall = BASE;
  const hlc = createHlc(
    deviceId,
    steppingClock(
      deltas.map((delta) => {
        wall += delta;
        return wall;
      }),
    ),
  );
  return {
    deviceId,
    hlc,
    ctx: { deviceId, stamp: () => hlc.now() },
    event: applySeed(null, tinySeed),
    poses: { schemaVersion: 2, docId: POSES_DOC_ID, registers: {} },
    undos: [],
  };
}

const pick = <T>(items: readonly T[], n: number): T => items[n % items.length];
const STATUSES: ItemStatus[] = ['open', 'done', 'later'];

/** A deterministic subset of a register map (a partial sync): keeps key i when (i * 7 + salt) % 4 < 3. */
function subset(registers: RegisterMap, salt: number): RegisterMap {
  const out: RegisterMap = {};
  Object.keys(registers)
    .sort()
    .forEach((key, i) => {
      if ((i * 7 + salt) % 4 < 3) out[key] = registers[key];
    });
  return out;
}

function runCommands(commands: Command[], clockA: number[], clockB: number[]): [Replica, Replica] {
  const replicas: [Replica, Replica] = [makeReplica(DEVICE_A, clockA), makeReplica(DEVICE_B, clockB)];
  const itemIds = tinySeed.items.map((item) => item.id);
  const listIds = tinySeed.lists.map((list) => list.id);

  for (const cmd of commands) {
    const me = replicas[cmd.replica];
    const other = replicas[cmd.replica === 0 ? 1 : 0];
    const { ctx } = me;
    const itemId = pick(itemIds, cmd.a);
    const apply = (result: CommandResult, kind: 'event' | 'poses' = 'event'): void => {
      if (kind === 'event') me.event = result.doc;
      else me.poses = result.doc;
      if (result.undo) me.undos.push(result.undo);
    };

    switch (cmd.kind) {
      case 'setStatus':
        apply(setStatus(me.event, ctx, itemId, pick(STATUSES, cmd.b)));
        break;
      case 'toggleDone':
        apply(toggleDone(me.event, ctx, itemId));
        break;
      case 'addItem': {
        const added = addItem(me.event, ctx, {
          listId: pick(listIds, cmd.b),
          label: pick(['x', 'y'], cmd.c),
          afterItemId: cmd.flag ? pick(itemIds, cmd.c) : null,
        });
        itemIds.push(added.itemId);
        apply(added);
        break;
      }
      case 'editItem': {
        const patches = [
          { label: pick(['p', 'q'], cmd.c) },
          { people: cmd.c % 2 === 0 ? null : 'z' },
          { listId: pick(listIds, cmd.c) },
          { examplePoseIds: cmd.c % 2 === 0 ? [] : [pick(TINY_POSE_IDS, cmd.c)] },
        ];
        apply(editItem(me.event, ctx, itemId, pick(patches, cmd.b)));
        break;
      }
      case 'deleteItem':
        apply(deleteItem(me.event, ctx, itemId));
        break;
      case 'moveItem':
        apply(moveItem(me.event, ctx, itemId, cmd.b % 6));
        break;
      case 'setPoseUsed':
        apply(setPoseUsed(me.event, ctx, pick(TINY_POSE_IDS, cmd.a), cmd.flag));
        break;
      case 'clearUsedPoses':
        apply(clearUsedPoses(me.event, ctx));
        break;
      case 'resetChecklist':
        apply(resetChecklist(me.event, ctx, tinySeed));
        break;
      case 'applyUndo': {
        if (me.undos.length === 0) break;
        const undo = pick(me.undos, cmd.a);
        apply(applyUndo(undo.doc === 'event' ? me.event : me.poses, ctx, undo), undo.doc);
        break;
      }
      case 'setTagOverride': {
        const patches = [
          { moment: pick(tinyTags.vocab.moments, cmd.c) },
          { looks: cmd.c % 2 === 0 ? [] : [pick(tinyTags.vocab.looks, cmd.c)] },
          { cue: cmd.c % 3 === 0 ? null : pick(['a', 'b'], cmd.c) },
        ];
        apply(setTagOverride(me.poses, ctx, pick(TINY_POSE_IDS, cmd.a), pick(patches, cmd.b)), 'poses');
        break;
      }
      case 'addList': {
        const added = addList(me.event, ctx, { title: pick(['T1', 'T2'], cmd.c) });
        listIds.push(added.listId);
        apply(added);
        break;
      }
      case 'editList':
        apply(editList(me.event, ctx, pick(listIds, cmd.a), { note: pick(['n1', 'n2', null], cmd.c) }));
        break;
      case 'deleteList':
        apply(deleteList(me.event, ctx, pick(listIds, cmd.a)));
        break;
      case 'setDeviceName':
        apply(setDeviceName(me.event, ctx, pick(['amy', 'ben'], cmd.c)));
        break;
      case 'sync': {
        // One-way partial sync me -> other, with the receiving phone's clock advancing like the real store does.
        const events = subset(me.event.registers, cmd.b);
        const poses = subset(me.poses.registers, cmd.c);
        other.event = mergeIntoDoc(other.event, events);
        other.poses = mergeIntoDoc(other.poses, poses);
        other.hlc.receive(maxStamp(events));
        other.hlc.receive(maxStamp(poses));
        break;
      }
    }
  }
  return replicas;
}

describe('two-replica convergence', () => {
  it('converges to equal registers and equal projections in either exchange order (200 runs)', () => {
    fc.assert(
      fc.property(fc.array(commandArb, { maxLength: 30 }), clockArb, clockArb, (commands, clockA, clockB) => {
        const [a, b] = runCommands(commands, clockA, clockB);

        // Order 1: A -> B, then B -> A.
        const b1 = { event: mergeIntoDoc(b.event, a.event.registers), poses: mergeIntoDoc(b.poses, a.poses.registers) };
        const a1 = { event: mergeIntoDoc(a.event, b1.event.registers), poses: mergeIntoDoc(a.poses, b1.poses.registers) };
        // Order 2: B -> A, then A -> B.
        const a2 = { event: mergeIntoDoc(a.event, b.event.registers), poses: mergeIntoDoc(a.poses, b.poses.registers) };
        const b2 = { event: mergeIntoDoc(b.event, a2.event.registers), poses: mergeIntoDoc(b.poses, a2.poses.registers) };

        for (const other of [b1, a2, b2]) {
          expect(other.event.registers).toEqual(a1.event.registers);
          expect(other.poses.registers).toEqual(a1.poses.registers);
        }

        const viewA = projectEvent(a1.event, DEVICE_A);
        expect(projectEvent(b1.event, DEVICE_A)).toEqual(viewA);
        expect(projectEvent(b2.event, DEVICE_A)).toEqual(viewA);
        const posesFilter = { moment: null, look: null, hideUsed: false };
        const posesA = projectPoses(tinyManifest, tinyTags, a1.poses, viewA.usedPoseIds, posesFilter, 0, []);
        expect(projectPoses(tinyManifest, tinyTags, b2.poses, projectEvent(b2.event, DEVICE_A).usedPoseIds, posesFilter, 0, [])).toEqual(posesA);
      }),
      { numRuns: 200 },
    );
  });
});
