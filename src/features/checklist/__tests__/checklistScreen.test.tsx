import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import ChecklistScreen from '../../../../app/(tabs)/checklist';
import sampleEventJson from '../../../../content/events/sample/event.json';
import { changedKeys } from '../../../domain/crdt';
import { makeCtx, tinySeed } from '../../../domain/__fixtures__/domainFixtures';
import { setDeviceName, setStatus } from '../../../domain/eventDoc';
import type { EventSeed } from '../../../domain/types';
import { createDocsStore, type DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';
import { getDefaultFilterPanelStore } from '../../../ui/FilterPanelStore';
import { ALL_LISTS } from '../checklistActions';
import { pressSwipeAction } from '../__fixtures__/swiftUiMock';

jest.mock('../../../pack', () => {
  const seed = jest.requireActual('../../../../content/events/sample/event.json') as EventSeed;
  return { ...jest.requireActual('../../../pack'), ACTIVE_EVENT_ID: seed.eventId, activeEventSeed: seed };
});
jest.mock('@expo/ui/swift-ui', () => jest.requireActual('../__fixtures__/swiftUiMock').swiftUi);
jest.mock('@expo/ui/swift-ui/modifiers', () => jest.requireActual('../__fixtures__/swiftUiMock').modifiers);

const sampleSeed = sampleEventJson as unknown as EventSeed;

async function mount(opts: { seed?: EventSeed; prepare?: (store: DocsStore) => void } = {}): Promise<DocsStore> {
  const store = createDocsStore({ kv: createMemoryKvStore(), seed: opts.seed ?? sampleSeed });
  opts.prepare?.(store);
  await renderRouter(
    {
      index: () => (
        <DocsProvider store={store}>
          <ChecklistScreen />
        </DocsProvider>
      ),
    },
    { initialUrl: '/' },
  );
  return store;
}

const press = async (testID: string): Promise<void> => {
  await fireEvent.press(screen.getByTestId(testID));
};

/** The row test ids of one native ForEach, in order. */
const rowIds = (section: 'foreach-active' | 'foreach-waiting' = 'foreach-active'): string[] =>
  within(screen.getByTestId(section))
    .queryAllByTestId(/^row-/)
    .map((el) => String(el.props.testID));

const focus = (store: DocsStore, listId: string): void => store.updateUi({ focusListId: listId });
const toastText = (): string | null =>
  screen.queryByTestId('toast') === null ? null : String(within(screen.getByTestId('toast')).getAllByText(/./)[0].props.children);
/** The label is a nested Text and the strikethrough sits on the outer one, so walk up from the matched inner Text. */
const isStruck = (el: ReturnType<typeof screen.getByText>): boolean => {
  for (let node: typeof el | null = el; node !== null; node = node.parent) {
    if (StyleSheet.flatten(node.props.style)?.textDecorationLine === 'line-through') return true;
  }
  return false;
};
const rowLabel = (rowTestID: string): string => String(screen.getByTestId(rowTestID).props.accessibilityLabel);

describe('overview and focus', () => {
  it('first visit shows four cards and the switcher with All selected, and no hint; the subtitle counts all lists', async () => {
    await mount();
    expect(screen.getByTestId('checklist-title')).toHaveTextContent('Checklist');
    expect(screen.getByTestId('checklist-subtitle')).toHaveTextContent('0/25 done · Sam & Alex');
    expect(screen.queryByTestId('overview-hint')).toBeNull();
    expect(screen.queryByText('Tap a list to focus it')).toBeNull();
    expect(screen.getByTestId('switcher-all').props.accessibilityState.selected).toBe(true);
    for (const id of ['A', 'B', 'C', 'X']) expect(screen.getByTestId(`overview-card-${id}`)).toBeTruthy();
    expect(screen.queryByTestId('native-list')).toBeNull();
  });

  it('focusing A shows only A items and A progress, with the switcher and A selected', async () => {
    const store = await mount();
    await press('overview-card-A');
    expect(screen.getByTestId('checklist-title')).toHaveTextContent('List A');
    expect(screen.getByTestId('checklist-subtitle')).toHaveTextContent('Bride-side photos');
    const ids = rowIds();
    expect(ids.length).toBe(5);
    expect(ids.every((id) => /^row-A\d+$/.test(id))).toBe(true);
    expect(screen.getByTestId('list-progress')).toHaveTextContent('0/5');
    expect(screen.getByTestId('list-meta')).toHaveTextContent(/1:00 · Lakeside Lodge/);
    expect(screen.queryByTestId('overview-hint')).toBeNull();
    expect(screen.getByTestId('switcher-A').props.accessibilityState.selected).toBe(true);
    expect(store.getSnapshot().ui.focusListId).toBe('A');
  });

  it('List C shows its note under the meta line', async () => {
    await mount({ prepare: (s) => focus(s, 'C') });
    expect(screen.getByTestId('checklist-subtitle')).toHaveTextContent('Combined family photos');
    expect(screen.getByTestId('list-meta')).toHaveTextContent(/4:30 · The Garden Venue.*Every photo includes Sam & Alex\./);
    expect(screen.getByTestId('list-progress')).toHaveTextContent('0/10');
  });

  it('D5: All from the switcher shows the overview with the switcher and no first-visit hint', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'C') });
    await press('switcher-all');
    expect(store.getSnapshot().ui.focusListId).toBe(ALL_LISTS);
    expect(screen.getByTestId('checklist-title')).toHaveTextContent('Checklist');
    expect(screen.queryByTestId('overview-hint')).toBeNull();
    expect(screen.getByTestId('switcher-all').props.accessibilityState.selected).toBe(true);
  });

  it('a focused list that no longer exists resolves to the overview', async () => {
    await mount({ prepare: (s) => focus(s, 'u-gone-1') });
    expect(screen.getByTestId('checklist-title')).toHaveTextContent('Checklist');
    expect(screen.getByTestId('overview-card-A')).toBeTruthy();
  });

  it('overview cards show the next shot, with the waiting suffix', async () => {
    await mount({
      prepare: (s) => {
        s.actions.toggleDone('C1');
        s.actions.setStatus('C2', 'later');
      },
    });
    expect(within(screen.getByTestId('overview-card-C')).getByText('Next: C3 Extended family · 1 waiting')).toBeTruthy();
    expect(within(screen.getByTestId('overview-card-C')).getByText('1/10')).toBeTruthy();
  });

  it('focus change clears the toast', async () => {
    await mount({ prepare: (s) => focus(s, 'A') });
    await press('row-A1');
    expect(toastText()).toBe('A1 done');
    await press('switcher-B');
    await waitFor(() => expect(screen.queryByTestId('toast')).toBeNull()); // after the exit fade
  });
});

describe('row gestures', () => {
  it('G1: tap toggles done and again reverts, with a toast each time', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await press('row-A1');
    expect(store.getSnapshot().event.itemsById.A1.status).toBe('done');
    expect(toastText()).toBe('A1 done');
    expect(rowLabel('row-A1')).toContain('done, checked on this phone');
    const struck = isStruck(within(screen.getByTestId('row-A1')).getByText(/Solo portraits/));
    expect(struck).toBe(true);
    expect(within(screen.getByTestId('row-A1')).getByText('sf:checkmark')).toBeTruthy();
    expect(screen.getByTestId('list-progress')).toHaveTextContent('1/5');

    await press('row-A1');
    expect(isStruck(within(screen.getByTestId('row-A1')).getByText(/Solo portraits/))).toBe(false);
    expect(store.getSnapshot().event.itemsById.A1.status).toBe('open');
    expect(toastText()).toBe('A1 reopened');
    expect(screen.getByTestId('list-progress')).toHaveTextContent('0/5');
  });

  it('G5: a new toast replaces the old one and Undo only undoes the latest', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'C') });
    await press('row-C4');
    await press('row-C5');
    expect(toastText()).toBe('C5 done');
    await press('toast-undo');
    expect(store.getSnapshot().event.itemsById.C5.status).toBe('open');
    expect(store.getSnapshot().event.itemsById.C4.status).toBe('done');
    await waitFor(() => expect(screen.queryByTestId('toast')).toBeNull());
  });

  it('G2: Later moves a row to Waiting and Restore brings it back open at its original position', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A2', 'Later');
    expect(toastText()).toBe('A2 moved to Waiting');
    expect(rowIds('foreach-waiting')).toEqual(['row-A2']);
    expect(rowIds()).not.toContain('row-A2');
    expect(screen.getByTestId('waiting-header')).toBeTruthy();
    expect(within(screen.getByTestId('waiting-header')).getByText('WAITING · 1')).toBeTruthy();

    await pressSwipeAction('row-A2', 'Restore');
    expect(toastText()).toBe('A2 restored');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
    const ids = rowIds();
    expect(ids.indexOf('row-A2')).toBe(ids.indexOf('row-A1') + 1);
    expect(ids.indexOf('row-A3')).toBe(ids.indexOf('row-A2') + 1);
    expect(screen.queryByTestId('foreach-waiting')).toBeNull();
  });

  it('D6: tapping a Waiting row marks it done', async () => {
    const store = await mount({ prepare: (s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); } });
    await press('row-A2');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('done');
    expect(toastText()).toBe('A2 done');
    expect(rowIds()).toContain('row-A2');
  });

  it('G3/G5: trailing Delete writes a tombstone, Undo clears it', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A4', 'Delete');
    expect(store.getSnapshot().eventDoc.registers['item/A4/deleted'].v).toBe(true);
    expect(rowIds()).not.toContain('row-A4');
    expect(toastText()).toBe('Deleted A4 · Grandparents');
    await press('toast-undo');
    expect(rowIds()).toContain('row-A4');
    expect(store.getSnapshot().eventDoc.registers['item/A4/deleted'].v).toBe(false);
  });

  it('G3: the leading group allows a full swipe and the trailing group does not; Delete is outermost', async () => {
    await mount({ prepare: (s) => focus(s, 'A') });
    const swipe = screen.getByTestId('swipe-row-A3');
    expect(within(swipe).getByTestId('swipe-leading').props.allowsFullSwipe).toBe(true);
    const trailing = within(swipe).getByTestId('swipe-trailing');
    expect(trailing.props.allowsFullSwipe).toBe(false);
    const labels = within(trailing).getAllByRole('button').map((b) => b.props.accessibilityLabel);
    expect(labels).toEqual(['Delete', 'Edit']);
  });

  it('S3: every row has deleteDisabled and Waiting rows moveDisabled; Waiting has no onMove', async () => {
    await mount({ prepare: (s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); } });
    const flags = (testID: string, name: string) =>
      (screen.getByTestId(testID).props.mockModifiers as { $type: string; args: unknown[] }[]).find((m) => m.$type === name)?.args[0];
    expect(flags('row-A1', 'deleteDisabled')).toBe(true);
    expect(flags('row-A1', 'moveDisabled')).toBe(false);
    expect(flags('row-A2', 'deleteDisabled')).toBe(true);
    expect(flags('row-A2', 'moveDisabled')).toBe(true);
    expect(screen.getByTestId('foreach-waiting').props.onMove).toBeUndefined();
    expect(screen.getByTestId('foreach-active').props.onMove).toBeInstanceOf(Function);
  });

  it('A10: the who-checked label names this phone or the other phone', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    const other = makeCtx('d-bbbb', () => Date.now() + 1000);
    let doc = setDeviceName(store.getSnapshot().eventDoc, other, 'Wife').doc;
    doc = setStatus(doc, other, 'A2', 'done').doc;
    await act(async () => {
      store.applyRemote({ event: doc.registers, poses: {} });
    });
    expect(rowLabel('row-A2')).toBe("A2 Parents, Sam's parents, done, checked by W");
    await press('row-A3');
    expect(rowLabel('row-A3')).toBe("A3 Siblings, Sam's siblings, done, checked on this phone");
  });
});

describe('D23b: who-checked disc', () => {
  const discLetters = (rowTestID: string): string[] =>
    within(screen.getByTestId(rowTestID))
      .queryAllByText(/^[A-Z]$/)
      .map((el) => String(el.props.children));

  it('a done row by an unnamed device renders no disc; once named, it renders its letter', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await press('row-A1');
    expect(store.getSnapshot().event.itemsById.A1.statusInitial).toBeNull();
    expect(discLetters('row-A1')).toEqual([]);
    expect(rowLabel('row-A1')).toContain('done, checked on this phone');

    await act(async () => {
      store.actions.setDeviceName('Devon');
    });
    expect(discLetters('row-A1')).toEqual(['D']);
    // A later row follows the same rule.
    await press('row-A2');
    await act(async () => {
      store.actions.setStatus('A2', 'later');
    });
    expect(discLetters('row-A2')).toEqual(['D']);
  });

  it('a later row by an unnamed device renders no disc', async () => {
    await mount({
      prepare: (s) => {
        focus(s, 'A');
        s.actions.setStatus('A3', 'later');
      },
    });
    expect(discLetters('row-A3')).toEqual([]);
  });
});

describe('G4 reorder', () => {
  it('onMove([2], 0) writes exactly one order, between the right neighbours', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    const before = store.getSnapshot().eventDoc.registers;
    await fireEvent(screen.getByTestId('foreach-active'), 'move', [2], 0);
    const after = store.getSnapshot().eventDoc.registers;
    expect(changedKeys(before, after).filter((k) => !k.endsWith('/deleted'))).toEqual(['item/A3/order']);
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'A')?.active.slice(0, 3).map((i) => i.id)).toEqual(['A3', 'A1', 'A2']);
    expect(toastText()).toBe('Moved A3');
    expect(rowIds().slice(0, 3)).toEqual(['row-A3', 'row-A1', 'row-A2']);
  });

  it('S2: onMove([0], length) moves the first row to the end', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'C') });
    await fireEvent(screen.getByTestId('foreach-active'), 'move', [0], 10);
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.at(-1)?.id).toBe('C1');
  });

  it('a drop where the row already is writes nothing', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'C') });
    const before = store.getSnapshot().eventDoc;
    await fireEvent(screen.getByTestId('foreach-active'), 'move', [2], 3);
    expect(store.getSnapshot().eventDoc).toBe(before);
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('D11: under Hide done the native indices are the visible ones', async () => {
    const store = await mount({
      prepare: (s) => {
        focus(s, 'C');
        s.actions.toggleDone('C1');
        s.actions.toggleDone('C2');
        s.updateUi({ hideDone: true });
      },
    });
    expect(rowIds()[0]).toBe('row-C3');
    await fireEvent(screen.getByTestId('foreach-active'), 'move', [2], 0); // C5 above C3
    const order = store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.map((i) => i.id);
    expect(order?.slice(0, 4)).toEqual(['C1', 'C2', 'C5', 'C3']);
  });

  it('A20: with a screen reader on, Move up and Move down are trailing buttons and write one order', async () => {
    // RN's jest setup already makes this a mock function, so spyOn returns it and restoreAllMocks would not undo the value.
    const screenReader = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    try {
      const store = await mount({ prepare: (s) => focus(s, 'C') });
      await act(async () => {});
      const trailing = within(screen.getByTestId('swipe-row-C3')).getByTestId('swipe-trailing');
      expect(within(trailing).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Delete', 'Edit', 'Move up', 'Move down']);
      await pressSwipeAction('row-C3', 'Move down');
      expect(store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.slice(2, 4).map((i) => i.id)).toEqual(['C4', 'C3']);
      expect(toastText()).toBe('Moved C3');
    } finally {
      screenReader.mockResolvedValue(false);
    }
  });

  it('without a screen reader there are no Move buttons', async () => {
    await mount({ prepare: (s) => focus(s, 'C') });
    const trailing = within(screen.getByTestId('swipe-row-C3')).getByTestId('swipe-trailing');
    expect(within(trailing).queryByLabelText('Move up')).toBeNull();
  });
});

describe('Hide done', () => {
  it('hides done rows but keeps the list progress; the switch lives on the Event screen, so the panel has none', async () => {
    const store = await mount({ prepare: (s) => { focus(s, 'C'); s.actions.toggleDone('C1'); s.actions.toggleDone('C2'); } });
    expect(screen.queryByTestId('toggle-hide-done')).toBeNull();
    await act(async () => store.updateUi({ hideDone: true }));
    expect(rowIds()).not.toContain('row-C1');
    expect(rowIds()).toContain('row-C3');
    expect(screen.getByTestId('list-progress')).toHaveTextContent('2/10');
    await act(async () => store.updateUi({ hideDone: false }));
    expect(rowIds()).toContain('row-C1');
  });
});

describe('filter panel', () => {
  // The collapsed choice is a process-wide store, so put it back for the tests that follow.
  afterEach(() => getDefaultFilterPanelStore('checklist').set(false));

  it('the switcher sits in the shared FilterPanel, and collapsing it keeps the switcher out of reach but mounted', async () => {
    await mount({ prepare: (s) => focus(s, 'C') });
    expect(screen.getByTestId('filter-panel')).toBeTruthy();
    expect(within(screen.getByTestId('filter-panel-content')).getByTestId('switcher-C')).toBeTruthy();
    await press('filter-panel-grabber');
    expect(screen.getByTestId('filter-panel-grabber').props.accessibilityState.expanded).toBe(false);
  });
});

describe('Waiting pill and anchor', () => {
  const withWaiting = (s: DocsStore): void => {
    focus(s, 'A');
    s.actions.setStatus('A2', 'later');
  };

  it('shows while the Waiting header is off screen, hides on appear, and its tap jumps to the header', async () => {
    await mount({ prepare: withWaiting });
    expect(screen.getByTestId('waiting-pill')).toBeTruthy();
    expect(screen.getByTestId('waiting-pill').props.accessibilityLabel).toBe('1 waiting below. Jump to Waiting');
    await fireEvent(screen.getByTestId('waiting-header'), 'mockAppear');
    await waitFor(() => expect(screen.queryByTestId('waiting-pill')).toBeNull()); // after the exit fade
    await fireEvent(screen.getByTestId('waiting-header'), 'mockDisappear');
    expect(screen.getByTestId('waiting-pill')).toBeTruthy();

    await press('waiting-pill');
    expect(screen.getByTestId('native-list').props.mockScrollState.get()).toBe('waiting-header');
  });

  it('returns after the last Waiting row is restored while its header is on screen and another row is deferred', async () => {
    await mount({ prepare: withWaiting });
    await fireEvent(screen.getByTestId('waiting-header'), 'mockAppear');
    await waitFor(() => expect(screen.queryByTestId('waiting-pill')).toBeNull());
    // The Waiting Section unmounts while visible, and SwiftUI sends no onDisappear for it.
    await pressSwipeAction('row-A2', 'Restore');
    expect(screen.queryByTestId('waiting-header')).toBeNull();
    await pressSwipeAction('row-A3', 'Later');
    expect(screen.getByTestId('waiting-pill')).toBeTruthy();
  });

  it('is absent without Waiting rows', async () => {
    await mount({ prepare: (s) => focus(s, 'A') });
    expect(screen.queryByTestId('waiting-pill')).toBeNull();
    expect(screen.queryByTestId('waiting-header')).toBeNull();
  });

  it('rides above a visible toast', async () => {
    await mount({ prepare: withWaiting });
    // The lift itself is a native-driver translateY (not observable in Jest); here we pin the static layout wiring:
    // the toast floats one gap above the panel, and the pill's base is the same line (the lift then stacks it above the toast).
    const bottomOf = (testID: string): number => Number(StyleSheet.flatten(screen.getByTestId(testID).props.style).bottom);
    await press('row-A1');
    expect(bottomOf('toast')).toBe(bottomOf('waiting-pill-anchor'));
  });

  it('G6: a valid stored anchor is handed to the native list on mount', async () => {
    const store = await mount({ prepare: (s) => { focus(s, 'C'); s.updateUi({ checklistAnchorItemId: 'C5' }); } });
    expect(screen.getByTestId('native-list').props.mockScrollState.get()).toBe('C5');
    expect(store.getSnapshot().ui.checklistAnchorItemId).toBe('C5');
  });

  it.each([
    ['tombstoned', (s: DocsStore) => s.actions.deleteItem('C5')],
    ['moved to another list', (s: DocsStore) => s.actions.editItem('C5', { listId: 'A' })],
    ['hidden by Hide done', (s: DocsStore) => { s.actions.toggleDone('C5'); s.updateUi({ hideDone: true }); }],
  ])('G6: a stored anchor that is %s starts at the top and is cleared', async (_name, breakAnchor) => {
    const store = await mount({
      prepare: (s) => {
        focus(s, 'C');
        s.updateUi({ checklistAnchorItemId: 'C5' });
        breakAnchor(s);
      },
    });
    expect(screen.getByTestId('native-list').props.mockScrollState.get()).toBeNull();
    expect(store.getSnapshot().ui.checklistAnchorItemId).toBeNull();
  });

  it('records the scrolled-to row after 300 ms, ignoring the Waiting header id', async () => {
    jest.useFakeTimers();
    try {
      const store = await mount({ prepare: withWaiting });
      const list = screen.getByTestId('native-list');
      await act(async () => {
        list.props.onMockScrollChange('A3');
        list.props.onMockScrollChange('A4');
        jest.advanceTimersByTime(299);
      });
      expect(store.getSnapshot().ui.checklistAnchorItemId).toBeNull();
      await act(async () => {
        jest.advanceTimersByTime(2);
      });
      expect(store.getSnapshot().ui.checklistAnchorItemId).toBe('A4');
      await act(async () => {
        list.props.onMockScrollChange('waiting-header');
        jest.advanceTimersByTime(400);
      });
      expect(store.getSnapshot().ui.checklistAnchorItemId).toBe('A4');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('item sheet', () => {
  it('add item lands in the focused list, at the end, and turns Hide done off', async () => {
    const store = await mount({ prepare: (s) => { focus(s, 'C'); s.updateUi({ hideDone: true }); } });
    await press('btn-add-shot');
    expect(screen.getByTestId('sheet-item')).toBeTruthy();
    expect(within(screen.getByTestId('sheet-item')).getByText('Add shot')).toBeTruthy();
    expect(screen.getByTestId('item-list-C').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('item-list-title')).toHaveTextContent('Combined family photos');
    expect(screen.getByTestId('sheet-save').props.accessibilityState.disabled).toBe(true);

    await fireEvent.changeText(screen.getByTestId('item-label'), 'Grandparents with all cousins');
    expect(screen.getByTestId('sheet-save').props.accessibilityState.disabled).toBe(false);
    await press('sheet-save');

    const c = store.getSnapshot().event.lists.find((l) => l.id === 'C');
    expect(c?.active.at(-1)?.label).toBe('Grandparents with all cousins');
    expect(store.getSnapshot().ui.hideDone).toBe(false);
    expect(rowIds().at(-1)).toMatch(/^row-u-/);
    expect(toastText()).toBe('Added Grandparents with all cousins');
    expect(screen.queryByTestId('sheet-item')).toBeNull();

    await press('toast-undo');
    expect(rowIds().some((id) => id.startsWith('row-u-'))).toBe(false);
  });

  it('Add shot from the overview defaults to the first list on a seed without X, and focuses the target list', async () => {
    const store = await mount({ seed: tinySeed });
    await press('btn-add-shot');
    expect(screen.getByTestId('item-list-A').props.accessibilityState.selected).toBe(true);
    await press('item-list-B');
    expect(screen.getByTestId('item-list-title')).toHaveTextContent('Groom-side photos');
    await fireEvent.changeText(screen.getByTestId('item-label'), '  Cousins  ');
    await fireEvent.changeText(screen.getByTestId('item-people'), 'Sam');
    await press('sheet-save');
    expect(store.getSnapshot().ui.focusListId).toBe('B');
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'B')?.active.at(-1)).toMatchObject({ label: 'Cousins', people: 'Sam' });
  });

  it('Add shot from the sample overview defaults to X', async () => {
    await mount();
    await press('btn-add-shot');
    expect(screen.getByTestId('item-list-X').props.accessibilityState.selected).toBe(true);
  });

  it('edit changes only the changed fields and toasts "Saved A3"', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A3', 'Edit');
    expect(within(screen.getByTestId('sheet-item')).getByText('Edit A3')).toBeTruthy();
    expect(screen.getByTestId('item-label').props.value).toBe('Siblings');
    expect(screen.getByTestId('item-list-A').props.accessibilityState.selected).toBe(true);
    const before = store.getSnapshot().eventDoc.registers;
    await fireEvent.changeText(screen.getByTestId('item-people'), 'Guest A and Guest B');
    await press('sheet-save');
    expect(changedKeys(before, store.getSnapshot().eventDoc.registers)).toEqual(['item/A3/deleted', 'item/A3/people']);
    expect(rowLabel('row-A3')).toContain('Guest A and Guest B');
    expect(toastText()).toBe('Saved A3');
  });

  it('saving an edit with nothing changed writes nothing and shows no toast', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A3', 'Edit');
    const before = store.getSnapshot().eventDoc;
    await press('sheet-save');
    expect(store.getSnapshot().eventDoc).toBe(before);
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.queryByTestId('sheet-item')).toBeNull();
  });

  it('moving an item to another list puts it at that list end', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A3', 'Edit');
    await press('item-list-X');
    await press('sheet-save');
    expect(rowIds()).not.toContain('row-A3');
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'X')?.active.at(-1)?.id).toBe('A3');
    await press('switcher-X');
    expect(rowIds().at(-1)).toBe('row-A3');
  });

  it('Delete shot in the sheet closes it, tombstones the item and offers Undo', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    await pressSwipeAction('row-A5', 'Edit');
    await press('item-delete');
    expect(screen.queryByTestId('sheet-item')).toBeNull();
    expect(store.getSnapshot().eventDoc.registers['item/A5/deleted'].v).toBe(true);
    expect(toastText()).toBe('Deleted A5 · Wedding party');
    await press('toast-undo');
    expect(rowIds()).toContain('row-A5');
  });

  it('the sheet shows no Delete in add mode and Cancel closes without writing', async () => {
    const store = await mount({ prepare: (s) => focus(s, 'A') });
    const before = store.getSnapshot().eventDoc;
    await press('btn-add-shot');
    expect(screen.queryByTestId('item-delete')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('item-label'), 'Nope');
    await press('sheet-cancel');
    expect(screen.queryByTestId('sheet-item')).toBeNull();
    expect(store.getSnapshot().eventDoc).toBe(before);
    await press('btn-add-shot');
    expect(screen.getByTestId('item-label').props.value).toBe('');
  });
});

describe('user lists (D15)', () => {
  it('a new list appears as an overview card and a switcher segment, and can be renamed and deleted when empty', async () => {
    const store = await mount();
    await press('btn-new-list');
    expect(screen.getByTestId('sheet-list')).toBeTruthy();
    expect(screen.getByTestId('sheet-save').props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByTestId('list-title'), 'Cake cutting');
    await fireEvent.changeText(screen.getByTestId('list-when'), '5:10');
    await press('sheet-save');
    expect(toastText()).toBe('Added list Cake cutting');

    const created = store.getSnapshot().event.lists.find((l) => l.title === 'Cake cutting');
    expect(created).toBeDefined();
    const cardId = `overview-card-${created?.id}`;
    expect(within(screen.getByTestId(cardId)).getByText('Cake cutting')).toBeTruthy();
    expect(within(screen.getByTestId(cardId)).getByText('No shots yet')).toBeTruthy();

    await press('overview-card-A');
    await press('switcher-all');
    expect(within(screen.getByTestId(`switcher-${created?.id}`)).getByText('Cak')).toBeTruthy();

    await fireEvent(screen.getByTestId(cardId), 'longPress');
    expect(screen.getByTestId('list-title').props.value).toBe('Cake cutting');
    await fireEvent.changeText(screen.getByTestId('list-title'), 'Cake');
    await press('sheet-save');
    expect(within(screen.getByTestId(cardId)).getByText('Cake')).toBeTruthy();

    await fireEvent(screen.getByTestId(cardId), 'longPress');
    await press('list-delete');
    expect(screen.queryByTestId(cardId)).toBeNull();
    expect(screen.queryByTestId(`switcher-${created?.id}`)).toBeNull();
  });

  it('Delete list is hidden for a list that has shots', async () => {
    await mount();
    await fireEvent(screen.getByTestId('overview-card-A'), 'longPress');
    expect(screen.queryByTestId('list-delete')).toBeNull();
  });

  it('a fully done list under Hide done points to where the switch lives', async () => {
    await mount({
      prepare: (s) => {
        focus(s, 'C');
        for (const item of s.getSnapshot().event.lists.find((l) => l.id === 'C')?.active ?? []) s.actions.toggleDone(item.id);
        s.updateUi({ hideDone: true });
      },
    });
    expect(screen.getByTestId('list-empty')).toHaveTextContent('All done. Turn off Hide done shots on the Event screen (gear) to see them.');
  });

  it('a user list focuses with its own title as the heading and takes added shots', async () => {
    const store = await mount();
    let listId = '';
    await act(async () => {
      listId = store.actions.addList({ title: 'Cake cutting' }).listId;
      store.updateUi({ focusListId: listId });
    });
    expect(screen.getByTestId('checklist-title')).toHaveTextContent('Cake cutting');
    expect(screen.getByTestId('list-empty')).toBeTruthy();
    await press('btn-add-shot');
    expect(screen.getByTestId(`item-list-${listId}`).props.accessibilityState.selected).toBe(true);
  });
});
