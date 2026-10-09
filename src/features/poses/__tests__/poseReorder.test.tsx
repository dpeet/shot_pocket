// Poses grid drag-to-reorder (docs/todo/pose-grid-reorder.md) through the sortables stand-in (__fixtures__/sortablesMock, registered in jest.setup.js).
// The gestures themselves are proven in the simulator; these tests cover what the screen does with a drop, a VoiceOver step and a tap.
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { seededShuffle } from '../../../domain/poses';
import { getDefaultPoseDragModeStore } from '../../../storage/poseDragMode';
import { POSE_ORDER_KEY, getDefaultPoseOrderStore } from '../../../storage/poseOrderStore';
import { makeStore, renderPosesApp } from '../__fixtures__/renderPoses';
import { gridMounts } from '../__fixtures__/sortablesMock';
import { TAP_MAX_HOLD_MS } from '../SortablePoseGrid';

jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'));
// The default stores and the filter panel open the sqlite kv, which Jest cannot; swap it for one shared memory kv the tests can spy on.
const mockKv = jest.requireActual('../../../storage/kv').createMemoryKvStore();
jest.mock('../../../storage/kv', () => ({ ...jest.requireActual('../../../storage/kv'), createSqliteKvStore: () => mockKv }));

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits · B details · C ceremony · D untagged

const tileIds = () => screen.queryAllByTestId(/^pose-tile-/).map((el) => String(el.props.testID).replace('pose-tile-', ''));
const label = (id: string): string => screen.getByTestId(`pose-tile-${id}`).props.accessibilityLabel;
const grid = () => screen.getByTestId('sortable-pose-grid-inner');
const dragStart = () => fireEvent(grid(), 'dragStart');
const dragEnd = (indexToKey: string[]) => fireEvent(grid(), 'dragEnd', { indexToKey });
const settle = (indexToKey: string[]) => fireEvent(grid(), 'activeItemDropped', { indexToKey });
// A whole drag: lift, release with this order, settle.
const drop = async (indexToKey: string[]) => {
  await dragStart();
  await dragEnd(indexToKey);
  await settle(indexToKey);
};
// The tile's tap opens the viewer after OPEN_DEFER_MS (see SortablePoseGrid), so a tap test advances the fake clock.
const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
const tapTile = async (id: string) => {
  await fireEvent.press(screen.getByTestId(`pose-tile-${id}`));
  await advance(100);
};
const accessibilityAction = (id: string, actionName: string) =>
  fireEvent(screen.getByTestId(`pose-tile-${id}`), 'accessibilityAction', { nativeEvent: { actionName } });
const storedOrder = () => getDefaultPoseOrderStore().get();

beforeEach(() => {
  jest.useFakeTimers();
  // The default stores are module singletons that cache their first read, so reset them (and the kv they wrote) between tests.
  getDefaultPoseOrderStore().set([]);
  getDefaultPoseDragModeStore().set(false);
  for (const key of mockKv.getAllKeys()) mockKv.removeItem(key);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const dragOn = () => getDefaultPoseDragModeStore().set(true);

describe('grid choice', () => {
  it('switch off renders the FlatList grid', async () => {
    await renderPosesApp(makeStore());
    expect(screen.queryByTestId('pose-grid')).not.toBeNull();
    expect(screen.queryByTestId('sortable-pose-grid')).toBeNull();
  });

  it('switch on renders the sortable grid with the same tile test ids', async () => {
    dragOn();
    await renderPosesApp(makeStore());
    expect(screen.queryByTestId('sortable-pose-grid')).not.toBeNull();
    expect(screen.queryByTestId('pose-grid')).toBeNull();
    expect(tileIds()).toEqual([A, B, C, D]);
  });

  it('a stored order shows on the default grid too', async () => {
    getDefaultPoseOrderStore().set([D, C]);
    await renderPosesApp(makeStore());
    expect(tileIds()).toEqual([D, C, A, B]);
  });
});

describe('drop', () => {
  beforeEach(dragOn);

  it('reorders the tiles and the "Pose N" labels, and stores the order', async () => {
    await renderPosesApp(makeStore());
    await drop([B, A, C, D]);
    expect(tileIds()).toEqual([B, A, C, D]);
    expect(label(B)).toMatch(/^Pose 1, /);
    expect(label(A)).toMatch(/^Pose 2, /);
    expect(storedOrder()).toEqual([B, A, C, D]);
    expect(screen.getByText('Pose moved')).toBeTruthy();
  });

  it('under a moment filter keeps the hidden poses in their slots', async () => {
    const store = makeStore();
    store.actions.setTagOverride(D, { moment: 'ceremony' }); // ceremony now holds C and D
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId('chip-moment-ceremony'));
    expect(tileIds()).toEqual([C, D]);
    await drop([D, C]);
    expect(storedOrder()).toEqual([A, B, D, C]);
    await fireEvent.press(screen.getByTestId('chip-moment-all'));
    expect(tileIds()).toEqual([A, B, D, C]);
  });

  it('while shuffled keeps the shown order, clears the seed, and Undo restores order and seed', async () => {
    const store = makeStore();
    store.updateUi({ shuffleSeed: 7 });
    await renderPosesApp(store);
    const shown = seededShuffle([...TINY_POSE_IDS], 7);
    expect(tileIds()).toEqual(shown);
    const dragged = [...shown].reverse();
    await drop(dragged);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(0);
    expect(tileIds()).toEqual(dragged);
    expect(storedOrder()).toEqual(dragged);

    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(store.getSnapshot().ui.shuffleSeed).toBe(7);
    expect(storedOrder()).toEqual([]);
    expect(tileIds()).toEqual(shown);
  });

  it('Undo restores the previous order', async () => {
    getDefaultPoseOrderStore().set([C]);
    await renderPosesApp(makeStore());
    expect(tileIds()).toEqual([C, A, B, D]);
    await drop([A, C, B, D]);
    expect(tileIds()).toEqual([A, C, B, D]);
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(storedOrder()).toEqual([C]);
    expect(tileIds()).toEqual([C, A, B, D]);
  });

  it('a drag back to the pack order stores [] so the key is cleared', async () => {
    await renderPosesApp(makeStore());
    await drop([B, A, C, D]);
    expect(storedOrder()).toEqual([B, A, C, D]);
    await drop([A, B, C, D]);
    expect(storedOrder()).toEqual([]);
    expect(tileIds()).toEqual([A, B, C, D]);
  });

  it('an unchanged indexToKey writes nothing and shows no toast', async () => {
    await renderPosesApp(makeStore());
    const setItem = jest.spyOn(mockKv, 'setItem');
    await drop([A, B, C, D]);
    expect(setItem.mock.calls.filter(([key]) => key === POSE_ORDER_KEY)).toEqual([]);
    expect(screen.queryByText('Pose moved')).toBeNull();
  });

  it('while shuffled, a move whose result equals the base order still clears the seed and toasts', async () => {
    const store = makeStore();
    store.updateUi({ shuffleSeed: 7 });
    await renderPosesApp(store);
    const shown = seededShuffle([...TINY_POSE_IDS], 7);
    expect(shown).not.toEqual([A, B, C, D]);
    await drop([A, B, C, D]);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(0);
    expect(storedOrder()).toEqual([]);
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(screen.getByText('Pose moved')).toBeTruthy();
  });

  it('while shuffled, a lift and release with the displayed order writes nothing and keeps the seed', async () => {
    const store = makeStore();
    store.updateUi({ shuffleSeed: 7 });
    await renderPosesApp(store);
    const shown = seededShuffle([...TINY_POSE_IDS], 7);
    const setItem = jest.spyOn(mockKv, 'setItem');
    await drop(shown);
    expect(setItem.mock.calls.filter(([key]) => key === POSE_ORDER_KEY)).toEqual([]);
    expect(store.getSnapshot().ui.shuffleSeed).toBe(7);
    expect(tileIds()).toEqual(shown);
    expect(screen.queryByText('Pose moved')).toBeNull();
  });

  it('applies the order released at dragEnd even if the drop event carries a different indexToKey', async () => {
    await renderPosesApp(makeStore());
    await dragStart();
    await dragEnd([B, A, C, D]);
    await settle([D, C, B, A]);
    expect(storedOrder()).toEqual([B, A, C, D]);
  });

  it('a drop after the data changed during the settle (Shuffle tapped) writes nothing', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await dragStart();
    await dragEnd([B, A, C, D]);
    await act(async () => store.updateUi({ shuffleSeed: 7 })); // a fixed seed, because the Shuffle button's random seed could shuffle to the same order
    expect(tileIds()).not.toEqual([A, B, C, D]);
    await settle([B, A, C, D]);
    expect(warn).toHaveBeenCalledWith('pose drop ignored: the grid changed during the drag');
    expect(storedOrder()).toEqual([]);
    expect(screen.queryByText('Pose moved')).toBeNull();
  });

  it('a drop with no lift, or none released, writes nothing', async () => {
    await renderPosesApp(makeStore());
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await settle([B, A, C, D]);
    await dragStart();
    await settle([B, A, C, D]);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(storedOrder()).toEqual([]);
  });

  it('an indexToKey that no longer matches the grid writes nothing, warns and does not throw', async () => {
    await renderPosesApp(makeStore());
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const setItem = jest.spyOn(mockKv, 'setItem');
    await expect(drop([B, A, C])).resolves.not.toThrow();
    await expect(drop([B, A, C, 'zzzzzzzzzzzz'])).resolves.not.toThrow();
    expect(warn).toHaveBeenCalledWith('pose drop ignored: the grid changed during the drag');
    expect(setItem.mock.calls.filter(([key]) => key === POSE_ORDER_KEY)).toEqual([]);
    expect(tileIds()).toEqual([A, B, C, D]);
  });
});

describe('tap guard', () => {
  beforeEach(dragOn);

  it('a short tap opens the viewer', async () => {
    await renderPosesApp(makeStore());
    await tapTile(B);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });

  it('a touch held longer than the guard does not open the viewer, and the next short tap does', async () => {
    await renderPosesApp(makeStore());
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000);
    await fireEvent(screen.getByTestId(`pose-tile-${B}`), 'touchesDown');
    now.mockReturnValue(1_000 + TAP_MAX_HOLD_MS + 1);
    await fireEvent(screen.getByTestId(`pose-tile-${B}`), 'tap');
    await advance(100);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();

    now.mockReturnValue(5_000);
    await fireEvent(screen.getByTestId(`pose-tile-${B}`), 'touchesDown');
    now.mockReturnValue(5_000 + TAP_MAX_HOLD_MS);
    await fireEvent(screen.getByTestId(`pose-tile-${B}`), 'tap');
    await advance(100);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });

  it('a lift whose onDragStart lands within 100 ms of the tap does not open the viewer', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${B}`));
    await advance(50);
    await dragStart();
    await advance(100);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
  });

  it('the viewer waits for the 100 ms defer', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${B}`));
    await advance(99);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
    await advance(1);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });

  it('VoiceOver double-tap (accessibilityTap) opens the viewer', async () => {
    await renderPosesApp(makeStore());
    await fireEvent(screen.getByTestId(`pose-tile-${C}`), 'accessibilityTap');
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });

  it('a fresh short tap right after a drop opens the viewer', async () => {
    await renderPosesApp(makeStore());
    await dragStart();
    await drop([B, A, C, D]);
    await tapTile(B);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });

  it('a tap while a drag is active or settling is ignored until the drop fires', async () => {
    await renderPosesApp(makeStore());
    await dragStart();
    await tapTile(B);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
    await drop([A, B, C, D]);
    await tapTile(B);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
  });
});

describe('VoiceOver move actions', () => {
  beforeEach(() => {
    dragOn();
    // React Native's jest setup already makes announceForAccessibility a jest.fn, so spyOn returns that shared mock and its calls leak between tests.
    jest.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
  });

  it('exposes Move earlier and Move later on each tile', async () => {
    await renderPosesApp(makeStore());
    expect(screen.getByTestId(`pose-tile-${A}`).props.accessibilityActions).toEqual([
      { name: 'moveEarlier', label: 'Move earlier' },
      { name: 'moveLater', label: 'Move later' },
    ]);
  });

  it('Move later and Move earlier step one slot, announce the position and store the order', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await renderPosesApp(makeStore());
    await accessibilityAction(A, 'moveLater');
    expect(tileIds()).toEqual([B, A, C, D]);
    expect(announce).toHaveBeenLastCalledWith('Moved to 2 of 4');
    expect(storedOrder()).toEqual([B, A, C, D]);
    await accessibilityAction(A, 'moveEarlier');
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(announce).toHaveBeenLastCalledWith('Moved to 1 of 4');
  });

  it('while shuffled, a step whose result equals the base order still clears the seed and announces', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // A seed whose shuffle is the base order with one adjacent pair swapped, so Move later on the first of that pair lands on the base.
    let seed = 1;
    let swapAt = -1;
    for (; seed < 500 && swapAt === -1; seed += 1) {
      const shown = seededShuffle([...TINY_POSE_IDS], seed);
      const diff = shown.map((id, i) => (id === TINY_POSE_IDS[i] ? -1 : i)).filter((i) => i !== -1);
      if (diff.length === 2 && diff[1] === diff[0] + 1) swapAt = diff[0];
    }
    seed -= 1;
    expect(swapAt).not.toBe(-1);
    const store = makeStore();
    store.updateUi({ shuffleSeed: seed });
    await renderPosesApp(store);
    await accessibilityAction(seededShuffle([...TINY_POSE_IDS], seed)[swapAt], 'moveLater');
    expect(store.getSnapshot().ui.shuffleSeed).toBe(0);
    expect(storedOrder()).toEqual([]);
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(announce).toHaveBeenCalled();
    expect(screen.getByText('Pose moved')).toBeTruthy();
  });

  it('at either end the move does nothing', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await renderPosesApp(makeStore());
    await accessibilityAction(A, 'moveEarlier');
    await accessibilityAction(D, 'moveLater');
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(storedOrder()).toEqual([]);
    expect(announce).not.toHaveBeenCalled();
    expect(screen.queryByText('Pose moved')).toBeNull();
  });
});

describe('viewer', () => {
  it('opened after a reorder pages in the custom order', async () => {
    dragOn();
    await renderPosesApp(makeStore());
    await drop([B, C, A, D]);
    await tapTile(A);
    expect(screen.getByTestId('viewer-position').props.children).toBe('3 / 4');
    await fireEvent.press(screen.getByTestId('viewer-prev-zone'));
    expect(screen.getByTestId('viewer-meta').props.children).toBe('Ceremony · unused');
  });

  it('the default grid also pages in a stored order', async () => {
    getDefaultPoseOrderStore().set([D, C]);
    await renderPosesApp(makeStore());
    await tapTile(A);
    expect(screen.getByTestId('viewer-position').props.children).toBe('3 / 4');
  });
});

describe('AppState remount', () => {
  beforeEach(dragOn);

  const emitAppStates = async (...states: AppStateStatus[]) => {
    let listener: (state: AppStateStatus) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      listener = handler;
      return { remove: () => {} };
    });
    await renderPosesApp(makeStore());
    const before = gridMounts.count;
    for (const state of states) await act(async () => listener(state));
    return gridMounts.count - before;
  };

  it('background then active remounts the grid', async () => {
    expect(await emitAppStates('background', 'active')).toBe(1);
  });

  it('inactive then active (Control Center, a notification pull) does not', async () => {
    expect(await emitAppStates('inactive', 'active')).toBe(0);
  });

  it('the usual iOS sequence inactive, background, active remounts once', async () => {
    expect(await emitAppStates('inactive', 'background', 'active')).toBe(1);
  });

  it('background, inactive, active (iOS on the way back) remounts once, and a later inactive, active does not', async () => {
    expect(await emitAppStates('background', 'inactive', 'active', 'inactive', 'active')).toBe(1);
  });

  it('a drop delivered after the remount writes nothing', async () => {
    let listener: (state: AppStateStatus) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      listener = handler;
      return { remove: () => {} };
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await renderPosesApp(makeStore());
    await dragStart();
    await dragEnd([B, A, C, D]);
    await act(async () => listener('background'));
    await act(async () => listener('active'));
    await settle([B, A, C, D]);
    expect(warn).toHaveBeenCalledWith('pose drop ignored: the grid changed during the drag');
    expect(storedOrder()).toEqual([]);
  });
});
