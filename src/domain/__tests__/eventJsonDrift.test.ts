/** @jest-environment node */
import { execFileSync } from 'node:child_process';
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
