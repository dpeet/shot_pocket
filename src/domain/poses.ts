// Poses document (tag overrides shared across events) plus the pose-pool projection.
import { changedKeys, getValue, writeRegisters } from './crdt';
import type { CommandResult, WriteCtx } from './crdt';
import { orderedIds } from './poseOrder';
import type { CrdtDoc, PackImage, PackManifest, RegisterValue, Tags } from './types';

export const POSES_DOC_KEY = 'poses:doc:v1';
export const POSES_DOC_ID = 'poses';
/** Moment-filter value for poses whose effective moment is null. It cannot collide with a vocab word (D14). */
export const UNTAGGED = '__untagged__';

export type TagOverride = Partial<{ moment: string; looks: string[]; cue: string | null }>;

const overrideKey = (poseId: string, field: 'moment' | 'looks' | 'cue'): string => `pose/${poseId}/${field}`;

/**
 * Writes one register per patched field. A null override register means "no override" (it falls through to tags.json),
 * and an empty-string cue means "no cue". Because the poses doc has no `deleted` register, undo of a first-time
 * override restores `null` for a key that did not exist before, which the projection ignores (D9 for this doc).
 */
export function setTagOverride(doc: CrdtDoc, ctx: WriteCtx, poseId: string, patch: TagOverride): CommandResult {
  const writes: (readonly [string, RegisterValue])[] = [];
  if (patch.moment !== undefined) writes.push([overrideKey(poseId, 'moment'), patch.moment]);
  if (patch.looks !== undefined) writes.push([overrideKey(poseId, 'looks'), patch.looks]);
  if (patch.cue !== undefined) writes.push([overrideKey(poseId, 'cue'), patch.cue]);
  const result = writeRegisters(doc, ctx, 'poses', writes);
  if (result.undo === null) return result;
  const restore = changedKeys(doc.registers, result.doc.registers).map(
    (key) => [key, getValue(doc.registers, key) ?? null] as const,
  );
  return { doc: result.doc, undo: { doc: 'poses', restore } };
}

export type EffectiveTag = {
  moment: string | null;
  looks: string[];
  cue: string | null;
  peopleCount: number | null;
  overridden: boolean;
};

/** Per field: override register ?? tags.json ?? empty. */
export function effectiveTag(poseId: string, tags: Tags, posesDoc: CrdtDoc): EffectiveTag {
  const entry = Object.prototype.hasOwnProperty.call(tags.tags, poseId) ? tags.tags[poseId] : undefined;
  const momentOverride = getValue(posesDoc.registers, overrideKey(poseId, 'moment'));
  const looksOverride = getValue(posesDoc.registers, overrideKey(poseId, 'looks'));
  const cueOverride = getValue(posesDoc.registers, overrideKey(poseId, 'cue'));
  const hasMoment = typeof momentOverride === 'string';
  const hasLooks = Array.isArray(looksOverride);
  const hasCue = typeof cueOverride === 'string';
  return {
    moment: hasMoment ? momentOverride : (entry?.moment ?? null),
    looks: hasLooks ? looksOverride : (entry?.looks ?? []),
    cue: hasCue ? cueOverride || null : (entry?.cue ?? null),
    peopleCount: entry?.peopleCount ?? null,
    overridden: hasMoment || hasLooks || hasCue,
  };
}

export type PoseFilter = { moment: string | null; look: string | null; hideUsed: boolean };
export type PoseView = { id: string; image: PackImage; tag: EffectiveTag; used: boolean };
export type PosesView = {
  poses: PoseView[];
  total: number;
  unusedTotal: number;
  hasUntagged: boolean;
  moments: string[];
  looks: string[];
};

export function projectPoses(
  manifest: PackManifest,
  tags: Tags,
  posesDoc: CrdtDoc,
  usedPoseIds: ReadonlySet<string>,
  filter: PoseFilter,
  shuffleSeed: number,
  /** This phone's stored pose order (ids); `[]` means manifest order. Applied before the filter and the shuffle. */
  order: readonly string[],
): PosesView {
  const imageById = new Map(manifest.images.map((image) => [image.id, image]));
  const orderedImages = orderedIds(manifest.images.map((image) => image.id), order).flatMap((id) => imageById.get(id) ?? []);
  const all: PoseView[] = orderedImages.map((image) => ({
    id: image.id,
    image,
    tag: effectiveTag(image.id, tags, posesDoc),
    used: usedPoseIds.has(image.id),
  }));
  const matches = (pose: PoseView): boolean => {
    if (filter.moment === UNTAGGED) {
      if (pose.tag.moment !== null) return false;
    } else if (filter.moment !== null && pose.tag.moment !== filter.moment) {
      return false;
    }
    if (filter.look !== null && !pose.tag.looks.includes(filter.look)) return false;
    return !(filter.hideUsed && pose.used);
  };
  const filtered = all.filter(matches);
  return {
    poses: shuffleSeed === 0 ? filtered : seededShuffle(filtered, shuffleSeed),
    total: all.length,
    unusedTotal: all.filter((pose) => !pose.used).length,
    hasUntagged: all.some((pose) => pose.tag.moment === null),
    moments: tags.vocab.moments,
    looks: tags.vocab.looks,
  };
}

/** mulberry32: a tiny 32-bit PRNG, deterministic per seed. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** D13: Fisher-Yates over mulberry32. Seed 0 means "not shuffled" and returns a copy in input order. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  if (seed === 0) return result;
  const random = mulberry32(seed);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
