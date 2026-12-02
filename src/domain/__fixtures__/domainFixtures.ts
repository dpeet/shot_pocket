// Shared test fixtures for the domain, storage and pack tests. Lives outside `__tests__` on purpose, because
// jest-expo runs every file under `__tests__` as a test suite. Imports only hlc.ts and types, so it works before
// the rest of the domain exists.
import { createHlc } from '../hlc';
import type { WriteCtx } from '../crdt';
import type { EventSeed, PackManifest, Tags } from '../types';

export const DEVICE_A = 'd-aaaa';
export const DEVICE_B = 'd-bbbb';

/** Tiny event: lists A and B, five items (A1-A3, B1-B2), B1 has a null `people`. */
export const tinySeed: EventSeed = {
  schemaVersion: 1,
  eventId: 'test-event',
  name: 'Test Wedding',
  date: '2027-06-12',
  seedVersion: 1,
  seedHash: 'seedhash-v1',
  lists: [
    { id: 'A', title: 'Bride-side photos', when: '1:00', where: 'Lodge', note: null, order: 1 },
    { id: 'B', title: 'Groom-side photos', when: '2:00', where: 'Lodge', note: 'Quick one', order: 2 },
  ],
  items: [
    { id: 'A1', listId: 'A', label: 'Mom', people: 'Guest A', order: 1, examplePoseIds: [] },
    { id: 'A2', listId: 'A', label: 'Dad', people: 'Guest B', order: 2, examplePoseIds: ['aaaaaaaaaaaa'] },
    { id: 'A3', listId: 'A', label: 'Grandparents', people: 'Guest C and Guest D', order: 3, examplePoseIds: [] },
    { id: 'B1', listId: 'B', label: 'Groomsmen', people: null, order: 1, examplePoseIds: [] },
    { id: 'B2', listId: 'B', label: 'Siblings', people: 'Sam, Alex', order: 2, examplePoseIds: [] },
  ],
};

export const TINY_POSE_IDS = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc', 'dddddddddddd'] as const;

/** Four images; `dddddddddddd` has no tag entry in `tinyTags`. */
export const tinyManifest: PackManifest = {
  schemaVersion: 1,
  packId: 'test-pack',
  builtAt: '2026-10-07T00:00:00Z',
  images: TINY_POSE_IDS.map((id) => ({
    id,
    sourceName: `${id}.jpg`,
    full: `img/${id}.webp`,
    thumb: `thumb/${id}.webp`,
    width: 1600,
    height: 1200,
    thumbWidth: 400,
    thumbHeight: 300,
  })),
};

/** Three tagged ids (`bbbbbbbbbbbb` is `source: "manual"`); `dddddddddddd` is untagged. */
export const tinyTags: Tags = {
  schemaVersion: 1,
  vocab: {
    moments: [
      'getting ready',
      'details',
      'first look',
      'ceremony',
      'family formals',
      'wedding party',
      'couple portraits',
      'reception',
    ],
    looks: ['romantic', 'candid/movement', 'playful', 'editorial', 'classic'],
  },
  tags: {
    aaaaaaaaaaaa: {
      moment: 'couple portraits',
      looks: ['romantic', 'classic'],
      peopleCount: 2,
      cue: 'forehead touch, eyes closed',
      source: 'ai',
      model: 'test-model',
      taggedAt: '2026-10-07T00:00:00Z',
    },
    bbbbbbbbbbbb: { moment: 'details', looks: ['editorial'], peopleCount: 0, source: 'manual' },
    cccccccccccc: {
      moment: 'ceremony',
      looks: [],
      peopleCount: 3,
      cue: 'walk slowly toward the camera',
      source: 'ai',
    },
  },
};

/** A clock that always returns `start`. */
export function fixedClock(start: number): () => number {
  return () => start;
}

/**
 * A clock that returns `seq[0]`, `seq[1]`, ... one value per call (so a sequence may go backwards).
 * Once the sequence is used up, it keeps going by +1 ms from the last value, so it never throws mid-test.
 */
export function steppingClock(seq: readonly number[]): () => number {
  let index = 0;
  let extra = 0;
  return () => {
    if (index < seq.length) return seq[index++];
    extra += 1;
    return (seq.length > 0 ? seq[seq.length - 1] : 0) + extra;
  };
}

/** A write context for one device: a real HLC over the given clock, `stamp` = `hlc.now`. */
export function makeCtx(deviceId: string, clock: () => number = fixedClock(1_791_000_000_000)): WriteCtx {
  const hlc = createHlc(deviceId, clock);
  return { deviceId, stamp: () => hlc.now() };
}
