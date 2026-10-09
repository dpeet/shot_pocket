// Pure markdown-to-checklist parser used by scripts/import-checklist.ts and its tests.
// Runs under node type stripping (no node_modules), so: only `import type`, no enums,
// namespaces or parameter properties (see C1 plan, spike finding F3).
import type { EventItem, EventList, EventSeed } from './types';

// Fixed titles and order, not the appendix heading text, because the headings are longer
// and carry extra wording (plan: "Event and checklist").
const LIST_TITLES: Record<string, string> = {
  A: 'Bride-side photos',
  B: 'Groom-side photos',
  P: 'Ceremony shots',
  C: 'Combined family photos',
  X: 'Details & moments',
};
// P sits between B and C at 2.5 (the day runs A, B, P, C, X) so C and X keep their orders: phones that already hold the seed have C=3, X=4 in their CRDT state, and renumbering would make P tie with C there.
const LIST_ORDER: Record<string, number> = { A: 1, B: 2, P: 2.5, C: 3, X: 4 };

// Item order is the id's number, but X12 (Private dance, added 2026-10-09) belongs at its 10:50 time slot between X10 and X11; ids key phone state, so X12 gets a fractional order rather than renumbering X11.
const ORDER_OVERRIDE: Record<string, number> = { X12: 10.5 };

const APPENDIX_HEADING = /^#{1,6}\s+\**\s*APPENDIX\s+([A-Z])\s*:/i;
const EXTRAS_HEADING = /^#{1,6}\s+([A-Z])\s*$/;
const ANY_HEADING = /^#{1,6}\s/;
const META_LINE = /^\*\*(\d{1,2}:\d{2})\*\*\s+at\s+\[([^\]]+)\]\([^)]*\)\.?\s*(.*)$/;
const CHECKBOX_LINE = /^[-*]\s+\[[ xX]\]/;
const ITEM_LINE = /^[-*]\s+\[[ xX]\]\s+\*\*([A-Z]+)(\d+)\*\*\s+·\s+(.+)$/;
const MARKDOWN_ESCAPE = /\\([#&[\]()*_])/g;

function unescapeMarkdown(text: string): string {
  return text.replace(MARKDOWN_ESCAPE, '$1');
}

type OpenList = { list: EventList; headingLine: number; itemCount: number; metaDone: boolean };

export function parseChecklist(md: string, source: string): { lists: EventList[]; items: EventItem[] } {
  const lists: EventList[] = [];
  const items: EventItem[] = [];
  const seenItemIds = new Set<string>();
  let current: OpenList | null = null;

  const fail = (line: number, reason: string): never => {
    throw new Error(`${source}:${line}: ${reason}`);
  };

  // A list with zero items throws when it closes, naming its heading line (gate finding G4).
  const closeCurrent = () => {
    if (current !== null && current.itemCount === 0) {
      fail(current.headingLine, `list ${current.list.id} has no items`);
    }
    current = null;
  };

  const lines = md.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const lineNumber = index + 1;
    const line = lines[index].trimEnd();

    if (ANY_HEADING.test(line)) {
      const match = APPENDIX_HEADING.exec(line) ?? EXTRAS_HEADING.exec(line);
      const letter = match ? match[1].toUpperCase() : null;
      closeCurrent();
      if (letter !== null && letter in LIST_TITLES) {
        if (lists.some((existing) => existing.id === letter)) {
          fail(lineNumber, `duplicate list heading ${letter}`);
        }
        const list: EventList = {
          id: letter,
          title: LIST_TITLES[letter],
          when: null,
          where: null,
          note: null,
          order: LIST_ORDER[letter],
        };
        lists.push(list);
        current = { list, headingLine: lineNumber, itemCount: 0, metaDone: false };
      }
      continue;
    }

    if (line === '') continue;

    if (current === null) {
      if (CHECKBOX_LINE.test(line)) fail(lineNumber, 'checklist bullet before any list heading');
      continue; // schedule body, TOC links, Appendix D, the trailing base64 image line
    }

    const itemMatch = ITEM_LINE.exec(line);
    if (itemMatch) {
      const [, letters, digits, rest] = itemMatch;
      const id = `${letters}${digits}`;
      if (letters !== current.list.id) {
        fail(lineNumber, `item ${id} is in list ${current.list.id}`);
      }
      if (seenItemIds.has(id)) fail(lineNumber, `duplicate item id ${id}`);
      seenItemIds.add(id);
      const colon = rest.indexOf(':');
      const label = colon === -1 ? rest : rest.slice(0, colon);
      const people = colon === -1 ? '' : rest.slice(colon + 1);
      items.push({
        id,
        listId: current.list.id,
        label: unescapeMarkdown(label.trim()),
        people: people.trim() === '' ? null : unescapeMarkdown(people.trim()),
        order: ORDER_OVERRIDE[id] ?? Number(digits),
        examplePoseIds: [],
      });
      current.itemCount += 1;
      current.metaDone = true;
      continue;
    }

    if (!current.metaDone && !CHECKBOX_LINE.test(line)) {
      current.metaDone = true;
      const metaMatch = META_LINE.exec(line);
      if (metaMatch) {
        current.list.when = metaMatch[1];
        current.list.where = unescapeMarkdown(metaMatch[2]);
        current.list.note = metaMatch[3] === '' ? null : unescapeMarkdown(metaMatch[3]);
      } else {
        current.list.note = unescapeMarkdown(line);
      }
      continue;
    }

    fail(lineNumber, `unrecognized line in list ${current.list.id}: ${line.slice(0, 60)}`);
  }
  closeCurrent();

  if (items.length === 0) fail(1, 'no checklist items found');
  return { lists, items };
}

export function buildEvent(
  eventId: string,
  meta: { name: string; date: string },
  parts: { md: string; source: string }[],
): Omit<EventSeed, 'seedHash' | 'seedVersion'> {
  const lists: EventList[] = [];
  const items: EventItem[] = [];
  const listSource = new Map<string, string>();
  const itemSource = new Map<string, string>();

  for (const part of parts) {
    const parsed = parseChecklist(part.md, part.source);
    for (const list of parsed.lists) {
      const first = listSource.get(list.id);
      if (first !== undefined) {
        throw new Error(`${part.source}: duplicate list ${list.id} (first in ${first})`);
      }
      listSource.set(list.id, part.source);
      lists.push(list);
    }
    for (const item of parsed.items) {
      const first = itemSource.get(item.id);
      if (first !== undefined) {
        throw new Error(`${part.source}: duplicate item id ${item.id} (first in ${first})`);
      }
      itemSource.set(item.id, part.source);
      items.push(item);
    }
  }

  lists.sort((a, b) => a.order - b.order);
  items.sort((a, b) => LIST_ORDER[a.listId] - LIST_ORDER[b.listId] || a.order - b.order);
  return { schemaVersion: 1, eventId, name: meta.name, date: meta.date, lists, items };
}
