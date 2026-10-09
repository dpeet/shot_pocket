// Types transcribed from docs/todo/wedding-shot-companion-plan.md, section "Data contracts"
// (Pack manifest, Tags, Event and checklist, Shared state) and "Relay endpoint contract (v1)".
// Types only, no runtime code, so any layer (app, relay server, scripts) can import it.

// --- Pack manifest: pack/manifest.json (written by pack_build.py) ---

export type PackImage = {
  /** First 12 hex chars of the SHA-256 of the source file bytes. */
  id: string;
  sourceName: string;
  full: string;
  thumb: string;
  width: number;
  height: number;
  thumbWidth: number;
  thumbHeight: number;
};

export type PackManifest = {
  schemaVersion: 1;
  packId: string;
  builtAt: string;
  images: PackImage[];
};

// --- Tags: pack/tags.json (written by pack_tag.py, hand-editable) ---

export type TagEntry = {
  /** Exactly one vocab.moments value. */
  moment: string;
  /** 0-3 vocab.looks values. */
  looks: string[];
  peopleCount: number;
  cue?: string;
  source: 'ai' | 'manual';
  model?: string;
  taggedAt?: string;
};

export type Tags = {
  schemaVersion: 1;
  vocab: { moments: string[]; looks: string[] };
  tags: Record<string, TagEntry>;
};

// --- Event and checklist: content/events/<eventId>/event.json (written by import-checklist.ts) ---

export type EventList = {
  id: string;
  title: string;
  when: string | null;
  where: string | null;
  note: string | null;
  order: number;
};

export type EventItem = {
  id: string;
  listId: string;
  label: string;
  people: string | null;
  order: number;
  examplePoseIds: string[];
};

export type EventSeed = {
  schemaVersion: 1;
  eventId: string;
  name: string;
  date: string;
  /** Bumped by the importer on every content change; seed registers are stamped with it (hlc.ts seedStamp). */
  seedVersion: number;
  /** Lowercase hex SHA-256 of the event JSON without this field. */
  seedHash: string;
  lists: EventList[];
  items: EventItem[];
};

// --- Shared state: CRDT register maps ---

export type ItemStatus = 'open' | 'done' | 'later';

export type RegisterValue = string | number | boolean | null | string[];

/** Last-writer-wins register; `t` is `<wall ms, 15 digits>:<counter, 5 digits>:<deviceId>`. */
export type Register = { v: RegisterValue; t: string };

export type RegisterMap = Record<string, Register>;

export type CrdtDoc = {
  schemaVersion: 2;
  docId: string;
  seedHash?: string;
  registers: RegisterMap;
};

// --- Relay endpoint contract (v1) ---

export type SyncState = {
  schemaVersion: 1;
  eventId: string;
  fromDevice: string;
  docs: {
    event: { registers: RegisterMap };
    poses: { registers: RegisterMap };
  };
};

// --- Per-device UI state, never synced: key `ui:<eventId>:v1` ---

export type UiState = {
  tab: string;
  focusListId: string | null;
  poseFilter: { moment: string | null; look: string | null };
  hideUsed: boolean;
  hideDone: boolean;
  checklistAnchorItemId: string | null;
  viewerPoseId: string | null;
  /** Retired: Shuffle now saves a permutation as the pose order (`app:poseOrder`). Nothing reads or writes it; the field stays because `isUiState` rejects a stored object missing a field, which would reset focus, filters and the viewer on upgrade. */
  shuffleSeed: number;
};
