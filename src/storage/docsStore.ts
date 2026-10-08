// The one app-wide store: both CRDT docs, the HLC, per-device UI state and storage health.
// Framework-free so P14's auto-sync can reach it outside React and tests need no RNTL (D2).
// Every action persists synchronously inside the call, so a tap is on disk before the handler returns.
import {
  applyUndo,
  emptyDoc,
  maxStamp,
  mergeIntoDoc,
  validateDoc,
  validateRegisterMap,
  type CommandResult,
  type Undo,
  type WriteCtx,
} from '../domain/crdt';
import {
  addItem,
  addList,
  applySeed,
  clearUsedPoses,
  deleteItem,
  deleteList,
  editItem,
  editList,
  eventDocKey,
  moveItem,
  projectEvent,
  resetChecklist,
  setDeviceName,
  setPoseUsed,
  setStatus,
  toggleDone,
  type EventView,
  type ItemPatch,
  type NewItem,
  type NewList,
} from '../domain/eventDoc';
import { createHlc, observe, type HlcState } from '../domain/hlc';
import { POSES_DOC_ID, POSES_DOC_KEY, setTagOverride, type TagOverride } from '../domain/poses';
import type { CrdtDoc, EventSeed, ItemStatus, RegisterMap, UiState } from '../domain/types';
import { readJson, writeJson, type KvStore } from './kv';

export const DEVICE_ID_KEY = 'app:deviceId';
export const ACTIVE_EVENT_KEY = 'app:activeEventId'; // read only; P9 owns writing it
export const uiKey = (eventId: string): string => `ui:${eventId}:v1`;

export const DEFAULT_UI: UiState = {
  tab: 'poses',
  focusListId: null,
  poseFilter: { moment: null, look: null },
  hideUsed: false,
  hideDone: false,
  checklistAnchorItemId: null,
  viewerPoseId: null,
  shuffleSeed: 0,
};

export type StorageFailure = {
  kind: 'write-failed' | 'read-failed' | 'corrupt-recovered';
  key: string;
  message: string;
  at: number;
};
export type StorageHealth = { ok: boolean; failures: StorageFailure[]; lastWriteMs: number | null };
export type DocsSnapshot = {
  deviceId: string;
  eventId: string;
  eventDoc: CrdtDoc;
  posesDoc: CrdtDoc;
  event: EventView;
  ui: UiState;
  health: StorageHealth;
};

export type DocsActions = {
  setStatus(itemId: string, status: ItemStatus): Undo | null;
  toggleDone(itemId: string): Undo | null;
  addItem(input: NewItem): { itemId: string; undo: Undo };
  editItem(itemId: string, patch: ItemPatch): Undo | null;
  deleteItem(itemId: string): Undo | null;
  moveItem(itemId: string, toIndex: number): Undo | null;
  addList(input: NewList): { listId: string; undo: Undo };
  editList(listId: string, patch: Partial<NewList>): Undo | null;
  deleteList(listId: string): Undo | null;
  setPoseUsed(poseId: string, used: boolean): Undo | null;
  clearUsedPoses(): Undo | null;
  resetChecklist(): Undo | null;
  setDeviceName(name: string): Undo | null;
  setTagOverride(poseId: string, patch: TagOverride): Undo | null;
  undo(u: Undo): void;
};

export type DocsStore = {
  getSnapshot(): DocsSnapshot;
  subscribe(listener: () => void): () => void;
  actions: DocsActions;
  updateUi(patch: Partial<UiState>): void;
  /** P14 push body. */
  getSyncDocs(): { event: RegisterMap; poses: RegisterMap };
  /** P14: hlc.receive(max), merge into the CURRENT docs, persist if changed, notify. Does not fire onLocalWrite. */
  applyRemote(remote: { event: RegisterMap; poses: RegisterMap }): { changed: boolean };
  /** Fires once per action that changed a doc (P14's debounce trigger). */
  onLocalWrite(listener: () => void): () => void;
};

export type DocsStoreOptions = { kv: KvStore; seed: EventSeed; clock?: () => number; random?: () => number };

const DEVICE_ID_RE = /^d-[0-9a-z]{4}$/;

function isNullableString(x: unknown): x is string | null {
  return x === null || typeof x === 'string';
}

function isUiState(x: unknown): x is UiState {
  if (typeof x !== 'object' || x === null) return false;
  const u = x as Record<string, unknown>;
  const filter = u.poseFilter as Record<string, unknown> | null | undefined;
  return (
    typeof u.tab === 'string' &&
    isNullableString(u.focusListId) &&
    typeof filter === 'object' &&
    filter !== null &&
    isNullableString(filter.moment) &&
    isNullableString(filter.look) &&
    typeof u.hideUsed === 'boolean' &&
    typeof u.hideDone === 'boolean' &&
    isNullableString(u.checklistAnchorItemId) &&
    isNullableString(u.viewerPoseId) &&
    typeof u.shuffleSeed === 'number'
  );
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function createDocsStore(opts: DocsStoreOptions): DocsStore {
  const { kv, seed } = opts;
  const clock = opts.clock ?? Date.now;
  const random = opts.random ?? Math.random;
  const eventId = seed.eventId;
  const eventKey = eventDocKey(eventId);
  const ownUiKey = uiKey(eventId);

  const failures: StorageFailure[] = [];
  let lastWriteMs: number | null = null;
  // Keys whose stored value we could not read: writing would overwrite the real data with seed + one edit (D15).
  const writesDisabled = new Set<string>();
  // Set when the device id could not be read: edits stay in memory and are neither persisted nor synced, because they
  // would be stamped with a throwaway id (review G2).
  let syncDisabled = false;

  const addFailure = (failure: Omit<StorageFailure, 'at'>): void => {
    // One entry per kind and key, so a stuck disk does not grow the list on every tap; `at` shows the latest.
    const index = failures.findIndex((f) => f.kind === failure.kind && f.key === failure.key);
    const entry = { ...failure, at: clock() };
    if (index >= 0) failures[index] = entry;
    else failures.push(entry);
  };

  function persist(key: string, value: unknown): void {
    if (writesDisabled.has(key)) return;
    const result = writeJson(kv, key, value);
    if (result.ok) lastWriteMs = result.ms;
    else addFailure({ kind: 'write-failed', key, message: result.error.message });
  }

  // --- load: deviceId (stored as a plain string, not JSON, so any other tool can read it) ---
  let deviceId: string;
  {
    let raw: string | null = null;
    let readFailed = false;
    try {
      raw = kv.getItem(DEVICE_ID_KEY);
    } catch (e) {
      readFailed = true;
      addFailure({ kind: 'read-failed', key: DEVICE_ID_KEY, message: messageOf(e) });
      writesDisabled.add(DEVICE_ID_KEY);
      writesDisabled.add(eventKey);
      writesDisabled.add(POSES_DOC_KEY);
      syncDisabled = true;
    }
    if (raw !== null && DEVICE_ID_RE.test(raw)) {
      deviceId = raw;
    } else {
      deviceId = 'd-' + Array.from({ length: 4 }, () => Math.floor(random() * 36).toString(36)).join('');
      let keepOriginal = false;
      if (raw !== null) {
        const quarantineKey = `${DEVICE_ID_KEY}:corrupt:${clock()}`;
        try {
          kv.setItem(quarantineKey, raw);
          addFailure({ kind: 'corrupt-recovered', key: DEVICE_ID_KEY, message: `invalid device id replaced; raw copy at ${quarantineKey}` });
        } catch (e) {
          // No copy exists, so leave the original in place rather than overwrite the only copy (review G1).
          keepOriginal = true;
          writesDisabled.add(DEVICE_ID_KEY);
          addFailure({ kind: 'corrupt-recovered', key: DEVICE_ID_KEY, message: `invalid device id; could not copy it aside (${messageOf(e)}), so it is left in place and a temporary id is used` });
        }
      }
      if (!readFailed && !keepOriginal) {
        try {
          kv.setItem(DEVICE_ID_KEY, deviceId);
        } catch (e) {
          addFailure({ kind: 'write-failed', key: DEVICE_ID_KEY, message: messageOf(e) });
        }
      }
    }
  }

  // --- load: docs ---
  // A missing, corrupt-recovered or seed-upgraded doc is written once, so a cold start finds it as stored.
  function loadDoc(key: string, fresh: () => CrdtDoc, finish: (doc: CrdtDoc | null) => CrdtDoc): CrdtDoc {
    const result = readJson(kv, key, validateDoc, clock());
    switch (result.kind) {
      case 'ok': {
        const doc = finish(result.value);
        if (doc !== result.value) persist(key, doc);
        return doc;
      }
      case 'missing': {
        const doc = finish(null);
        persist(key, doc);
        return doc;
      }
      case 'corrupt': {
        if (result.quarantineKey === null) {
          // The raw data could not be copied aside, so it stays the only copy: start from seed in memory and never
          // overwrite it this session (review G1).
          addFailure({ kind: 'corrupt-recovered', key, message: 'unreadable data could not be copied aside; left in place and not saving this doc' });
          writesDisabled.add(key);
          return finish(null);
        }
        addFailure({ kind: 'corrupt-recovered', key, message: `unreadable data replaced; raw copy at ${result.quarantineKey}` });
        const doc = finish(null);
        persist(key, doc);
        return doc;
      }
      case 'error':
        addFailure({ kind: 'read-failed', key, message: result.error.message });
        writesDisabled.add(key);
        return fresh();
    }
  }

  let eventDoc = loadDoc(
    eventKey,
    () => applySeed(null, seed),
    (existing) => applySeed(existing, seed),
  );
  let posesDoc = loadDoc(
    POSES_DOC_KEY,
    () => emptyDoc(POSES_DOC_ID),
    (existing) => existing ?? emptyDoc(POSES_DOC_ID),
  );

  // --- load: ui (quarantined silently on corruption: losing a filter loses no shot data, so no banner) ---
  let ui: UiState = DEFAULT_UI;
  {
    const result = readJson(kv, ownUiKey, isUiState, clock());
    if (result.kind === 'ok') ui = result.value;
    else if (result.kind === 'error') writesDisabled.add(ownUiKey);
  }

  // --- HLC (D5): every stamp this phone ever issued is in the docs, so the max stored stamp is the clock to resume from ---
  let hlcState: HlcState = { wall: 0, counter: 0 };
  hlcState = observe(hlcState, maxStamp(eventDoc.registers));
  hlcState = observe(hlcState, maxStamp(posesDoc.registers));
  const hlc = createHlc(deviceId, clock, hlcState);
  const ctx: WriteCtx = { deviceId, stamp: () => hlc.now() };

  // --- snapshot, listeners ---
  let eventView = projectEvent(eventDoc, deviceId);
  let eventViewDoc = eventDoc;
  const listeners = new Set<() => void>();
  const localWriteListeners = new Set<() => void>();

  const buildSnapshot = (): DocsSnapshot => {
    if (eventViewDoc !== eventDoc) {
      eventView = projectEvent(eventDoc, deviceId);
      eventViewDoc = eventDoc;
    }
    return {
      deviceId,
      eventId,
      eventDoc,
      posesDoc,
      event: eventView,
      ui,
      health: { ok: failures.length === 0, failures: [...failures], lastWriteMs },
    };
  };
  let snapshot = buildSnapshot();

  function emit(): void {
    snapshot = buildSnapshot();
    for (const listener of [...listeners]) listener();
  }

  function fireLocalWrite(): void {
    if (syncDisabled) return;
    for (const listener of [...localWriteListeners]) listener();
  }

  function commit(kind: Undo['doc'], doc: CrdtDoc): void {
    if (kind === 'event') {
      eventDoc = doc;
      persist(eventKey, doc);
    } else {
      posesDoc = doc;
      persist(POSES_DOC_KEY, doc);
    }
    emit();
    fireLocalWrite();
  }

  function run(kind: Undo['doc'], command: (doc: CrdtDoc) => CommandResult): Undo | null {
    const result = command(kind === 'event' ? eventDoc : posesDoc);
    if (result.undo === null) return null;
    commit(kind, result.doc);
    return result.undo;
  }

  // An add always changes the doc, so a null undo is unreachable; the empty fallback only satisfies the type.
  const orEmptyUndo = (undo: Undo | null): Undo => undo ?? { doc: 'event', restore: [] };

  const actions: DocsActions = {
    setStatus: (itemId, status) => run('event', (d) => setStatus(d, ctx, itemId, status)),
    toggleDone: (itemId) => run('event', (d) => toggleDone(d, ctx, itemId)),
    addItem(input) {
      const result = addItem(eventDoc, ctx, input);
      if (result.undo !== null) commit('event', result.doc);
      return { itemId: result.itemId, undo: orEmptyUndo(result.undo) };
    },
    editItem: (itemId, patch) => run('event', (d) => editItem(d, ctx, itemId, patch)),
    deleteItem: (itemId) => run('event', (d) => deleteItem(d, ctx, itemId)),
    moveItem: (itemId, toIndex) => run('event', (d) => moveItem(d, ctx, itemId, toIndex)),
    addList(input) {
      const result = addList(eventDoc, ctx, input);
      if (result.undo !== null) commit('event', result.doc);
      return { listId: result.listId, undo: orEmptyUndo(result.undo) };
    },
    editList: (listId, patch) => run('event', (d) => editList(d, ctx, listId, patch)),
    deleteList: (listId) => run('event', (d) => deleteList(d, ctx, listId)),
    setPoseUsed: (poseId, used) => run('event', (d) => setPoseUsed(d, ctx, poseId, used)),
    clearUsedPoses: () => run('event', (d) => clearUsedPoses(d, ctx)),
    resetChecklist: () => run('event', (d) => resetChecklist(d, ctx, seed)),
    setDeviceName: (name) => run('event', (d) => setDeviceName(d, ctx, name)),
    setTagOverride: (poseId, patch) => run('poses', (d) => setTagOverride(d, ctx, poseId, patch)),
    undo(u) {
      run(u.doc, (d) => applyUndo(d, ctx, u));
    },
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    actions,
    updateUi(patch) {
      const next: UiState = { ...ui, ...patch };
      const same = (Object.keys(next) as (keyof UiState)[]).every((k) =>
        k === 'poseFilter'
          ? next.poseFilter.moment === ui.poseFilter.moment && next.poseFilter.look === ui.poseFilter.look
          : next[k] === ui[k],
      );
      if (same) return;
      ui = next;
      persist(ownUiKey, ui);
      emit();
    },
    getSyncDocs: () => ({ event: eventDoc.registers, poses: posesDoc.registers }),
    applyRemote(remote) {
      let changed = false;
      const stamps: (string | null)[] = [];
      const parts: [Undo['doc'], RegisterMap][] = [
        ['event', remote.event],
        ['poses', remote.poses],
      ];
      for (const [kind, registers] of parts) {
        const problem = validateRegisterMap(registers);
        if (problem !== null) {
          console.warn(`docsStore: ignoring remote ${kind} registers: ${problem}`);
          continue;
        }
        stamps.push(maxStamp(registers));
        // Merge into the CURRENT doc, so a local write made while the request was in flight is kept.
        const current = kind === 'event' ? eventDoc : posesDoc;
        const merged = mergeIntoDoc(current, registers);
        if (merged === current) continue;
        changed = true;
        if (kind === 'event') {
          eventDoc = merged;
          persist(eventKey, merged);
        } else {
          posesDoc = merged;
          persist(POSES_DOC_KEY, merged);
        }
      }
      for (const stamp of stamps) hlc.receive(stamp);
      if (changed) emit();
      return { changed };
    },
    onLocalWrite(listener) {
      localWriteListeners.add(listener);
      return () => {
        localWriteListeners.delete(listener);
      };
    },
  };
}
