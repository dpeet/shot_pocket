/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..', '..');

// Proves the committed sample event.json equals what the importer generates from its sources,
// so the seedHash is reproducible and the JSON was never hand-edited.
it('sample event.json matches its checklist sources (import-checklist --check)', () => {
  expect(() =>
    execFileSync(
      process.execPath,
      ['scripts/import-checklist.ts', 'content/events/sample', '--check'],
      { cwd: repoRoot, stdio: 'pipe' },
    ),
  ).not.toThrow();
});

// D33b: each seedVersion names exactly one content hash, so changed content with an unbumped seedVersion fails here
// (two builds with the same version but different text would tie in LWW). On a content change: bump seedVersion in
// meta.json, rerun the importer, and add the new version → seedHash pair below.
const SEED_HASH_BY_VERSION: Record<number, string> = {
  1: 'fe7f2c7d45a6f81db66a726dc56c650a5e90bfce0ca16f4054a755ab62eccd84',
  2: 'f267751139c0ce9f0af6437525734af3b1595887a970936158ca4c24352ab7a7',
};

it('sample event.json seedVersion is pinned to its seedHash, so content cannot change without a version bump', () => {
  const event = JSON.parse(readFileSync(join(repoRoot, 'content/events/sample/event.json'), 'utf8')) as {
    seedVersion: number;
    seedHash: string;
  };
  expect(Number.isSafeInteger(event.seedVersion)).toBe(true);
  expect(event.seedVersion).toBe(Math.max(...Object.keys(SEED_HASH_BY_VERSION).map(Number)));
  expect(event.seedHash).toBe(SEED_HASH_BY_VERSION[event.seedVersion]);
});
