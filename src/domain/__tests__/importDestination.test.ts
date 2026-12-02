/** @jest-environment node */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repoRoot = join(__dirname, '..', '..', '..');
const importerPath = join(repoRoot, 'scripts', 'import-checklist.ts');

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'shotpocket-import-dest-'));
  tempDirs.push(dir);
  return dir;
}

function writeSyntheticEventSources(eventDir: string, eventId: string): void {
  mkdirSync(eventDir, { recursive: true });
  writeFileSync(
    join(eventDir, 'meta.json'),
    `${JSON.stringify({ eventId, name: 'Event A', date: '2027-07-01', seedVersion: 1 }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(
    join(eventDir, 'schedule.md'),
    [
      '# Event A Schedule',
      '',
      '## APPENDIX A: Bride-side photos',
      '',
      '**1:00** at [The Venue](#the-venue).',
      '',
      '- [ ] **A1** · Solo portraits',
      '- [ ] **A2** · Parents: Guest A, Guest B',
      '',
    ].join('\n'),
    'utf8',
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('import-checklist private destination guard', () => {
  it('refuses to write under content/events/private/ when not gitignored, and succeeds once ignored', () => {
    const root = makeTempDir();
    const gitInit = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' });
    expect(gitInit.status).toBe(0);

    const privateEventDir = join(root, 'content', 'events', 'private', 'event-a');
    const outPath = join(privateEventDir, 'event.json');
    writeSyntheticEventSources(privateEventDir, 'event-a');

    const refused = spawnSync(process.execPath, [importerPath, privateEventDir], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/not gitignored/i);
    expect(existsSync(outPath)).toBe(false);

    writeFileSync(join(root, '.gitignore'), 'content/events/private/\n', 'utf8');

    const allowed = spawnSync(process.execPath, [importerPath, privateEventDir], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(allowed.status).toBe(0);
    expect(existsSync(outPath)).toBe(true);

    const parsed = JSON.parse(readFileSync(outPath, 'utf8')) as {
      eventId: string;
      name: string;
      items: { id: string }[];
    };
    expect(parsed.eventId).toBe('event-a');
    expect(parsed.name).toBe('Event A');
    expect(parsed.items.map((item) => item.id)).toEqual(['A1', 'A2']);

    const checked = spawnSync(process.execPath, [importerPath, privateEventDir, '--check'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(checked.status).toBe(0);
  });

  it('refuses to write under content/events/private/ when outside a git repository', () => {
    const root = makeTempDir();
    const privateEventDir = join(root, 'content', 'events', 'private', 'event-a');
    const outPath = join(privateEventDir, 'event.json');
    writeSyntheticEventSources(privateEventDir, 'event-a');

    const refused = spawnSync(process.execPath, [importerPath, privateEventDir], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/not inside a git repository/i);
    expect(existsSync(outPath)).toBe(false);
  });
});
