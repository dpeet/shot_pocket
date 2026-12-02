import sampleEventJson from '../../../content/events/sample/event.json';
import { packImages } from '../../../pack/images';
import { TINY_POSE_IDS, tinyManifest, tinyTags } from '../../domain/__fixtures__/domainFixtures';
import type { EventSeed } from '../../domain/types';
import { ACTIVE_EVENT_ID, activeEventSeed, getEventSeed, loadPack, pack } from '../index';

const sampleSeed = sampleEventJson as unknown as EventSeed;

const manifest = tinyManifest;
const tags = tinyTags;
const [idA, idB, idC, idD] = TINY_POSE_IDS;
const sources = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { full: 1, thumb: 2 }]));
const all = sources(idA, idB, idC, idD);

describe('loadPack', () => {
  it('loads a complete pack with no problems', () => {
    const loaded = loadPack(manifest, tags, all);
    expect(loaded.manifest.images.map((i) => i.id)).toEqual([...TINY_POSE_IDS]);
    expect(loaded.tags).toBe(tags);
    expect(loaded.problems).toEqual([]);
  });

  it('drops a manifest id missing from images with one problem', () => {
    const loaded = loadPack(manifest, tags, sources(idA, idC, idD));
    expect(loaded.manifest.images.map((i) => i.id)).toEqual([idA, idC, idD]);
    expect(loaded.problems).toHaveLength(1);
    expect(loaded.problems[0]).toContain(idB);
  });

  it('throws on a wrong schemaVersion in either file', () => {
    expect(() => loadPack({ ...manifest, schemaVersion: 2 }, tags, all)).toThrow(/manifest/);
    expect(() => loadPack(manifest, { ...tags, schemaVersion: 2 }, all)).toThrow(/tags/);
    expect(() => loadPack(null, tags, all)).toThrow(/manifest/);
  });

  it('allows empty tags.tags', () => {
    const loaded = loadPack(manifest, { ...tags, tags: {} }, all);
    expect(loaded.tags.tags).toEqual({});
    expect(loaded.problems).toEqual([]);
  });
});

describe('the bundled pack', () => {
  it('bundles every manifest image with full and thumb sources', () => {
    expect(pack.problems).toEqual([]);
    expect(Array.isArray(pack.manifest.images)).toBe(true);
    if (Object.keys(packImages).length > 0) {
      expect(pack.manifest.images.length).toBeGreaterThan(0);
    }
    for (const { id } of pack.manifest.images) {
      // Under jest-expo a required asset resolves to { testUri } (S3).
      const entry = pack.images[id] as unknown as { full: { testUri: string }; thumb: { testUri: string } };
      expect(entry.full.testUri).toMatch(new RegExp(`img/${id}\\.webp$`));
      expect(entry.thumb.testUri).toMatch(new RegExp(`thumb/${id}\\.webp$`));
    }
  });

  it('carries the 8 spec moments', () => {
    expect(pack.tags.vocab.moments).toEqual([
      'getting ready',
      'details',
      'first look',
      'ceremony',
      'family formals',
      'wedding party',
      'couple portraits',
      'reception',
    ]);
  });

  it('returns the active event seed and throws on an unknown event id', () => {
    expect(getEventSeed(ACTIVE_EVENT_ID)).toBe(activeEventSeed);
    expect(getEventSeed(ACTIVE_EVENT_ID).items.length).toBeGreaterThan(0);
    expect(() => getEventSeed('nope')).toThrow(/unknown event/);
  });

  it('ships a valid sample event seed regardless of which event is selected', () => {
    expect(sampleSeed.eventId).toBe('sample');
    expect(sampleSeed.lists.map((list) => list.id)).toEqual(['A', 'B', 'C', 'X']);
    expect(sampleSeed.items).toHaveLength(25);
  });
});
