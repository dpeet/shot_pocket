// Typed loader for the bundled pose pack and the bundled event seed.
// Metro only bundles pack images reachable from a route, and this module is what pulls pack/images.ts in (S3).
import type { EventSeed, PackManifest, Tags } from '../domain/types';
import eventJnJson from '../../content/events/sample-event/event.json';
import manifestJson from '../../pack/manifest.json';
import tagsJson from '../../pack/tags.json';
import { packImages } from '../../pack/images';

export type PackImageSources = Record<string, { full: number; thumb: number }>;
export type LoadedPack = { manifest: PackManifest; tags: Tags; images: PackImageSources; problems: string[] };

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Pure: throws on a bad schema, and drops manifest images that have no bundled file (one problem each). */
export function loadPack(manifest: unknown, tags: unknown, images: PackImageSources): LoadedPack {
  if (!isObject(manifest) || manifest.schemaVersion !== 1 || !Array.isArray(manifest.images)) {
    throw new Error('pack/manifest.json: expected schemaVersion 1 with an images array');
  }
  if (!isObject(tags) || tags.schemaVersion !== 1 || !isObject(tags.vocab) || !isObject(tags.tags)) {
    throw new Error('pack/tags.json: expected schemaVersion 1 with vocab and tags objects');
  }
  const typedManifest = manifest as unknown as PackManifest;
  const problems: string[] = [];
  const kept = typedManifest.images.filter((image) => {
    if (Object.hasOwn(images, image.id)) return true;
    problems.push(`manifest image ${image.id} (${image.sourceName}) has no bundled file in pack/images.ts; dropped`);
    return false;
  });
  return {
    manifest: { ...typedManifest, images: kept },
    tags: tags as unknown as Tags,
    images,
    problems,
  };
}

export const pack: LoadedPack = loadPack(manifestJson, tagsJson, packImages);
for (const problem of pack.problems) console.warn(`pack: ${problem}`);

// One event in v1; a second event would be one more import here.
const jnSeed = eventJnJson as unknown as EventSeed;
export const events: Record<string, EventSeed> = { [jnSeed.eventId]: jnSeed };

export function getEventSeed(eventId: string): EventSeed {
  if (!Object.hasOwn(events, eventId)) throw new Error(`unknown event id: ${eventId}`);
  return events[eventId];
}
