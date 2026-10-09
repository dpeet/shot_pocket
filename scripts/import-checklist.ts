// Usage: node scripts/import-checklist.ts <checklist.md> <eventId> [extras.md] [--check]
// Writes content/events/<eventId>/event.json from the the couple markdown plus the hand-authored extras.
// Runs under node type stripping (no node_modules needed), hence the `.ts` import and `import type`.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildEvent } from '../src/domain/checklistImport.ts';
import type { EventSeed } from '../src/domain/types';

// One event in v1 and event management is a non-goal, so a fixed map beats parsing the
// all-caps markdown title (plan D9).
// seedVersion: bump by one on every content change, because phones only replace seed text written by a lower version
// (D33b); eventJsonDrift.test.ts pins each version to its seedHash, so a change without a bump fails the gate.
const EVENT_META: Record<string, { name: string; date: string; seedVersion: number }> = {
  'sample-event': { name: 'Guest', date: 'the wedding date', seedVersion: 1 },
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const [mdPath, eventId, extrasPath] = args.filter((arg) => arg !== '--check');
if (!mdPath || !eventId) {
  fail('usage: node scripts/import-checklist.ts <checklist.md> <eventId> [extras.md] [--check]');
}
const meta = EVENT_META[eventId];
if (!meta) fail(`unknown eventId ${eventId} (known: ${Object.keys(EVENT_META).join(', ')})`);

const parts = [{ md: readFileSync(mdPath, 'utf8'), source: mdPath }];
if (extrasPath) parts.push({ md: readFileSync(extrasPath, 'utf8'), source: extrasPath });

let event;
try {
  event = buildEvent(eventId, meta, parts);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

// Compact JSON of the event without seedHash or seedVersion, key order as built, so the hash is reproducible and
// names the content alone (plan D10).
const seedHash = createHash('sha256').update(JSON.stringify(event)).digest('hex');
const { schemaVersion, eventId: id, name, date, lists, items } = event;
const seed: EventSeed = { schemaVersion, eventId: id, name, date, seedVersion: meta.seedVersion, seedHash, lists, items };
const text = `${JSON.stringify(seed, null, 2)}\n`;

const outPath = fileURLToPath(new URL(`../content/events/${eventId}/event.json`, import.meta.url));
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
