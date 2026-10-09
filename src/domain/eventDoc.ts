// Event document: seed registers, commands and the projection into the view model.
// Every command is a pure function over a CrdtDoc that goes through `writeRegisters`, so it returns the same doc
// instance (and `undo: null`) when nothing changed.
import { getValue, writeRegisters } from './crdt';
import type { CommandResult, Undo, WriteCtx } from './crdt';
import { SEED_DEVICE, parseStamp, seedStamp } from './hlc';
import type { CrdtDoc, EventSeed, ItemStatus, RegisterMap, RegisterValue } from './types';

export const DEFAULT_EVENT_ID = 'sample-event';
export const eventDocKey = (eventId: string): string => `event:${eventId}:doc:v1`;
export const eventDocId = (eventId: string): string => `event:${eventId}`;

type Write = readonly [key: string, v: RegisterValue];

const NO_OP = (doc: CrdtDoc): CommandResult => ({ doc, undo: null });

// ---------- keys ----------

/** A register key splits on its first two `/`, because ids never contain `/`. */
function splitKey(key: string): { entity: string; id: string; field: string } | null {
  const first = key.indexOf('/');
  if (first < 0) return null;
  const second = key.indexOf('/', first + 1);
  if (second < 0) return null;
  return { entity: key.slice(0, first), id: key.slice(first + 1, second), field: key.slice(second + 1) };
}

const itemKey = (id: string, field: string): string => `item/${id}/${field}`;
const listKey = (id: string, field: string): string => `list/${id}/${field}`;

// ---------- seed ----------

/** D7/D33b: every seed register is stamped seedStamp(seedVersion), including `status: "open"` and `deleted: false`. */
export function seedRegisters(seed: EventSeed): RegisterMap {
  const registers: RegisterMap = {};
  const t = seedStamp(seed.seedVersion);
  const put = (key: string, v: RegisterValue): void => {
    registers[key] = { v, t };
  };
  for (const list of seed.lists) {
    put(listKey(list.id, 'title'), list.title);
    put(listKey(list.id, 'when'), list.when);
    put(listKey(list.id, 'where'), list.where);
    put(listKey(list.id, 'note'), list.note);
    put(listKey(list.id, 'order'), list.order);
    put(listKey(list.id, 'deleted'), false);
  }
  for (const item of seed.items) {
    put(itemKey(item.id, 'listId'), item.listId);
    put(itemKey(item.id, 'label'), item.label);
    put(itemKey(item.id, 'people'), item.people);
    put(itemKey(item.id, 'order'), item.order);
    put(itemKey(item.id, 'examplePoseIds'), item.examplePoseIds);
    put(itemKey(item.id, 'status'), 'open');
    put(itemKey(item.id, 'deleted'), false);
  }
  return registers;
}

/** True when `t` was written by an older seed, so a person never wrote this register and the new seed may replace it. */
function isOlderSeed(t: string, seedVersion: number): boolean {
  const parsed = parseStamp(t);
  return parsed !== null && parsed.deviceId === SEED_DEVICE && parsed.wall < seedVersion;
}

/**
 * null → fresh seeded doc. Otherwise write each seed key that is absent or still holds an older seed's register (D33b),
 * so a newer build's text lands while edits, statuses and tombstones a person wrote survive; and set seedHash.
 */
export function applySeed(doc: CrdtDoc | null, seed: EventSeed): CrdtDoc {
  const seeded = seedRegisters(seed);
  if (doc === null) {
    return { schemaVersion: 2, docId: eventDocId(seed.eventId), seedHash: seed.seedHash, registers: seeded };
  }
  let registers: RegisterMap | null = null;
  for (const key of Object.keys(seeded)) {
    const local = Object.prototype.hasOwnProperty.call(doc.registers, key) ? doc.registers[key] : undefined;
    if (local !== undefined && !isOlderSeed(local.t, seed.seedVersion)) continue;
    registers ??= { ...doc.registers };
    registers[key] = seeded[key];
  }
  if (registers === null && doc.seedHash === seed.seedHash) return doc;
  return { ...doc, seedHash: seed.seedHash, registers: registers ?? doc.registers };
}

// ---------- ids ----------

/** D10: `u-<4-char device suffix>-<base36 wall ms>`; bumps the ms until no entity of that kind already has the id. */
export function mintId(doc: CrdtDoc, kind: 'item' | 'list', deviceId: string, wallMs: number): string {
  const bare = deviceId.startsWith('d-') ? deviceId.slice(2) : deviceId;
  const suffix = bare.slice(-4);
  let ms = wallMs;
  for (;;) {
    const id = `u-${suffix}-${ms.toString(36)}`;
    if (getValue(doc.registers, `${kind}/${id}/deleted`) === undefined) return id;
    ms += 1;
  }
}

function wallMsOf(ctx: WriteCtx): number {
  return parseStamp(ctx.stamp())?.wall ?? 0;
}

// ---------- projection ----------

export type ItemView = {
  id: string;
  listId: string;
  label: string;
  people: string | null;
  order: number;
  examplePoseIds: string[];
  status: ItemStatus;
  statusBy: string | null;
  statusInitial: string | null;
  statusBySelf: boolean;
};
export type ListView = {
  id: string;
  title: string;
  when: string | null;
  where: string | null;
  note: string | null;
  order: number;
  active: ItemView[];
  waiting: ItemView[];
  done: number;
  total: number;
  nextOpen: ItemView | null;
};
export type EventView = {
  lists: ListView[];
  itemsById: Record<string, ItemView>;
  done: number;
  total: number;
  usedPoseIds: ReadonlySet<string>;
  deviceNames: Record<string, string>;
  orphanItemCount: number;
};

type Fields = Record<string, { v: RegisterValue; t: string }>;

const asString = (v: RegisterValue | undefined): string | null => (typeof v === 'string' ? v : null);
const asNumber = (v: RegisterValue | undefined): number => (typeof v === 'number' ? v : 0);
const asStringArray = (v: RegisterValue | undefined): string[] => (Array.isArray(v) ? v : []);

/** (order, id) with a plain string compare on the id, so equal orders (R6/G5) break the same way on every replica. */
function byOrderThenId(a: { order: number; id: string }, b: { order: number; id: string }): number {
  if (a.order !== b.order) return a.order - b.order;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export function projectEvent(doc: CrdtDoc, selfDeviceId: string): EventView {
  const lists = new Map<string, Fields>();
  const items = new Map<string, Fields>();
  const usedPoseIds = new Set<string>();
  const deviceNames: Record<string, string> = {};
  const bucket = (map: Map<string, Fields>, id: string): Fields => {
    let fields = map.get(id);
    if (fields === undefined) {
      fields = {};
      map.set(id, fields);
    }
    return fields;
  };

  for (const key of Object.keys(doc.registers)) {
    const parts = splitKey(key);
    if (parts === null) continue;
    const register = doc.registers[key];
    if (parts.entity === 'list') bucket(lists, parts.id)[parts.field] = register;
    else if (parts.entity === 'item') bucket(items, parts.id)[parts.field] = register;
    else if (parts.entity === 'pose' && parts.field === 'used' && register.v === true) usedPoseIds.add(parts.id);
    else if (parts.entity === 'device' && parts.field === 'name' && typeof register.v === 'string') {
      deviceNames[parts.id] = register.v;
    }
  }

  const initialOf = (deviceId: string | null): string | null => {
    if (deviceId === null) return null;
    const first = (deviceNames[deviceId] ?? '').trim().charAt(0);
    return first === '' ? null : first.toUpperCase();
  };

  const listViews = new Map<string, ListView>();
  for (const [id, f] of lists) {
    const title = asString(f.title?.v);
    if (title === null || f.deleted?.v === true) continue;
    listViews.set(id, {
      id,
      title,
      when: asString(f.when?.v),
      where: asString(f.where?.v),
      note: asString(f.note?.v),
      order: asNumber(f.order?.v),
      active: [],
      waiting: [],
      done: 0,
      total: 0,
      nextOpen: null,
    });
  }

  const itemsById: Record<string, ItemView> = {};
  let orphanItemCount = 0;
  const liveItems: ItemView[] = [];
  for (const [id, f] of items) {
    const label = asString(f.label?.v);
    const listId = asString(f.listId?.v);
    if (label === null || listId === null || f.deleted?.v === true) continue;
    const statusValue = f.status?.v;
    const status: ItemStatus = statusValue === 'done' || statusValue === 'later' ? statusValue : 'open';
    // D16: only a user-written done/later names a checker; the seed stamp names nobody.
    const stampDevice = f.status === undefined ? null : (parseStamp(f.status.t)?.deviceId ?? null);
    const statusBy = status !== 'open' && stampDevice !== null && stampDevice !== SEED_DEVICE ? stampDevice : null;
    const view: ItemView = {
      id,
      listId,
      label,
      people: asString(f.people?.v),
      order: asNumber(f.order?.v),
      examplePoseIds: asStringArray(f.examplePoseIds?.v),
      status,
      statusBy,
      statusInitial: initialOf(statusBy),
      statusBySelf: statusBy !== null && statusBy === selfDeviceId,
    };
    if (!listViews.has(listId)) {
      orphanItemCount += 1;
      continue;
    }
    itemsById[id] = view;
    liveItems.push(view);
  }

  liveItems.sort(byOrderThenId);
  for (const item of liveItems) {
    const list = listViews.get(item.listId);
    if (list === undefined) continue;
    (item.status === 'later' ? list.waiting : list.active).push(item);
    list.total += 1;
    if (item.status === 'done') list.done += 1;
  }

  let done = 0;
  let total = 0;
  const sortedLists = [...listViews.values()].sort(byOrderThenId);
  for (const list of sortedLists) {
    list.nextOpen = list.active.find((item) => item.status === 'open') ?? null;
    done += list.done;
    total += list.total;
  }

  return { lists: sortedLists, itemsById, done, total, usedPoseIds, deviceNames, orphanItemCount };
}

// ---------- command helpers ----------

const entityExists = (doc: CrdtDoc, key: string): boolean => getValue(doc.registers, key) !== undefined;

/** Active (open + done) items of a list in (order, id) order, from the current projection. */
function activeItemsOf(doc: CrdtDoc, listId: string, ctx: WriteCtx): ItemView[] {
  return projectEvent(doc, ctx.deviceId).lists.find((list) => list.id === listId)?.active ?? [];
}

const nextAppendOrder = (items: readonly ItemView[]): number =>
  items.length === 0 ? 1 : Math.max(...items.map((item) => item.order)) + 1;

// ---------- item commands ----------

/** D21: the `deleted: false` companion is forced, so a later edit resurrects an item the other phone deleted. */
function itemEdit(doc: CrdtDoc, ctx: WriteCtx, itemId: string, writes: Write[]): CommandResult {
  if (!entityExists(doc, itemKey(itemId, 'listId'))) return NO_OP(doc);
  const deletedKey = itemKey(itemId, 'deleted');
  return writeRegisters(doc, ctx, 'event', [...writes, [deletedKey, false]], [deletedKey]);
}

export function setStatus(doc: CrdtDoc, ctx: WriteCtx, itemId: string, status: ItemStatus): CommandResult {
  return itemEdit(doc, ctx, itemId, [[itemKey(itemId, 'status'), status]]);
}

/** D11: done → open; open and later → done. */
export function toggleDone(doc: CrdtDoc, ctx: WriteCtx, itemId: string): CommandResult {
  const current = getValue(doc.registers, itemKey(itemId, 'status'));
  return setStatus(doc, ctx, itemId, current === 'done' ? 'open' : 'done');
}

export type NewItem = { listId: string; label: string; people?: string | null; afterItemId?: string | null };

/** The undo of a new entity is exactly one entry, its tombstone (G4); there is no prior value to restore. */
function tombstoneUndo(deletedKey: string): Undo {
  return { doc: 'event', restore: [[deletedKey, true]] };
}

export function addItem(doc: CrdtDoc, ctx: WriteCtx, input: NewItem): CommandResult & { itemId: string } {
  const itemId = mintId(doc, 'item', ctx.deviceId, wallMsOf(ctx));
  const active = activeItemsOf(doc, input.listId, ctx);
  const afterIndex =
    input.afterItemId === undefined || input.afterItemId === null
      ? -1
      : active.findIndex((item) => item.id === input.afterItemId);
  let order: number;
  if (afterIndex < 0) {
    order = nextAppendOrder(active);
  } else {
    const after = active[afterIndex];
    const next = active[afterIndex + 1];
    order = next === undefined ? after.order + 1 : (after.order + next.order) / 2;
  }
  const result = writeRegisters(doc, ctx, 'event', [
    [itemKey(itemId, 'listId'), input.listId],
    [itemKey(itemId, 'label'), input.label],
    [itemKey(itemId, 'people'), input.people ?? null],
    [itemKey(itemId, 'order'), order],
    [itemKey(itemId, 'examplePoseIds'), []],
    [itemKey(itemId, 'status'), 'open'],
    [itemKey(itemId, 'deleted'), false],
  ]);
  return { doc: result.doc, undo: tombstoneUndo(itemKey(itemId, 'deleted')), itemId };
}

export type ItemPatch = Partial<{ label: string; people: string | null; listId: string; examplePoseIds: string[] }>;

export function editItem(doc: CrdtDoc, ctx: WriteCtx, itemId: string, patch: ItemPatch): CommandResult {
  const writes: Write[] = [];
  if (patch.label !== undefined) writes.push([itemKey(itemId, 'label'), patch.label]);
  if (patch.people !== undefined) writes.push([itemKey(itemId, 'people'), patch.people]);
  if (patch.examplePoseIds !== undefined) writes.push([itemKey(itemId, 'examplePoseIds'), patch.examplePoseIds]);
  if (patch.listId !== undefined) {
    writes.push([itemKey(itemId, 'listId'), patch.listId]);
    // A move to another list also appends there; moving within the same list leaves `order` alone.
    if (getValue(doc.registers, itemKey(itemId, 'listId')) !== patch.listId) {
      const target = activeItemsOf(doc, patch.listId, ctx).filter((item) => item.id !== itemId);
      writes.push([itemKey(itemId, 'order'), nextAppendOrder(target)]);
    }
  }
  if (writes.length === 0) return NO_OP(doc);
  return itemEdit(doc, ctx, itemId, writes);
}

export function deleteItem(doc: CrdtDoc, ctx: WriteCtx, itemId: string): CommandResult {
  if (!entityExists(doc, itemKey(itemId, 'listId'))) return NO_OP(doc);
  return writeRegisters(doc, ctx, 'event', [[itemKey(itemId, 'deleted'), true]]);
}

/** D10: `toIndex` indexes the list's active section with the item removed; one `order` write (plus the forced D21 companion). */
export function moveItem(doc: CrdtDoc, ctx: WriteCtx, itemId: string, toIndex: number): CommandResult {
  const item = projectEvent(doc, ctx.deviceId).itemsById[itemId];
  if (item === undefined || item.status === 'later') return NO_OP(doc);
  const active = activeItemsOf(doc, item.listId, ctx);
  const currentIndex = active.findIndex((candidate) => candidate.id === itemId);
  const others = active.filter((candidate) => candidate.id !== itemId);
  const index = Math.min(Math.max(Math.trunc(toIndex), 0), others.length);
  if (index === currentIndex) return NO_OP(doc);
  const prev = others[index - 1];
  const next = others[index];
  let order: number;
  if (prev !== undefined && next !== undefined) order = (prev.order + next.order) / 2;
  else if (next !== undefined) order = next.order - 1;
  else if (prev !== undefined) order = prev.order + 1;
  else return NO_OP(doc);
  return itemEdit(doc, ctx, itemId, [[itemKey(itemId, 'order'), order]]);
}

// ---------- list commands ----------

export type NewList = { title: string; when?: string | null; where?: string | null; note?: string | null };

export function addList(doc: CrdtDoc, ctx: WriteCtx, input: NewList): CommandResult & { listId: string } {
  const listId = mintId(doc, 'list', ctx.deviceId, wallMsOf(ctx));
  const lists = projectEvent(doc, ctx.deviceId).lists;
  const order = lists.length === 0 ? 1 : Math.max(...lists.map((list) => list.order)) + 1;
  const result = writeRegisters(doc, ctx, 'event', [
    [listKey(listId, 'title'), input.title],
    [listKey(listId, 'when'), input.when ?? null],
    [listKey(listId, 'where'), input.where ?? null],
    [listKey(listId, 'note'), input.note ?? null],
    [listKey(listId, 'order'), order],
    [listKey(listId, 'deleted'), false],
  ]);
  return { doc: result.doc, undo: tombstoneUndo(listKey(listId, 'deleted')), listId };
}

export function editList(doc: CrdtDoc, ctx: WriteCtx, listId: string, patch: Partial<NewList>): CommandResult {
  if (!entityExists(doc, listKey(listId, 'title'))) return NO_OP(doc);
  const writes: Write[] = [];
  if (patch.title !== undefined) writes.push([listKey(listId, 'title'), patch.title]);
  if (patch.when !== undefined) writes.push([listKey(listId, 'when'), patch.when]);
  if (patch.where !== undefined) writes.push([listKey(listId, 'where'), patch.where]);
  if (patch.note !== undefined) writes.push([listKey(listId, 'note'), patch.note]);
  if (writes.length === 0) return NO_OP(doc);
  const deletedKey = listKey(listId, 'deleted');
  return writeRegisters(doc, ctx, 'event', [...writes, [deletedKey, false]], [deletedKey]);
}

/** D12: only an empty list can be deleted; a no-op beats cascading tombstones. */
export function deleteList(doc: CrdtDoc, ctx: WriteCtx, listId: string): CommandResult {
  if (!entityExists(doc, listKey(listId, 'title'))) return NO_OP(doc);
  const hasLiveItem = projectEvent(doc, ctx.deviceId).lists.some(
    (list) => list.id === listId && list.total > 0,
  );
  if (hasLiveItem) return NO_OP(doc);
  return writeRegisters(doc, ctx, 'event', [[listKey(listId, 'deleted'), true]]);
}

// ---------- pose-used marks, device name, reset ----------

export function setPoseUsed(doc: CrdtDoc, ctx: WriteCtx, poseId: string, used: boolean): CommandResult {
  // An absent mark already means "unused", so unmarking it writes nothing.
  const key = `pose/${poseId}/used`;
  if (!used && getValue(doc.registers, key) === undefined) return NO_OP(doc);
  const result = writeRegisters(doc, ctx, 'event', [[key, used]]);
  // A first-ever mark has no prior register to restore, so undo writes the implicit prior value, false.
  return result.undo === null ? result : { doc: result.doc, undo: { doc: 'event', restore: [[key, !used]] } };
}

export function clearUsedPoses(doc: CrdtDoc, ctx: WriteCtx): CommandResult {
  const writes: Write[] = [];
  for (const key of Object.keys(doc.registers).sort()) {
    const parts = splitKey(key);
    if (parts?.entity === 'pose' && parts.field === 'used' && doc.registers[key].v === true) writes.push([key, false]);
  }
  return writeRegisters(doc, ctx, 'event', writes);
}

export function setDeviceName(doc: CrdtDoc, ctx: WriteCtx, name: string): CommandResult {
  const key = `device/${ctx.deviceId}/name`;
  const result = writeRegisters(doc, ctx, 'event', [[key, name]]);
  // A first-ever name has no prior register, so undo writes '' (an unnamed device projects a null initial).
  if (result.undo === null) return result;
  return { doc: result.doc, undo: { doc: 'event', restore: [[key, getValue(doc.registers, key) ?? '']] } };
}

/**
 * D8/G1: write every seed key with its seed value and a fresh stamp, tombstone every user-added list and item that is
 * live here, and force all of those keys. So the reset beats any earlier offline edit on the other phone, even where
 * this phone already shows the seed value. `pose/*` and `device/*` are left alone.
 */
export function resetChecklist(doc: CrdtDoc, ctx: WriteCtx, seed: EventSeed): CommandResult {
  const writes: Write[] = Object.entries(seedRegisters(seed)).map(([key, register]) => [key, register.v]);
  const seedListIds = new Set(seed.lists.map((list) => list.id));
  const seedItemIds = new Set(seed.items.map((item) => item.id));
  for (const key of Object.keys(doc.registers).sort()) {
    const parts = splitKey(key);
    if (parts === null || parts.field !== 'deleted' || doc.registers[key].v === true) continue;
    const isUserAdded =
      (parts.entity === 'list' && !seedListIds.has(parts.id)) || (parts.entity === 'item' && !seedItemIds.has(parts.id));
    if (isUserAdded) writes.push([key, true]);
  }
  return writeRegisters(doc, ctx, 'event', writes, writes.map(([key]) => key));
}
