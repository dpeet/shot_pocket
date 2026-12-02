// Usage: node scripts/import-checklist.ts <eventDir> [--check]
// Writes <eventDir>/event.json from the metadata and markdown sources in <eventDir>.
// Runs under node type stripping (no node_modules needed), hence the `.ts` import and `import type`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildEvent } from '../src/domain/checklistImport.ts';
import type { EventSeed } from '../src/domain/types';

type EventMeta = {
  eventId: string;
  name: string;
  date: string;
  seedVersion: number;
  sources?: string[];
};

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const META_FILES = ['meta.json', 'event.meta.json'] as const;
const EVENT_ID_PATTERN = /^[a-z0-9-]{1,64}$/;
const USAGE = 'usage: node scripts/import-checklist.ts <eventDir> [--check]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseMeta(raw: unknown, source: string, dirName: string): EventMeta {
  if (!isObject(raw)) fail(`${source}: expected a JSON object`);
  const eventId = raw.eventId === undefined ? dirName : raw.eventId;
  if (typeof eventId !== 'string' || eventId.trim() === '') fail(`${source}: eventId must be a non-empty string`);
  if (!EVENT_ID_PATTERN.test(eventId)) {
    fail(`${source}: eventId ${JSON.stringify(eventId)} must match ^[a-z0-9-]{1,64}$`);
  }
  if (eventId !== dirName) {
    fail(`${source}: eventId ${JSON.stringify(eventId)} must match directory name ${JSON.stringify(dirName)}`);
  }
  if (typeof raw.name !== 'string' || raw.name.trim() === '') fail(`${source}: name must be a non-empty string`);
  if (typeof raw.date !== 'string' || raw.date.trim() === '') fail(`${source}: date must be a non-empty string`);
  if (typeof raw.seedVersion !== 'number' || !Number.isSafeInteger(raw.seedVersion) || raw.seedVersion < 0) {
    fail(`${source}: seedVersion must be a non-negative integer`);
  }
  let sources: string[] | undefined;
  if (raw.sources !== undefined) {
    if (!Array.isArray(raw.sources) || raw.sources.some((s) => typeof s !== 'string' || s.trim() === '')) {
      fail(`${source}: sources must be an array of non-empty paths`);
    }
    sources = raw.sources as string[];
  }
  return {
    eventId,
    name: raw.name,
    date: raw.date,
    seedVersion: raw.seedVersion,
    sources,
  };
}

function loadMetaFromDir(eventDir: string, fallbackEventId: string): EventMeta {
  for (const filename of META_FILES) {
    const candidate = join(eventDir, filename);
    if (existsSync(candidate)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(candidate, 'utf8'));
      } catch (error) {
        fail(`${candidate}: invalid JSON (${error instanceof Error ? error.message : String(error)})`);
      }
      return parseMeta(parsed, candidate, fallbackEventId);
    }
  }
  fail(`missing metadata file in ${eventDir} (expected ${META_FILES.join(' or ')})`);
}

function discoverMarkdownSources(eventDir: string): string[] {
  const entries = readdirSync(eventDir)
    .filter((name) => name.endsWith('.md'))
    .sort((a, b) => {
      if (a === 'extras.md' && b !== 'extras.md') return 1;
      if (b === 'extras.md' && a !== 'extras.md') return -1;
      return a.localeCompare(b);
    });
  if (entries.length === 0) fail(`no markdown sources found in ${eventDir}`);
  return entries.map((name) => join(eventDir, name));
}

function findGitRoot(startDir: string): string | null {
  const result = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: startDir, encoding: 'utf8' });
  if (result.status !== 0) return null;
  const root = result.stdout.trim();
  return root === '' ? null : root;
}

function isUnderDir(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

function isUnderSubdirOfAnyBase(targetPath: string, bases: string[], subdir: string[]): boolean {
  for (const base of bases) {
    if (isUnderDir(join(base, ...subdir), targetPath)) return true;
    if (existsSync(base)) {
      if (isUnderDir(join(realpathSync(base), ...subdir), targetPath)) return true;
    }
  }
  return false;
}

function realpathOfPath(targetPath: string): string {
  const abs = resolve(targetPath);
  const missingParts: string[] = [];
  let cursor = abs;
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return abs;
    missingParts.unshift(basename(cursor));
    cursor = parent;
  }
  return join(realpathSync(cursor), ...missingParts);
}

function resolveRealOutPath(realEventDir: string, outPath: string): string {
  try {
    return realpathSync(outPath);
  } catch {
    return join(realEventDir, 'event.json');
  }
}

function isSameDirOfAnyBase(targetPath: string, bases: string[], subdir: string[]): boolean {
  for (const base of bases) {
    if (relative(join(base, ...subdir), targetPath) === '') return true;
    if (existsSync(base) && relative(join(realpathSync(base), ...subdir), targetPath) === '') return true;
  }
  return false;
}

function assertEventDirAllowed(rawArg: string, eventDir: string): string {
  const roots = [REPO_ROOT, process.cwd()];
  const literalCanonicalParent = join(realpathOfPath(dirname(eventDir)), basename(eventDir));
  if (
    isSameDirOfAnyBase(eventDir, roots, ['content', 'events', 'private']) ||
    isSameDirOfAnyBase(literalCanonicalParent, roots, ['content', 'events', 'private'])
  ) {
    fail(`event directory cannot be content/events/private itself; use a subdirectory under content/events/private/: ${rawArg}`);
  }
  if (
    !isUnderSubdirOfAnyBase(eventDir, roots, ['content', 'events']) &&
    !isUnderSubdirOfAnyBase(literalCanonicalParent, roots, ['content', 'events'])
  ) {
    fail(`event directory must be under content/events/: ${rawArg}`);
  }
  if (!existsSync(eventDir) || !statSync(eventDir).isDirectory()) {
    fail(`event directory not found: ${rawArg}`);
  }
  const realEventDir = realpathSync(eventDir);
  if (isSameDirOfAnyBase(realEventDir, roots, ['content', 'events', 'private'])) {
    fail(`event directory resolves to content/events/private itself; use a subdirectory under content/events/private/: ${rawArg}`);
  }
  if (!isUnderSubdirOfAnyBase(realEventDir, roots, ['content', 'events'])) {
    fail(`event directory resolves outside content/events/: ${rawArg}`);
  }
  return realEventDir;
}

function assertPrivateDestinationIgnored(eventDir: string, realEventDir: string, outPath: string): void {
  const gitRoot = findGitRoot(realEventDir) ?? findGitRoot(eventDir);
  const bases = [REPO_ROOT, process.cwd(), ...(gitRoot !== null ? [gitRoot] : [])];
  const literalCanonicalParent = join(realpathOfPath(dirname(eventDir)), basename(eventDir));
  const isPrivate =
    isUnderSubdirOfAnyBase(eventDir, bases, ['content', 'events', 'private']) ||
    isUnderSubdirOfAnyBase(literalCanonicalParent, bases, ['content', 'events', 'private']) ||
    isUnderSubdirOfAnyBase(realEventDir, bases, ['content', 'events', 'private']);
  if (!isPrivate) return;
  if (gitRoot === null) {
    fail(`refusing to write ${outPath}: destination under content/events/private/ is not inside a git repository`);
  }
  const realOutPath = resolveRealOutPath(realEventDir, outPath);
  const result = spawnSync('git', ['check-ignore', '-q', realOutPath], {
    cwd: realpathSync(gitRoot),
    stdio: 'ignore',
  });
  if (result.status !== 0) {
    fail(`refusing to write ${outPath}: destination under content/events/private/ is not gitignored`);
  }
}

const args = process.argv.slice(2);
let check = false;
const positional: string[] = [];
for (const arg of args) {
  if (arg === '--check') check = true;
  else if (arg.startsWith('-')) fail(USAGE);
  else positional.push(arg);
}

if (positional.length !== 1) fail(USAGE);

const eventDir = resolve(positional[0]);
const realEventDir = assertEventDirAllowed(positional[0], eventDir);
const outPath = join(eventDir, 'event.json');
assertPrivateDestinationIgnored(eventDir, realEventDir, outPath);

const meta = loadMetaFromDir(eventDir, basename(eventDir));
const sourcePaths =
  meta.sources !== undefined
    ? meta.sources.map((src) => resolve(eventDir, src))
    : discoverMarkdownSources(eventDir);

const parts = sourcePaths.map((srcPath) => ({
  md: readFileSync(srcPath, 'utf8'),
  source: srcPath,
}));

let event;
try {
  event = buildEvent(meta.eventId, { name: meta.name, date: meta.date }, parts);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

// Compact JSON of the event without seedHash or seedVersion, key order as built, so the hash is reproducible and
// names the content alone (plan D10).
const seedHash = createHash('sha256').update(JSON.stringify(event)).digest('hex');
const { schemaVersion, eventId: id, name, date, lists, items } = event;
const seed: EventSeed = { schemaVersion, eventId: id, name, date, seedVersion: meta.seedVersion, seedHash, lists, items };
const text = `${JSON.stringify(seed, null, 2)}\n`;

if (check) {
  let existing = '';
  try {
    existing = readFileSync(outPath, 'utf8');
  } catch {
    // a missing file counts as stale
  }
  if (existing !== text) fail('event.json is stale');
} else {
  writeFileSync(outPath, text);
}

const counts = lists.map((list) => `${list.id} ${items.filter((item) => item.listId === list.id).length}`);
console.log(`${counts.join(' · ')} · total ${items.length}`);
