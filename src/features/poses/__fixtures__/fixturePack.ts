// Stand-in for src/pack in screen tests: `jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'))`.
// Lives outside `__tests__` on purpose, because jest-expo runs every file under `__tests__` as a test suite.
// Builds the LoadedPack literal instead of calling loadPack, because importing src/pack here would resolve to the mock itself.
import { TINY_POSE_IDS, tinyManifest, tinySeed, tinyTags } from '../../../domain/__fixtures__/domainFixtures';
import type { EventSeed } from '../../../domain/types';
import type { LoadedPack, PackImageSources } from '../../../pack';

const images: PackImageSources = Object.fromEntries(TINY_POSE_IDS.map((id) => [id, { full: 1, thumb: 2 }]));

export const pack: LoadedPack = { manifest: tinyManifest, tags: tinyTags, images, problems: [] };
export const events: Record<string, EventSeed> = { [tinySeed.eventId]: tinySeed };

export function getEventSeed(eventId: string): EventSeed {
  if (!Object.hasOwn(events, eventId)) throw new Error(`unknown event id: ${eventId}`);
  return events[eventId];
}
