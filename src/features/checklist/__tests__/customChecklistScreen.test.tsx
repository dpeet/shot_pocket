// The focused-list cases of checklistScreen.test.tsx, run against the custom list (toggle on Custom) with the gesture libraries stood in
// by __fixtures__/reorderableMock and __fixtures__/swipeableMock. Gestures themselves are proven in the simulator (.maestro/custom-list.yaml).
import { act, fireEvent, screen, userEvent, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import ChecklistScreen from '../../../../app/(tabs)/checklist';
import sampleEventJson from '../../../../content/events/sample/event.json';
import type { EventSeed } from '../../../domain/types';
import { darkTokens } from '../../../ui/theme';
import { LIST_PAN_AFTER_MS } from '../CustomChecklistList';
import { LONG_PRESS_MS, ROW_LONG_PRESS_DELAY_MS, ROW_PRESS_DELAY_MS, rowBackground } from '../CustomItemRow';
import { getDefaultChecklistListModeStore } from '../../../storage/checklistListMode';
import { createDocsStore, type DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore } from '../../../storage/kv';
import { DocsProvider } from '../../../storage/useDocs';
import { dragSpy, listScrollToOffset, resetReorderableMock } from '../__fixtures__/reorderableMock';
import { leadingTranslation, resetSwipeableMock, swipeMethods, swipeableCallbacks } from '../__fixtures__/swipeableMock';

jest.mock('react-native-reorderable-list', () => jest.requireActual('../__fixtures__/reorderableMock'));
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => jest.requireActual('../__fixtures__/swipeableMock'));

const sampleSeed = sampleEventJson as unknown as EventSeed;

async function mount(prepare?: (store: DocsStore) => void): Promise<DocsStore> {
  const store = createDocsStore({ kv: createMemoryKvStore(), seed: sampleSeed });
  prepare?.(store);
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

const focus = (store: DocsStore, listId: string): void => store.updateUi({ focusListId: listId });
const press = async (testID: string): Promise<void> => {
  await fireEvent.press(screen.getByTestId(testID));
};
// Drawers are hidden from the accessibility tree while closed, so their buttons are found by test id with hidden elements included.
const pressDrawer = async (testID: string): Promise<void> => {
  await fireEvent.press(screen.getByTestId(testID, { includeHiddenElements: true }));
};
const waitingRowIds = (): string[] =>
  screen.queryByTestId('waiting-footer') === null
    ? []
    : within(screen.getByTestId('waiting-footer'))
        .queryAllByTestId(/^row-/)
        .map((el) => String(el.props.testID));
/** The mock list renders its footer inside itself, so the active rows are every row that is not in the Waiting footer. */
const activeRowIds = (): string[] =>
  within(screen.getByTestId('reorderable-list'))
    .queryAllByTestId(/^row-/)
    .map((el) => String(el.props.testID))
    .filter((id) => !waitingRowIds().includes(id));
const toastText = (): string | null =>
  screen.queryByTestId('toast') === null ? null : String(within(screen.getByTestId('toast')).getAllByText(/./)[0].props.children);
const rowLabel = (rowTestID: string): string => String(screen.getByTestId(rowTestID).props.accessibilityLabel);
const accessibilityAction = async (rowTestID: string, actionName: string): Promise<void> => {
  await fireEvent(screen.getByTestId(rowTestID), 'accessibilityAction', { nativeEvent: { actionName } });
};

beforeEach(() => {
  getDefaultChecklistListModeStore().set('custom');
  resetReorderableMock();
  resetSwipeableMock();
});
afterEach(() => {
  getDefaultChecklistListModeStore().set('native');
});

describe('custom list rows', () => {
  it('a pressed row lifts to fill (the spec for surfaces), not surface', () => {
    expect(rowBackground(darkTokens, true)).toBe(darkTokens.fill);
    expect(rowBackground(darkTokens, false)).toBe(darkTokens.bg);
  });

  // The prop itself is wired on the row's Pressable (not visible on the host element), so this pins the value.
  it('delays the pressed state by 80-100 ms so a scroll or swipe starting on a row does not flash it', () => {
    expect(ROW_PRESS_DELAY_MS).toBeGreaterThanOrEqual(80);
    expect(ROW_PRESS_DELAY_MS).toBeLessThanOrEqual(100);
  });

  // Regression: delayLongPress 400 + the 90 ms press delay armed the long press at 490 ms, after the list pan (450 ms) had taken the touch, so no drag.
  it('the long press still fires at LONG_PRESS_MS in total, because Pressability adds the press delay to delayLongPress', () => {
    expect(ROW_LONG_PRESS_DELAY_MS + ROW_PRESS_DELAY_MS).toBe(LONG_PRESS_MS);
    expect(LONG_PRESS_MS).toBeLessThanOrEqual(LIST_PAN_AFTER_MS - 25); // margin: timers jitter by tens of ms
  });

  it('the swipe drawer buttons give pressed feedback (an animated opacity from Press)', async () => {
    await mount((s) => focus(s, 'A'));
    for (const id of ['drawer-later-A2', 'drawer-edit-A2', 'drawer-delete-A2']) {
      expect(StyleSheet.flatten(screen.getByTestId(id, { includeHiddenElements: true }).props.style).opacity).toBeDefined();
    }
  });

  it('renders the focused list as rows with the canvas ids and a combined VoiceOver label', async () => {
    await mount((s) => focus(s, 'A'));
    expect(screen.getByTestId('custom-list')).toBeTruthy();
    expect(activeRowIds().length).toBe(5);
    expect(rowLabel('row-A2')).toBe("A2 Parents, Sam's parents, open");
  });

  it('G1: tap toggles done and again reverts, with a toast each time', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await press('row-A1');
    expect(store.getSnapshot().event.itemsById.A1.status).toBe('done');
    expect(toastText()).toBe('A1 done');
    expect(rowLabel('row-A1')).toContain('done, checked on this phone');
    expect(StyleSheet.flatten(within(screen.getByTestId('row-A1')).getByText(/Solo portraits/).props.style).textDecorationLine).toBe('line-through');
    await press('row-A1');
    expect(store.getSnapshot().event.itemsById.A1.status).toBe('open');
    expect(toastText()).toBe('A1 reopened');
  });

  it('D23b: the who-disc shows the checker initial once the device is named', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await press('row-A1');
    expect(within(screen.getByTestId('row-A1')).queryAllByText(/^[A-Z]$/)).toHaveLength(0);
    await act(async () => store.actions.setDeviceName('Devon'));
    expect(within(screen.getByTestId('row-A1')).getAllByText(/^[A-Z]$/).map((el) => el.props.children)).toEqual(['D']);
  });

  it('G2: the Later drawer button moves a row to Waiting, and Restore brings it back at its original position', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await pressDrawer('drawer-later-A2');
    expect(toastText()).toBe('A2 moved to Waiting');
    expect(waitingRowIds()).toEqual(['row-A2']);
    expect(activeRowIds()).not.toContain('row-A2');
    expect(within(screen.getByTestId('waiting-header')).getByText('WAITING · 1')).toBeTruthy();
    expect(swipeMethods('row-A2').close).toHaveBeenCalled();

    await pressDrawer('drawer-restore-A2');
    expect(toastText()).toBe('A2 restored');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
    const ids = activeRowIds();
    expect(ids.indexOf('row-A2')).toBe(ids.indexOf('row-A1') + 1);
    expect(screen.queryByTestId('waiting-footer')).toBeNull();
  });

  it('D6: tapping a Waiting row marks it done', async () => {
    const store = await mount((s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); });
    await press('row-A2');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('done');
    expect(activeRowIds()).toContain('row-A2');
  });

  it('G3/G5: trailing Delete writes a tombstone, Undo clears it; Edit opens the sheet', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await pressDrawer('drawer-delete-A4');
    expect(store.getSnapshot().eventDoc.registers['item/A4/deleted'].v).toBe(true);
    expect(activeRowIds()).not.toContain('row-A4');
    expect(toastText()).toBe('Deleted A4 · Grandparents');
    await press('toast-undo');
    expect(activeRowIds()).toContain('row-A4');

    await pressDrawer('drawer-edit-A3');
    expect(within(screen.getByTestId('sheet-item')).getByText('Edit A3')).toBeTruthy();
  });

  it('Edit then Delete are the trailing drawer buttons, Edit innermost', async () => {
    await mount((s) => focus(s, 'A'));
    const trailing = within(screen.getByTestId('swipe-row-A3')).getByTestId('swipe-trailing');
    expect(within(trailing).getAllByRole('button', { includeHiddenElements: true }).map((b) => b.props.accessibilityLabel)).toEqual(['Edit', 'Delete']);
  });
});

describe('full swipe', () => {
  const swipeRelease = async (rowTestID: string, translation: number): Promise<void> => {
    leadingTranslation.value = translation;
    await fireEvent(screen.getByTestId(`swipe-${rowTestID}`), 'swipeableWillOpen', 'right');
  };

  it('a leading swipe released past the full threshold runs Later once and closes the row', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await swipeRelease('row-A2', 500);
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('later');
    expect(toastText()).toBe('A2 moved to Waiting');
    expect(swipeMethods('row-A2').close).toHaveBeenCalledTimes(1);
  });

  it('a release short of the threshold only opens the drawer', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await swipeRelease('row-A2', 110);
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('a full swipe on a Waiting row restores it', async () => {
    const store = await mount((s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); });
    await swipeRelease('row-A2', 500);
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
    expect(toastText()).toBe('A2 restored');
  });

  it('a trailing swipe never executes anything', async () => {
    const store = await mount((s) => focus(s, 'A'));
    leadingTranslation.value = -300;
    await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableWillOpen', 'left');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
    expect(store.getSnapshot().eventDoc.registers['item/A2/deleted'].v).toBe(false);
  });
});

describe('swipeable callback identity', () => {
  it('every callback handed to a row keeps its identity across re-renders, because a changed one rebuilds the pan and kills a swipe in progress', async () => {
    const store = await mount((s) => focus(s, 'A'));
    const before = { ...swipeableCallbacks('row-A2') };
    expect(Object.values(before).every((callback) => typeof callback === 'function')).toBe(true);
    await act(async () => {
      store.updateUi({ hideUsed: true }); // a store write that re-renders the screen and its rows
      store.actions.setStatus('A3', 'done'); // and an item write
    });
    const after = swipeableCallbacks('row-A2');
    for (const [name, callback] of Object.entries(before)) expect(after[name]).toBe(callback);
  });
});

describe('open row', () => {
  it('the press iOS emits at the end of a swipe is ignored', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableOpenStartDrag', 'left');
    await press('row-A2');
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
  });

  it.each([
    ['closes', 'swipeableWillClose'],
    ['opens', 'swipeableWillOpen'],
  ])('the press at the end of a slow swipe that %s the drawer is ignored, even when the drag started over 800 ms ago', async (_what, endEvent) => {
    const store = await mount((s) => focus(s, 'A'));
    const now = jest.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1_000);
      await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableOpenStartDrag', 'left');
      now.mockReturnValue(2_500); // the finger held the swipe for 1.5 s
      await fireEvent(screen.getByTestId('swipe-row-A2'), endEvent, endEvent === 'swipeableWillOpen' ? 'left' : 'right');
      now.mockReturnValue(2_600);
      await press('row-A2');
      expect(store.getSnapshot().event.itemsById.A2.status).toBe('open');
      now.mockReturnValue(3_500); // a real tap later still toggles
      await press('row-A2');
      expect(store.getSnapshot().event.itemsById.A2.status).toBe('done');
    } finally {
      now.mockRestore();
    }
  });

  it('opening a second row closes the first', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableOpen', 'left');
    await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableOpen', 'left');
    expect(swipeMethods('row-A1').close).toHaveBeenCalledTimes(1);
    expect(swipeMethods('row-A2').close).not.toHaveBeenCalled();
  });

  it('starting a swipe on another (closed) row closes the open one, not itself', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableOpen', 'left');
    await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableOpenStartDrag', 'left');
    expect(swipeMethods('row-A1').close).toHaveBeenCalledTimes(1);
    expect(swipeMethods('row-A2').close).not.toHaveBeenCalled();
  });

  it('a row still springing open is already registered: a swipe on a second row closes it', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableWillOpen', 'left'); // released, spring running, no swipeableOpen yet
    await fireEvent(screen.getByTestId('swipe-row-A2'), 'swipeableOpenStartDrag', 'left');
    expect(swipeMethods('row-A1').close).toHaveBeenCalledTimes(1);
  });

  it('dragging an open row leaves closing it to the library: the row does not close itself mid-drag', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableOpen', 'left');
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableCloseStartDrag', 'left');
    expect(swipeMethods('row-A1').close).not.toHaveBeenCalled();
  });

  it('scrolling closes it', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A3'), 'swipeableOpen', 'right');
    await fireEvent(screen.getByTestId('reorderable-list'), 'scrollBeginDrag');
    expect(swipeMethods('row-A3').close).toHaveBeenCalledTimes(1);
  });

  it('a drag start closes it', async () => {
    await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A3'), 'swipeableOpen', 'right');
    await fireEvent(screen.getByTestId('reorderable-list'), 'dragStart', { index: 4 });
    await waitFor(() => expect(swipeMethods('row-A3').close).toHaveBeenCalledTimes(1)); // the worklet hops to JS asynchronously
  });

  it('Hide done closes it', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('swipe-row-A3'), 'swipeableOpen', 'right');
    await act(async () => store.updateUi({ hideDone: true }));
    expect(swipeMethods('row-A3').close).toHaveBeenCalledTimes(1);
  });
});

describe('drag and reorder', () => {
  it('active rows hand the cell drag to a long press; Waiting rows have none', async () => {
    await mount((s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); });
    await fireEvent(screen.getByTestId('row-A2'), 'longPress');
    expect(dragSpy).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId('row-A1'), 'longPress');
    expect(dragSpy).toHaveBeenCalledTimes(1);
  });

  it('holding a Waiting row does nothing: the long press is handled, so releasing it is not a tap', async () => {
    const store = await mount((s) => { focus(s, 'A'); s.actions.setStatus('A2', 'later'); });
    // userEvent drives the real Pressability responder flow; Pressability skips onPress after a hold only when an onLongPress handler exists.
    await userEvent.setup().longPress(screen.getByTestId('row-A2'), { duration: 600 });
    expect(store.getSnapshot().event.itemsById.A2.status).toBe('later');
  });

  it('a reorder event writes exactly one move, with the final index', async () => {
    const store = await mount((s) => focus(s, 'A'));
    await fireEvent(screen.getByTestId('reorderable-list'), 'reorder', { from: 2, to: 0 });
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'A')?.active.slice(0, 3).map((i) => i.id)).toEqual(['A3', 'A1', 'A2']);
    expect(toastText()).toBe('Moved A3');
  });

  it('a downward move lands after its target', async () => {
    const store = await mount((s) => focus(s, 'C'));
    await fireEvent(screen.getByTestId('reorderable-list'), 'reorder', { from: 0, to: 2 });
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.slice(0, 3).map((i) => i.id)).toEqual(['C2', 'C3', 'C1']);
  });

  it('a drop where the row already is writes nothing', async () => {
    const store = await mount((s) => focus(s, 'C'));
    const before = store.getSnapshot().eventDoc;
    await fireEvent(screen.getByTestId('reorderable-list'), 'reorder', { from: 2, to: 2 });
    expect(store.getSnapshot().eventDoc).toBe(before);
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('D11: under Hide done the reorder indices are the visible ones', async () => {
    const store = await mount((s) => {
      focus(s, 'C');
      s.actions.toggleDone('C1');
      s.actions.toggleDone('C2');
      s.updateUi({ hideDone: true });
    });
    expect(activeRowIds()[0]).toBe('row-C3');
    await fireEvent(screen.getByTestId('reorderable-list'), 'reorder', { from: 2, to: 0 }); // C5 above C3
    expect(store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.map((i) => i.id).slice(0, 4)).toEqual(['C1', 'C2', 'C5', 'C3']);
  });
});

describe('VoiceOver actions', () => {
  it('an active row offers Later, Edit, Delete, Move up and Move down', async () => {
    await mount((s) => focus(s, 'C'));
    expect(screen.getByTestId('row-C3').props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
      'later',
      'edit',
      'delete',
      'moveUp',
      'moveDown',
    ]);
  });

  it('a Waiting row offers Restore, Edit and Delete only', async () => {
    await mount((s) => { focus(s, 'C'); s.actions.setStatus('C2', 'later'); });
    expect(screen.getByTestId('row-C2').props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual(['restore', 'edit', 'delete']);
  });

  it('Later, Restore, Edit and Delete run the same handlers as the drawer', async () => {
    const store = await mount((s) => focus(s, 'C'));
    await accessibilityAction('row-C3', 'later');
    expect(store.getSnapshot().event.itemsById.C3.status).toBe('later');
    await accessibilityAction('row-C3', 'restore');
    expect(store.getSnapshot().event.itemsById.C3.status).toBe('open');
    await accessibilityAction('row-C4', 'edit');
    expect(within(screen.getByTestId('sheet-item')).getByText('Edit C4')).toBeTruthy();
    await press('sheet-cancel');
    await accessibilityAction('row-C4', 'delete');
    expect(store.getSnapshot().eventDoc.registers['item/C4/deleted'].v).toBe(true);
  });

  it('Move down and Move up write one order each', async () => {
    const store = await mount((s) => focus(s, 'C'));
    const order = (): string[] => store.getSnapshot().event.lists.find((l) => l.id === 'C')?.active.slice(2, 4).map((i) => i.id) ?? [];
    await accessibilityAction('row-C3', 'moveDown');
    expect(order()).toEqual(['C4', 'C3']);
    expect(toastText()).toBe('Moved C3');
    await accessibilityAction('row-C3', 'moveUp');
    expect(order()).toEqual(['C3', 'C4']);
  });
});

describe('Waiting pill', () => {
  const withWaiting = (s: DocsStore): void => {
    focus(s, 'A');
    s.actions.setStatus('A2', 'later');
  };
  const measure = async (content: number, footer: number, viewport: number): Promise<void> => {
    await fireEvent(screen.getByTestId('reorderable-list'), 'layout', { nativeEvent: { layout: { height: viewport } } });
    await fireEvent(screen.getByTestId('reorderable-list'), 'contentSizeChange', 400, content);
    await fireEvent(screen.getByTestId('waiting-footer'), 'layout', { nativeEvent: { layout: { height: footer } } });
  };

  it('shows with Waiting rows and its tap scrolls to contentHeight - footerHeight, animated', async () => {
    await mount(withWaiting);
    expect(screen.getByTestId('waiting-pill').props.accessibilityLabel).toBe('1 waiting below. Jump to Waiting');
    await measure(2000, 700, 600);
    await press('waiting-pill');
    expect(listScrollToOffset).toHaveBeenCalledWith({ offset: 1300, animated: true });
  });

  it('closes an open drawer before it jumps', async () => {
    await mount(withWaiting);
    await measure(2000, 700, 600);
    await fireEvent(screen.getByTestId('swipe-row-A1'), 'swipeableOpen', 'left');
    await press('waiting-pill');
    expect(swipeMethods('row-A1').close).toHaveBeenCalledTimes(1);
  });

  it('stops at the end of the content when the footer is shorter than the viewport', async () => {
    await mount(withWaiting);
    await measure(2000, 120, 600);
    await press('waiting-pill');
    expect(listScrollToOffset).toHaveBeenCalledWith({ offset: 1400, animated: true });
  });

  it('jumps without animation under Reduce Motion', async () => {
    const reduce = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    try {
      await mount(withWaiting);
      await act(async () => {});
      await measure(2000, 700, 600);
      await press('waiting-pill');
      expect(listScrollToOffset).toHaveBeenCalledWith({ offset: 1300, animated: false });
    } finally {
      reduce.mockResolvedValue(false);
    }
  });

  it('is absent without Waiting rows', async () => {
    await mount((s) => focus(s, 'A'));
    expect(screen.queryByTestId('waiting-pill')).toBeNull();
    expect(screen.queryByTestId('waiting-header')).toBeNull();
  });

  it('rides above a visible toast', async () => {
    await mount(withWaiting);
    const bottomOf = (testID: string): number => Number(StyleSheet.flatten(screen.getByTestId(testID).props.style).bottom);
    await press('row-A1');
    await waitFor(() => expect(screen.getByTestId('toast')).toBeTruthy());
    expect(bottomOf('toast')).toBe(bottomOf('waiting-pill-anchor'));
  });
});

describe('empty states', () => {
  it('an empty list shows the no-shots copy', async () => {
    const store = await mount();
    let listId = '';
    await act(async () => {
      listId = store.actions.addList({ title: 'Cake cutting' }).listId;
      store.updateUi({ focusListId: listId });
    });
    expect(screen.getByTestId('list-empty')).toHaveTextContent('No shots yet. Tap Add shot.');
  });

  it('a fully done list under Hide done shows the all-done copy', async () => {
    await mount((s) => {
      focus(s, 'C');
      for (const item of s.getSnapshot().event.lists.find((l) => l.id === 'C')?.active ?? []) s.actions.toggleDone(item.id);
      s.updateUi({ hideDone: true });
    });
    expect(screen.getByTestId('list-empty')).toHaveTextContent('All done. Turn off Hide done shots on the Event screen (gear) to see them.');
  });
});
