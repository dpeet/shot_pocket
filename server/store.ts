// Relay storage: one JSON file per doc under the data dir (`events/<eventId>.json`, `poses.json`).
// Synchronous node:fs on purpose (D19): Bun runs handlers on one thread, so a read-merge-write with no await inside it
// cannot interleave with another PUT and needs no lock. handler.ts must therefore read only after the body is in hand.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { validateDoc } from '../src/domain/crdt.ts';
import type { CrdtDoc } from '../src/domain/types.ts';
import type { Store } from './handler.ts';

export function createFileStore(dataDir: string): Store {
  const pathFor = (name: string): string => join(dataDir, `${name}.json`);
  return {
    read(name) {
      const path = pathFor(name);
      let text: string;
      try {
        text = readFileSync(path, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
      }
      try {
        const parsed: unknown = JSON.parse(text);
        if (validateDoc(parsed)) return parsed;
        throw new Error('not a valid CrdtDoc');
      } catch (error) {
        // Move the bad file aside and start the doc empty; the next client push carries full state, so it self-heals.
        const aside = `${path}.corrupt-${Date.now()}`;
        renameSync(path, aside);
        console.error(`store: ${name} unreadable (${(error as Error).message}), moved to ${aside}`);
        return null;
      }
    },
    write(name, doc) {
      const path = pathFor(name);
      mkdirSync(dirname(path), { recursive: true });
      const temp = `${path}.tmp-${process.pid}`;
      writeFileSync(temp, JSON.stringify(doc));
      renameSync(temp, path);
    },
  };
}

export function createMemoryStore(): Store & { docs: Map<string, CrdtDoc> } {
  const docs = new Map<string, CrdtDoc>();
  return {
    docs,
    read: (name) => docs.get(name) ?? null,
    write: (name, doc) => {
      docs.set(name, doc);
    },
  };
}
