// Pure mapping from checklist gestures, accessibility actions and `onMove` indices to the data the C2 commands need.
// No React and no native imports, so every rule here is unit-testable without a view.
import type { EventView, ItemView, ListView } from '../../domain/eventDoc';

/** D5: the `focusListId` sentinel for "overview chosen from the switcher"; `null` stays "first-ever visit". */
export const ALL_LISTS = '__all__';

export type FocusMode = { kind: 'first-visit' } | { kind: 'overview' } | { kind: 'list'; listId: string };

/** A focused list that no longer exists (deleted on the other phone) resolves to the overview. */
export function focusMode(focusListId: string | null, event: EventView): FocusMode {
  if (focusListId === null) return { kind: 'first-visit' };
  if (focusListId === ALL_LISTS) return { kind: 'overview' };
  return event.lists.some((list) => list.id === focusListId) ? { kind: 'list', listId: focusListId } : { kind: 'overview' };
}

/** The rows the native list shows in its first section: the active section, minus done rows under Hide done. */
export function visibleActive(list: ListView, hideDone: boolean): ItemView[] {
  return hideDone ? list.active.filter((item) => item.status !== 'done') : list.active;
}

export type Move = { itemId: string; toIndex: number };

/**
 * S2 + D11. SwiftUI's `onMove(source, destination)` reports `destination` in pre-removal coordinates ("insert before
 * the row now at `destination`", so the end of N rows is N). C2's `moveItem(itemId, toIndex)` indexes the FULL active
 * section with the moved item removed, which differs under Hide done. So the move is expressed as "insert before the
 * visible neighbour X (or after the last visible row)" and then translated into the full section.
 * Multi-row drags, ids outside the active section (Waiting) and moves that change nothing return null.
 */
export function mapMove(
  list: ListView,
  visibleIds: readonly string[],
  sourceIndices: readonly number[],
  destination: number,
): Move | null {
  if (sourceIndices.length !== 1) return null;
  const source = sourceIndices[0];
  const itemId = visibleIds[source];
  if (itemId === undefined) return null;
  const currentIndex = list.active.findIndex((item) => item.id === itemId);
  if (currentIndex < 0) return null; // a Waiting (or unknown) row can never be moved
  if (destination < 0 || destination > visibleIds.length) return null;
  if (destination === source || destination === source + 1) return null; // dropped where it already is

  const others = list.active.filter((item) => item.id !== itemId);
  let toIndex: number;
  if (destination < visibleIds.length) {
    toIndex = others.findIndex((item) => item.id === visibleIds[destination]);
    if (toIndex < 0) return null;
  } else {
    // The dragged row is not the last one here (that case returned above), so the last visible row is a neighbour.
    const anchor = others.findIndex((item) => item.id === visibleIds[visibleIds.length - 1]);
    if (anchor < 0) return null;
    toIndex = anchor + 1;
  }
  return toIndex === currentIndex ? null : { itemId, toIndex };
}

/**
 * reorderable-list reports the dragged row's FINAL index (`to`), not SwiftUI's pre-removal destination, so a downward move
 * adds one before reusing `mapMove`. The list data is only the visible active rows, so indices map straight onto them.
 */
export function mapReorder(list: ListView, visibleIds: readonly string[], from: number, to: number): Move | null {
  return mapMove(list, visibleIds, [from], to > from ? to + 1 : to);
}

/** VoiceOver Move up / Move down (A20): one step through the visible rows; either end → null. */
export function moveStep(list: ListView, itemId: string, dir: 'up' | 'down', hideDone: boolean): Move | null {
  const visibleIds = visibleActive(list, hideDone).map((item) => item.id);
  const index = visibleIds.indexOf(itemId);
  if (index < 0) return null;
  if (dir === 'up') return index === 0 ? null : mapMove(list, visibleIds, [index], index - 1);
  return index === visibleIds.length - 1 ? null : mapMove(list, visibleIds, [index], index + 2);
}

export type RowAction = 'later' | 'restore' | 'edit' | 'delete' | 'moveUp' | 'moveDown';

/**
 * Swipe buttons per edge. Trailing is outermost first, so Delete sits at the edge (G3). Move up/down exist only for a
 * screen reader and only on active rows, because Waiting rows cannot be reordered (D10).
 */
export function rowActions(
  _item: ItemView,
  section: 'active' | 'waiting',
  screenReader: boolean,
): { leading: RowAction[]; trailing: RowAction[] } {
  const trailing: RowAction[] = ['delete', 'edit'];
  if (screenReader && section === 'active') trailing.push('moveUp', 'moveDown');
  return { leading: [section === 'waiting' ? 'restore' : 'later'], trailing };
}

/** D9: seed ids ("C5") show as a muted prefix; user ids ("u-7k2q-lq3k9z") are noise and show nothing. */
export function displayId(item: ItemView): string | null {
  return /^[A-Z]+\d+$/.test(item.id) ? item.id : null;
}

export type ToastKind = 'done' | 'reopened' | 'later' | 'restored' | 'deleted' | 'moved' | 'saved' | 'added';

/** D16 copy. A user item without a display id uses its label. */
export function toastText(kind: ToastKind, item: ItemView): string {
  const name = displayId(item) ?? item.label;
  switch (kind) {
    case 'done':
      return `${name} done`;
    case 'reopened':
      return `${name} reopened`;
    case 'later':
      return `${name} moved to Waiting`;
    case 'restored':
      return `${name} restored`;
    case 'deleted':
      return displayId(item) === null ? `Deleted ${item.label}` : `Deleted ${name} · ${item.label}`;
    case 'moved':
      return `Moved ${name}`;
    case 'saved':
      return `Saved ${name}`;
    case 'added':
      return `Added ${item.label}`;
  }
}

/** One VoiceOver sentence per row; the checker's initial is included because the disc is not colour-only (A10). */
export function rowAccessibilityLabel(item: ItemView, section: 'active' | 'waiting'): string {
  const id = displayId(item);
  const parts = [id === null ? item.label : `${id} ${item.label}`];
  if (item.people !== null && item.people !== '') parts.push(item.people);
  parts.push(section === 'waiting' ? 'in Waiting' : item.status);
  if (item.status !== 'open') {
    if (item.statusBySelf) parts.push('checked on this phone');
    else if (item.statusInitial !== null) parts.push(`checked by ${item.statusInitial}`);
    else if (item.statusBy !== null) parts.push('checked on the other phone');
  }
  return parts.join(', ');
}

/** Seed list ids are one or more capitals ("A"); user list ids ("u-…") are not shown. */
const isSeedListId = (listId: string): boolean => /^[A-Z]+$/.test(listId);

export type OverviewCard = {
  heading: string;
  meta: string;
  progress: string;
  /** 0–100, the progress bar's width. */
  pct: number;
  next: string;
  nextTone: 'text' | 'later' | 'accent';
  aria: string;
};

export function overviewCard(list: ListView): OverviewCard {
  const heading = isSeedListId(list.id) ? `${list.id} · ${list.title}` : list.title;
  const place = [list.when, list.where].filter((part): part is string => part !== null && part !== '');
  const meta = place.length > 0 ? place.join(' · ') : (list.note ?? '');
  const progress = `${list.done}/${list.total}`;
  const pct = list.total === 0 ? 0 : (list.done / list.total) * 100;
  const waitingCount = list.waiting.length;

  let next: string;
  let nextTone: OverviewCard['nextTone'] = 'text';
  if (list.nextOpen !== null) {
    const id = displayId(list.nextOpen);
    next = `Next: ${id === null ? '' : `${id} `}${list.nextOpen.label}`;
    if (waitingCount > 0) next += ` · ${waitingCount} waiting`;
  } else if (waitingCount > 0) {
    next = `${waitingCount} waiting on someone`;
    nextTone = 'later';
  } else if (list.total > 0) {
    next = 'All done';
    nextTone = 'accent';
  } else {
    next = 'No shots yet';
  }
  const aria = [heading, meta, `${progress} done`, next].filter((part) => part !== '').join(', ');
  return { heading, meta, progress, pct, next, nextTone, aria };
}

/** "All" plus one segment per list. User lists are labelled with the first 3 characters of their title (D15). */
export function switcherSegments(
  event: EventView,
  selected: string,
): { key: string; label: string; count: string; selected: boolean }[] {
  return [
    { key: ALL_LISTS, label: 'All', count: `${event.done}/${event.total}`, selected: selected === ALL_LISTS },
    ...event.lists.map((list) => ({
      key: list.id,
      label: isSeedListId(list.id) ? list.id : list.title.trim().slice(0, 3),
      count: `${list.done}/${list.total}`,
      selected: selected === list.id,
    })),
  ];
}

/** A13: the focused list; from the overview, X (details and moments are what gets added on the day); else the first list. */
export function defaultAddListId(mode: FocusMode, event: EventView): string {
  if (mode.kind === 'list' && event.lists.some((list) => list.id === mode.listId)) return mode.listId;
  return (event.lists.find((list) => list.id === 'X') ?? event.lists[0])?.id ?? '';
}

/** Drawer widths from design canvas v13: Later/Restore 140; Edit + Delete 76 each. */
export const LEADING_DRAWER_WIDTH = 140;
export const TRAILING_DRAWER_WIDTH = 152;
/** A leading swipe past this (or half the row, if wider) executes the action instead of opening the drawer. */
const FULL_SWIPE_MIN = 200;

export type SwipeOutcome = 'none' | 'open' | 'full';

/**
 * What a swipe released at `translation` (positive = rightwards, the leading edge) amounts to. The drawer opens past half
 * its width, like ReanimatedSwipeable's own default threshold. Only the leading edge has a full swipe (Later/Restore); a
 * trailing swipe never deletes. `'worklet'` because the row's full-swipe haptic evaluates it on the UI thread.
 */
export function swipeOutcome(translation: number, rowWidth: number): SwipeOutcome {
  'worklet';
  if (translation > Math.max(rowWidth / 2, FULL_SWIPE_MIN)) return 'full';
  if (translation > LEADING_DRAWER_WIDTH / 2) return 'open';
  if (translation < -TRAILING_DRAWER_WIDTH / 2) return 'open';
  return 'none';
}

export type RowAccessibilityAction = { name: 'later' | 'restore' | 'edit' | 'delete' | 'moveUp' | 'moveDown'; label: string };

/**
 * The VoiceOver rotor actions of one custom-list row. VoiceOver cannot swipe-reveal a drawer, so these stand in for the
 * buttons; Move up / Move down exist only on active rows, because Waiting rows cannot be reordered (D10).
 */
export function rowAccessibilityActions(section: 'active' | 'waiting'): RowAccessibilityAction[] {
  const actions: RowAccessibilityAction[] = [
    section === 'waiting' ? { name: 'restore', label: 'Restore' } : { name: 'later', label: 'Later' },
    { name: 'edit', label: 'Edit' },
    { name: 'delete', label: 'Delete' },
  ];
  if (section === 'active') actions.push({ name: 'moveUp', label: 'Move up' }, { name: 'moveDown', label: 'Move down' });
  return actions;
}

/**
 * True while any part of the Waiting header is inside the viewport, so the pill hides on the way down and returns once the
 * header has scrolled out above. `'worklet'` because the custom list evaluates it on the UI thread from its scroll handler;
 * an unmeasured viewport (height 0) counts as not visible.
 */
export function waitingHeaderVisible(scrollY: number, viewportHeight: number, headerY: number, headerHeight: number): boolean {
  'worklet';
  if (viewportHeight <= 0) return false;
  return headerY < scrollY + viewportHeight && headerY + headerHeight > scrollY;
}

/**
 * The offset that puts the Waiting header at the top: the header is the first thing in the list footer, so its content y is
 * `contentHeight - footerHeight`. Clamped to the last scrollable offset (a short footer stops at the end instead of scrolling
 * past it) and to 0 (content shorter than the viewport).
 */
export function waitingScrollTarget(contentHeight: number, footerHeight: number, viewportHeight: number): number {
  return Math.max(0, Math.min(contentHeight - footerHeight, contentHeight - viewportHeight));
}
