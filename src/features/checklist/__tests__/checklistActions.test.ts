import sampleEventJson from '../../../../content/events/sample/event.json';
import { makeCtx } from '../../../domain/__fixtures__/domainFixtures';
import { applySeed, projectEvent, setStatus, type EventView, type ItemView, type ListView } from '../../../domain/eventDoc';
import type { EventSeed } from '../../../domain/types';
import {
  ALL_LISTS,
  defaultAddListId,
  displayId,
  focusMode,
  LEADING_DRAWER_WIDTH,
  TRAILING_DRAWER_WIDTH,
  mapMove,
  mapReorder,
  moveStep,
  overviewCard,
  rowAccessibilityActions,
  rowAccessibilityLabel,
  rowActions,
  switcherSegments,
  swipeOutcome,
  toastText,
  visibleActive,
  waitingHeaderVisible,
  waitingScrollTarget,
} from '../checklistActions';

const seed = sampleEventJson as unknown as EventSeed;
const baseDoc = applySeed(null, seed);
const SELF = 'd-aaaa';
const OTHER = 'd-bbbb';

function view(): EventView {
  return projectEvent(baseDoc, SELF);
}

/** The event after the given statuses were written by `device` (defaults to this phone). */
function withStatus(changes: Record<string, 'open' | 'done' | 'later'>, device = SELF): EventView {
  const ctx = makeCtx(device);
  let doc = baseDoc;
  for (const [id, status] of Object.entries(changes)) doc = setStatus(doc, ctx, id, status).doc;
  return projectEvent(doc, SELF);
}

const listOf = (event: EventView, id: string): ListView => {
  const list = event.lists.find((candidate) => candidate.id === id);
  if (list === undefined) throw new Error(`no list ${id}`);
  return list;
};
const ids = (items: readonly ItemView[]): string[] => items.map((item) => item.id);

describe('focusMode', () => {
  it('null is the first visit, the sentinel is the overview, a known list id focuses it', () => {
    const event = view();
    expect(focusMode(null, event)).toEqual({ kind: 'first-visit' });
    expect(focusMode(ALL_LISTS, event)).toEqual({ kind: 'overview' });
    expect(focusMode('C', event)).toEqual({ kind: 'list', listId: 'C' });
  });

  it('a focused list that no longer exists resolves to the overview', () => {
    expect(focusMode('u-gone-1', view())).toEqual({ kind: 'overview' });
  });
});

describe('visibleActive', () => {
  it('hides done rows only under Hide done; Waiting is never part of it', () => {
    const list = listOf(withStatus({ C1: 'done', C2: 'later', C3: 'done' }), 'C');
    expect(ids(visibleActive(list, false)).slice(0, 3)).toEqual(['C1', 'C3', 'C4']);
    expect(ids(visibleActive(list, true)).slice(0, 2)).toEqual(['C4', 'C5']);
    expect(ids(visibleActive(list, true))).not.toContain('C2');
  });
});

describe('mapMove', () => {
  const list = listOf(view(), 'C'); // C1..C10 in order
  const visible = ids(list.active);

  it('onMove([2], 0) moves the third row to the front', () => {
    expect(mapMove(list, visible, [2], 0)).toEqual({ itemId: 'C3', toIndex: 0 });
  });

  it('S2: destination is pre-removal, so moving down by one needs destination + 2 and the end is length', () => {
    expect(mapMove(list, visible, [0], 2)).toEqual({ itemId: 'C1', toIndex: 1 });
    expect(mapMove(list, visible, [0], visible.length)).toEqual({ itemId: 'C1', toIndex: visible.length - 1 });
    expect(mapMove(list, visible, [1], 4)).toEqual({ itemId: 'C2', toIndex: 3 });
  });

  it('a drop where the row already is, a multi-row drag and out-of-range input are ignored', () => {
    expect(mapMove(list, visible, [2], 2)).toBeNull();
    expect(mapMove(list, visible, [2], 3)).toBeNull();
    expect(mapMove(list, visible, [visible.length - 1], visible.length)).toBeNull();
    expect(mapMove(list, visible, [1, 2], 0)).toBeNull();
    expect(mapMove(list, visible, [], 0)).toBeNull();
    expect(mapMove(list, visible, [20], 0)).toBeNull();
    expect(mapMove(list, visible, [2], 99)).toBeNull();
    expect(mapMove(list, visible, [2], -1)).toBeNull();
  });

  it('D11: under Hide done the visible neighbour decides, not the native index', () => {
    // C1 and C2 done and hidden: the native list shows C3..C10, so native index 0 is C3.
    const event = withStatus({ C1: 'done', C2: 'done' });
    const c = listOf(event, 'C');
    const shown = ids(visibleActive(c, true));
    expect(shown[0]).toBe('C3');
    // C5 (native 2) dropped before C3 (native 0) lands before C3 in the full section: index 2 (after C1, C2).
    expect(mapMove(c, shown, [2], 0)).toEqual({ itemId: 'C5', toIndex: 2 });
    // C3 (native 0) dropped at the end lands after C10, the last visible row.
    expect(mapMove(c, shown, [0], shown.length)).toEqual({ itemId: 'C3', toIndex: 9 });
    // Dropping C4 before C5 (its own next neighbour) changes nothing.
    expect(mapMove(c, shown, [1], 2)).toBeNull();
  });

  it('a hidden done row between the neighbours does not make a no-op move: it lands before the neighbour', () => {
    const c = listOf(withStatus({ C2: 'done' }), 'C'); // C1 C2(hidden) C3 ...
    const shown = ids(visibleActive(c, true)); // C1 C3 C4 ...
    // C4 dropped before C3 (native 1): full section C1 C2 C4 C3 ..., so toIndex 2.
    expect(mapMove(c, shown, [2], 1)).toEqual({ itemId: 'C4', toIndex: 2 });
  });

  it('a Waiting item can never be targeted', () => {
    const c = listOf(withStatus({ C2: 'later' }), 'C');
    const waitingIds = ids(c.waiting);
    expect(waitingIds).toEqual(['C2']);
    expect(mapMove(c, waitingIds, [0], 1)).toBeNull();
    expect(mapMove(c, ['C2', ...ids(c.active)], [0], 3)).toBeNull();
    expect(mapMove(c, ids(c.active), [1], 99)).toBeNull();
  });
});

describe('moveStep', () => {
  const list = listOf(view(), 'C');

  it('moves one visible step up or down', () => {
    expect(moveStep(list, 'C3', 'up', false)).toEqual({ itemId: 'C3', toIndex: 1 });
    expect(moveStep(list, 'C3', 'down', false)).toEqual({ itemId: 'C3', toIndex: 3 });
  });

  it('both ends return null', () => {
    expect(moveStep(list, 'C1', 'up', false)).toBeNull();
    expect(moveStep(list, 'C10', 'down', false)).toBeNull();
  });

  it('skips hidden done rows and refuses Waiting rows', () => {
    const c = listOf(withStatus({ C2: 'done', C5: 'later' }), 'C');
    expect(moveStep(c, 'C3', 'up', true)).toEqual({ itemId: 'C3', toIndex: 0 }); // C1 is the visible neighbour above
    expect(moveStep(c, 'C1', 'down', true)).toEqual({ itemId: 'C1', toIndex: 2 }); // lands before C4, after hidden C2 and C3
    expect(moveStep(c, 'C5', 'up', false)).toBeNull();
    expect(moveStep(c, 'nope', 'up', false)).toBeNull();
  });
});

describe('rowActions', () => {
  const item = listOf(view(), 'C').active[0];

  it('puts Delete outermost on the trailing edge and Later or Restore on the leading edge', () => {
    expect(rowActions(item, 'active', false)).toEqual({ leading: ['later'], trailing: ['delete', 'edit'] });
    expect(rowActions(item, 'waiting', false)).toEqual({ leading: ['restore'], trailing: ['delete', 'edit'] });
  });

  it('adds Move up and Move down for a screen reader on active rows only', () => {
    expect(rowActions(item, 'active', true).trailing).toEqual(['delete', 'edit', 'moveUp', 'moveDown']);
    expect(rowActions(item, 'waiting', true).trailing).toEqual(['delete', 'edit']);
  });
});

describe('displayId and toastText', () => {
  const event = view();
  const c5 = event.itemsById.C5;
  const user: ItemView = { ...c5, id: 'u-7k2q-lq3k9z', label: 'Grandparents with cousins' };

  it('seed ids show, user ids do not', () => {
    expect(displayId(c5)).toBe('C5');
    expect(displayId(event.itemsById.A1)).toBe('A1');
    expect(displayId(user)).toBeNull();
  });

  it('follows the D16 copy for seed items', () => {
    expect(toastText('done', c5)).toBe('C5 done');
    expect(toastText('reopened', c5)).toBe('C5 reopened');
    expect(toastText('later', event.itemsById.C4)).toBe('C4 moved to Waiting');
    expect(toastText('restored', event.itemsById.C4)).toBe('C4 restored');
    expect(toastText('deleted', event.itemsById.C4)).toBe('Deleted C4 · Full wedding party');
    expect(toastText('moved', event.itemsById.C3)).toBe('Moved C3');
    expect(toastText('saved', event.itemsById.A2)).toBe('Saved A2');
    expect(toastText('added', user)).toBe('Added Grandparents with cousins');
  });

  it('a user item without a display id uses its label', () => {
    expect(toastText('done', user)).toBe('Grandparents with cousins done');
    expect(toastText('deleted', user)).toBe('Deleted Grandparents with cousins');
  });
});

describe('rowAccessibilityLabel', () => {
  const base = view().itemsById.C1;

  it('reads id, label, people and status', () => {
    expect(rowAccessibilityLabel(base, 'active')).toBe("C1 Both sets of parents, Sam's parents, Alex's parents, open");
  });

  it('names the other phone by initial, and this phone as "this phone"', () => {
    const byOther: ItemView = { ...base, status: 'done', statusBy: OTHER, statusInitial: 'W', statusBySelf: false };
    const bySelf: ItemView = { ...base, status: 'done', statusBy: SELF, statusInitial: 'D', statusBySelf: true };
    expect(rowAccessibilityLabel(byOther, 'active')).toBe(
      "C1 Both sets of parents, Sam's parents, Alex's parents, done, checked by W",
    );
    expect(rowAccessibilityLabel(bySelf, 'active')).toBe(
      "C1 Both sets of parents, Sam's parents, Alex's parents, done, checked on this phone",
    );
  });

  it('an unnamed other phone and a Waiting row still read sensibly', () => {
    const unnamed: ItemView = { ...base, status: 'later', statusBy: OTHER, statusInitial: null, statusBySelf: false };
    expect(rowAccessibilityLabel(unnamed, 'waiting')).toContain('in Waiting, checked on the other phone');
    const noPeople: ItemView = { ...base, people: null };
    expect(rowAccessibilityLabel(noPeople, 'active')).toBe('C1 Both sets of parents, open');
  });
});

describe('overviewCard', () => {
  it('shows the next open shot, with a waiting suffix', () => {
    const event = withStatus({ A1: 'done', A2: 'done', A3: 'later' });
    const card = overviewCard(listOf(event, 'A'));
    expect(card.heading).toBe('A · Bride-side photos');
    expect(card.meta).toBe('1:00 · Lakeside Lodge');
    expect(card.progress).toBe('2/5');
    expect(card.pct).toBeCloseTo((2 / 5) * 100);
    expect(card.next).toBe('Next: A4 Grandparents · 1 waiting');
    expect(card.nextTone).toBe('text');
    expect(card.aria).toContain('2/5 done');
  });

  it('G5: a done C4 does not stay "next"', () => {
    const card = overviewCard(listOf(withStatus({ C1: 'done', C2: 'done', C3: 'done', C4: 'done' }), 'C'));
    expect(card.next).toBe('Next: C5 Couple portraits');
  });

  it('says "N waiting on someone" in the later tone when only Waiting rows are left', () => {
    const c = listOf(view(), 'C');
    const everything = Object.fromEntries(c.active.map((item) => [item.id, 'done' as const]));
    const event = withStatus({ ...everything, C3: 'later', C4: 'later' });
    const card = overviewCard(listOf(event, 'C'));
    expect(card.next).toBe('2 waiting on someone');
    expect(card.nextTone).toBe('later');
  });

  it('says "All done" in gold when nothing is open or waiting', () => {
    const c = listOf(view(), 'C');
    const event = withStatus(Object.fromEntries(c.active.map((item) => [item.id, 'done' as const])));
    const card = overviewCard(listOf(event, 'C'));
    expect(card).toMatchObject({ next: 'All done', nextTone: 'accent', pct: 100, progress: '10/10' });
  });

  it('uses the note when a list has no time or place, and no id prefix for user lists', () => {
    expect(overviewCard(listOf(view(), 'X')).meta).toBe('From the day schedule');
    const userList: ListView = { ...listOf(view(), 'X'), id: 'u-1234-abc', title: 'Cake', note: null, active: [], waiting: [], done: 0, total: 0, nextOpen: null };
    const card = overviewCard(userList);
    expect(card).toMatchObject({ heading: 'Cake', meta: '', next: 'No shots yet', pct: 0 });
  });
});

describe('switcherSegments', () => {
  it('has All plus one segment per list with done/total counts and the selected one flagged', () => {
    const segments = switcherSegments(withStatus({ C1: 'done' }), 'C');
    expect(segments.map((s) => s.key)).toEqual([ALL_LISTS, 'A', 'B', 'C', 'X']);
    expect(segments.map((s) => s.label)).toEqual(['All', 'A', 'B', 'C', 'X']);
    expect(segments[0].count).toBe('1/25');
    expect(segments.find((s) => s.key === 'C')).toMatchObject({ count: '1/10', selected: true });
    expect(segments.filter((s) => s.selected)).toHaveLength(1);
  });

  it('labels a user list by the first 3 characters of its title', () => {
    const event = view();
    const withUser: EventView = {
      ...event,
      lists: [...event.lists, { ...event.lists[0], id: 'u-aaaa-1', title: 'Cake cutting' }],
    };
    expect(switcherSegments(withUser, ALL_LISTS).at(-1)?.label).toBe('Cak');
    expect(switcherSegments(withUser, ALL_LISTS)[0].selected).toBe(true);
  });
});

describe('defaultAddListId', () => {
  it('G8: the focused list wins; from the overview or first visit the default is X on the sample event', () => {
    const event = view();
    expect(defaultAddListId({ kind: 'list', listId: 'B' }, event)).toBe('B');
    expect(defaultAddListId({ kind: 'overview' }, event)).toBe('X');
    expect(defaultAddListId({ kind: 'first-visit' }, event)).toBe('X');
  });

  it('falls back to the first list when there is no X, and to an empty id with no lists', () => {
    const event = view();
    const noX: EventView = { ...event, lists: event.lists.filter((list) => list.id !== 'X') };
    expect(defaultAddListId({ kind: 'overview' }, noX)).toBe('A');
    expect(defaultAddListId({ kind: 'list', listId: 'gone' }, noX)).toBe('A');
    expect(defaultAddListId({ kind: 'overview' }, { ...event, lists: [] })).toBe('');
  });
});

describe('mapReorder', () => {
  const list = listOf(view(), 'C');
  const visible = ids(list.active);

  it('reorderable-list reports the final index, so moving down lands after the target and up lands before it', () => {
    expect(mapReorder(list, visible, 0, 1)).toEqual({ itemId: 'C1', toIndex: 1 });
    expect(mapReorder(list, visible, 1, 3)).toEqual({ itemId: 'C2', toIndex: 3 });
    expect(mapReorder(list, visible, 2, 0)).toEqual({ itemId: 'C3', toIndex: 0 });
    expect(mapReorder(list, visible, 4, 3)).toEqual({ itemId: 'C5', toIndex: 3 });
  });

  it('dropping on the same index changes nothing', () => {
    expect(mapReorder(list, visible, 3, 3)).toBeNull();
  });

  it('moving to the last visible slot lands after the last row', () => {
    expect(mapReorder(list, visible, 0, visible.length - 1)).toEqual({ itemId: 'C1', toIndex: visible.length - 1 });
  });

  it('D11: under Hide done the visible neighbour decides', () => {
    const c = listOf(withStatus({ C1: 'done', C2: 'done' }), 'C');
    const shown = ids(visibleActive(c, true)); // C3..C10
    expect(mapReorder(c, shown, 2, 0)).toEqual({ itemId: 'C5', toIndex: 2 });
    expect(mapReorder(c, shown, 0, shown.length - 1)).toEqual({ itemId: 'C3', toIndex: 9 });
  });
});

describe('swipeOutcome', () => {
  const width = 390;

  it('a short drag either way is none', () => {
    expect(swipeOutcome(0, width)).toBe('none');
    expect(swipeOutcome(LEADING_DRAWER_WIDTH / 2, width)).toBe('none');
    expect(swipeOutcome(-TRAILING_DRAWER_WIDTH / 2, width)).toBe('none');
  });

  it('past half the drawer opens it', () => {
    expect(swipeOutcome(LEADING_DRAWER_WIDTH / 2 + 1, width)).toBe('open');
    expect(swipeOutcome(-(TRAILING_DRAWER_WIDTH / 2 + 1), width)).toBe('open');
  });

  it('a leading swipe past max(half the row, 200 pt) is full', () => {
    expect(swipeOutcome(200, width)).toBe('open'); // half of 390 is 195, the 200 floor is not exceeded yet
    expect(swipeOutcome(201, width)).toBe('full');
    expect(swipeOutcome(300, 800)).toBe('open'); // half of 800 is 400
    expect(swipeOutcome(401, 800)).toBe('full');
  });

  it('a trailing swipe is never full', () => {
    expect(swipeOutcome(-390, width)).toBe('open');
  });
});

describe('rowAccessibilityActions', () => {
  it('an active row offers Later, Edit, Delete, Move up and Move down, in that order', () => {
    expect(rowAccessibilityActions('active')).toEqual([
      { name: 'later', label: 'Later' },
      { name: 'edit', label: 'Edit' },
      { name: 'delete', label: 'Delete' },
      { name: 'moveUp', label: 'Move up' },
      { name: 'moveDown', label: 'Move down' },
    ]);
  });

  it('a Waiting row offers Restore, Edit and Delete and no Move, because Waiting rows cannot be reordered', () => {
    expect(rowAccessibilityActions('waiting').map((a) => a.name)).toEqual(['restore', 'edit', 'delete']);
  });
});

describe('waitingHeaderVisible', () => {
  // Viewport 600 pt tall, header 40 pt tall.
  it('is false while the whole header is below the viewport', () => {
    expect(waitingHeaderVisible(0, 600, 900, 40)).toBe(false);
    expect(waitingHeaderVisible(0, 600, 600, 40)).toBe(false); // starts exactly at the bottom edge
  });

  it('is true as soon as any part of the header is inside the viewport', () => {
    expect(waitingHeaderVisible(0, 600, 599, 40)).toBe(true);
    expect(waitingHeaderVisible(500, 600, 900, 40)).toBe(true);
  });

  it('is true while the header is fully inside', () => {
    expect(waitingHeaderVisible(300, 600, 500, 40)).toBe(true);
  });

  it('is true while a sliver is still showing above and false once it has scrolled out', () => {
    expect(waitingHeaderVisible(539, 600, 500, 40)).toBe(true); // 1 pt of the header left
    expect(waitingHeaderVisible(540, 600, 500, 40)).toBe(false); // bottom edge exactly at the top of the viewport
    expect(waitingHeaderVisible(800, 600, 500, 40)).toBe(false);
  });

  it('is false before the viewport is measured', () => {
    expect(waitingHeaderVisible(0, 0, 0, 40)).toBe(false);
  });
});

describe('waitingScrollTarget', () => {
  it('puts the Waiting header at the top when the footer fills the viewport: content height minus the footer height', () => {
    expect(waitingScrollTarget(2000, 700, 600)).toBe(1300);
  });

  it('never scrolls past the end of the content, so a short footer stops at the bottom', () => {
    expect(waitingScrollTarget(2000, 100, 600)).toBe(1400);
    expect(waitingScrollTarget(2000, 300, 600)).toBe(1400);
  });

  it('never goes negative when the content fits the viewport', () => {
    expect(waitingScrollTarget(500, 100, 600)).toBe(0);
  });
});
