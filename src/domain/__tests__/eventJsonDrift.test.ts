/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..', '..');

// Proves the committed event.json equals what the importer generates from the current sources,
// so the seedHash is reproducible and the JSON was never hand-edited.
it('event.json matches the checklist sources (import-checklist --check)', () => {
  expect(() =>
    execFileSync(
      process.execPath,
      [
        'scripts/import-checklist.ts',
        'docs/reference/the couple Wedding Schedule and Shots.md',
        'sample-event',
        'content/events/sample-event/extras.md',
        '--check',
      ],
      { cwd: repoRoot, stdio: 'pipe' },
    ),
  ).not.toThrow();
});

// D33b: each seedVersion names exactly one content hash, so changed content with an unbumped seedVersion fails here
// (two builds with the same version but different text would tie in LWW). On a content change: bump seedVersion in
// scripts/import-checklist.ts, rerun the importer, and add the new version → seedHash pair below.
const SEED_HASH_BY_VERSION: Record<number, string> = {
  // 0: 7afbed03024a61f668104b2419d0cefabecc4a8b7550ecd434b5b6498bbf8319 (1.0.0, stamped with the old zero stamp)
  1: '170b06e9d2e552c757263646ab831a73e79de1348ae62cad1c7afbac5c8422c2', // 1.0.1 schedule (D32a)
};

it('event.json seedVersion is pinned to its seedHash, so content cannot change without a version bump', () => {
  const event = JSON.parse(readFileSync(join(repoRoot, 'content/events/sample-event/event.json'), 'utf8')) as {
    seedVersion: number;
    seedHash: string;
  };
  expect(Number.isSafeInteger(event.seedVersion)).toBe(true);
  expect(event.seedVersion).toBe(Math.max(...Object.keys(SEED_HASH_BY_VERSION).map(Number)));
  expect(event.seedHash).toBe(SEED_HASH_BY_VERSION[event.seedVersion]);
});
