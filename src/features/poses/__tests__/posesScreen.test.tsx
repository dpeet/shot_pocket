import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { seededShuffle } from '../../../domain/poses';
import { pack } from '../../../pack';
import { createMemoryKvStore } from '../../../storage/kv';
import { getDefaultPoseDragModeStore } from '../../../storage/poseDragMode';
import { getDefaultPoseOrderStore } from '../../../storage/poseOrderStore';
import { FLOATING_GAP } from '../../../ui/FilterPanel';
import { lightTokens } from '../../../ui/theme';
import { makeStore, renderPosesApp } from '../__fixtures__/renderPoses';
import { SHUFFLE_FAB_SIZE } from '../ShuffleFab';

jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'));
// The filter panel's collapsed state opens the sqlite kv, which Jest cannot; swap it for one shared memory kv the tests can read back.
const mockPanelKv = jest.requireActual('../../../storage/kv').createMemoryKvStore();
jest.mock('../../../storage/kv', () => ({ ...jest.requireActual('../../../storage/kv'), createSqliteKvStore: () => mockPanelKv }));
beforeEach(() => {
  for (const key of mockPanelKv.getAllKeys()) mockPanelKv.removeItem(key);
  // The default stores are module singletons that cache their first read: Shuffle saves an order, so reset it between tests.
  getDefaultPoseOrderStore().set([]);
  getDefaultPoseDragModeStore().set(true);
});
afterEach(() => jest.restoreAllMocks());

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits (romantic, classic) · B details (editorial) · C ceremony · D untagged

const tileIds = () => screen.queryAllByTestId(/^pose-tile-/).map((el) => String(el.props.testID).replace('pose-tile-', ''));
// A Math.random value maps to seed 1 + floor(r * 2^31), so (seed - 1) / 2^31 reproduces `seed`; pick the first seed that really moves `ids`.
const seedThatMoves = (ids: readonly string[]): number => {
  let seed = 1;
  while (seededShuffle([...ids], seed).join() === ids.join()) seed += 1;
  return seed;
};
const countLine = () => screen.getByTestId('poses-count').props.children;

describe('Poses tab', () => {
  it('shows every pose with the count line', async () => {
    await renderPosesApp(makeStore());
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(countLine()).toBe('4/4 unused · Sam & Alex');
  });

  it('chip tap filters the grid, All restores it, and a look chip combines', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    expect(tileIds()).toEqual([A]);
    await fireEvent.press(screen.getByTestId('chip-moment-all'));
    expect(tileIds()).toEqual([A, B, C, D]);
    await fireEvent.press(screen.getByTestId('chip-look-editorial'));
    expect(tileIds()).toEqual([B]);
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    expect(screen.queryByTestId('poses-empty-filter')).not.toBeNull();
    await fireEvent.press(screen.getByTestId('chip-look-classic'));
    expect(tileIds()).toEqual([A]);
    expect(screen.getByTestId('chip-look-classic')).toBeSelected();
  });

  it('no longer has Hide used in the filter panel; the Event screen owns it now (Devon 2026-10-08)', async () => {
    await renderPosesApp(makeStore());
    expect(screen.queryByTestId('toggle-hide-used')).toBeNull();
  });

  it('shows the Untagged chip only while an untagged pose exists', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    expect(screen.queryByTestId('chip-moment-untagged')).not.toBeNull();
    await fireEvent.press(screen.getByTestId('chip-moment-untagged'));
    expect(tileIds()).toEqual([D]);
    // Tagging the last untagged pose removes the chip and falls back to All instead of leaving a dead filter.
    await act(async () => {
      store.actions.setTagOverride(D, { moment: 'details' });
    });
    expect(screen.queryByTestId('chip-moment-untagged')).toBeNull();
    expect(store.getSnapshot().ui.poseFilter.moment).toBeNull();
    expect(tileIds()).toEqual([A, B, C, D]);
  });

  it('renders the empty state when Hide used leaves nothing, and Show used brings the tiles back', async () => {
    const store = makeStore();
    store.actions.setPoseUsed(A, true);
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    await act(async () => {
      store.updateUi({ hideUsed: true });
    });
    expect(screen.getByTestId('poses-empty')).toBeTruthy();
    expect(screen.getByText('No unused poses here')).toBeTruthy();
    expect(tileIds()).toEqual([]);
    await fireEvent.press(screen.getByTestId('btn-show-used'));
    expect(store.getSnapshot().ui.hideUsed).toBe(false);
    expect(tileIds()).toEqual([A]);
  });

  it('counts used poses and Hide used drops their tiles', async () => {
    const store = makeStore();
    store.actions.setPoseUsed(B, true);
    await renderPosesApp(store);
    expect(countLine()).toBe('3/4 unused · Sam & Alex');
    expect(screen.getByTestId(`pose-tile-${B}`).props.accessibilityLabel).toBe('Pose 2, Details, Editorial, used');
    await act(async () => {
      store.updateUi({ hideUsed: true });
    });
    expect(tileIds()).toEqual([A, C, D]);
  });

  it('Shuffle saves a permutation as the pose order, toasts, and has no selected state', async () => {
    // Pick the random value whose seed actually moves the tiles, so the assertion cannot pass on an identity shuffle.
    const seed = seedThatMoves(TINY_POSE_IDS);
    const random = jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    await renderPosesApp(makeStore());
    expect(screen.getByTestId('btn-shuffle').props.accessibilityState?.selected).toBeUndefined();
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    random.mockRestore();
    const expected = seededShuffle([...TINY_POSE_IDS], seed);
    expect(tileIds()).toEqual(expected);
    expect(getDefaultPoseOrderStore().get()).toEqual(expected);
    expect(screen.getByText('Shuffled')).toBeTruthy();
    expect(countLine()).toBe('4/4 unused · Sam & Alex');
  });

  it('Shuffle in a filtered view permutes only the visible poses among their own slots', async () => {
    const store = makeStore();
    store.actions.setTagOverride(D, { moment: 'ceremony' }); // ceremony holds C and D, in slots 3 and 4
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId('chip-moment-ceremony'));
    expect(tileIds()).toEqual([C, D]);
    const seed = seedThatMoves([C, D]);
    jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    expect(tileIds()).toEqual([D, C]);
    expect(getDefaultPoseOrderStore().get()).toEqual([A, B, D, C]); // A and B stayed in slots 1 and 2
  });

  it('Undo restores the previous order; Shuffle again after that works', async () => {
    getDefaultPoseOrderStore().set([C]);
    const seed = seedThatMoves([C, A, B, D]);
    jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    expect(tileIds()).toEqual(seededShuffle([C, A, B, D], seed));
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(getDefaultPoseOrderStore().get()).toEqual([C]);
    expect(tileIds()).toEqual([C, A, B, D]);
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    expect(tileIds()).toEqual(seededShuffle([C, A, B, D], seed));
  });

  it('Shuffle stores [] when the result is the pack order', async () => {
    getDefaultPoseOrderStore().set([B, A, C, D]);
    // Find a seed whose shuffle of [B, A, C, D] is the pack order.
    let seed = 1;
    while (seededShuffle([B, A, C, D], seed).join() !== [A, B, C, D].join()) seed += 1;
    jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(getDefaultPoseOrderStore().get()).toEqual([]);
  });

  it('Shuffle with one visible pose (or a permutation that changes nothing) does nothing and shows no toast', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    expect(tileIds()).toEqual([A]);
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    expect(getDefaultPoseOrderStore().get()).toEqual([]);
    expect(screen.queryByText('Shuffled')).toBeNull();
  });

  it('the viewer opened after Shuffle pages in the saved order', async () => {
    jest.useFakeTimers();
    const seed = seedThatMoves(TINY_POSE_IDS);
    jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    const expected = seededShuffle([...TINY_POSE_IDS], seed);
    await fireEvent.press(screen.getByTestId(`pose-tile-${expected[2]}`));
    await act(async () => jest.advanceTimersByTime(100));
    expect(screen.getByTestId('viewer-position').props.children).toBe('3 / 4');
    jest.useRealTimers();
  });

  it('the grid scrolls its last row clear of the floating shuffle button', async () => {
    getDefaultPoseDragModeStore().set(false); // the padding under test is the FlatList path's
    await renderPosesApp(makeStore());
    const padding = StyleSheet.flatten(screen.getByTestId('pose-grid').props.contentContainerStyle).paddingBottom;
    expect(padding).toBeGreaterThanOrEqual(SHUFFLE_FAB_SIZE + FLOATING_GAP);
  });

  it('keeps filter and Hide used across a cold start on the same storage', async () => {
    const kv = createMemoryKvStore();
    const first = makeStore(kv);
    first.updateUi({ poseFilter: { moment: 'ceremony', look: null }, hideUsed: true });
    await renderPosesApp(makeStore(kv));
    expect(screen.getByTestId('chip-moment-ceremony')).toBeSelected();
    expect(countLine()).toBe('4/4 unused · Sam & Alex');
    expect(tileIds()).toEqual([C]);
  });

  it('Shuffle is a floating button with an accent fill, a 44 pt+ target and an icon-only face labelled Shuffle', async () => {
    await renderPosesApp(makeStore());
    const fab = screen.getByTestId('btn-shuffle');
    expect(fab.props.accessibilityLabel).toBe('Shuffle');
    const style = StyleSheet.flatten(fab.props.style);
    // Press animates its background, and Animated reports the colour as rgba().
    expect(style.backgroundColor).toBe('rgba(217, 185, 91, 1)'); // lightTokens.accent #D9B95B
    expect(lightTokens.accent).toBe('#D9B95B');
    expect(style.width).toBeGreaterThanOrEqual(44);
    expect(style.height).toBeGreaterThanOrEqual(44);
    expect(screen.queryByText('Shuffle')).toBeNull();
  });

  it('the Shuffle button sits in the panel\'s floating slot, so it moves with the panel height', async () => {
    await renderPosesApp(makeStore());
    const panel = screen.getByTestId('filter-panel');
    expect(within(panel).getByTestId('btn-shuffle')).toBeTruthy();
  });

  it('the grabber collapses the filters, persists that under its own kv key, and a cold start reopens collapsed', async () => {
    await renderPosesApp(makeStore());
    expect(screen.getByTestId('filter-panel-content')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('filter-panel-grabber'));
    expect(mockPanelKv.getItem('app:filterPanelCollapsed:poses')).toBe('collapsed');
    expect(screen.getByTestId('filter-panel-content', { includeHiddenElements: true }).props.pointerEvents).toBe('none');
    // The shuffle button stays reachable while the filters are hidden.
    expect(screen.getByTestId('btn-shuffle')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('filter-panel-grabber'));
    expect(mockPanelKv.getItem('app:filterPanelCollapsed:poses')).toBe('expanded');
  });

  it('records the tab on focus', async () => {
    const store = makeStore();
    store.updateUi({ tab: 'checklist' });
    await renderPosesApp(store);
    expect(store.getSnapshot().ui.tab).toBe('poses');
  });

  it('shows the empty-pack state and hides filters, Shuffle and count when the pack has no images', async () => {
    const originalManifest = pack.manifest;
    pack.manifest = { ...originalManifest, images: [] };
    try {
      await renderPosesApp(makeStore());
      expect(screen.getByTestId('poses-empty-pack')).toBeTruthy();
      expect(screen.queryByTestId('poses-empty-filter')).toBeNull();
      expect(screen.queryByTestId('poses-empty')).toBeNull();
      expect(screen.queryByTestId('filter-panel')).toBeNull();
      expect(screen.queryByTestId('btn-shuffle')).toBeNull();
      expect(screen.queryByTestId('poses-count')).toBeNull();
      expect(screen.getByText(/source_images\//)).toBeTruthy();
      expect(screen.getByText(/uv run scripts\/pack_build\.py/)).toBeTruthy();
    } finally {
      pack.manifest = originalManifest;
    }
  });

  it('cold-start viewer restore with an id missing from the pack does not navigate and clears viewerPoseId', async () => {
    const store = makeStore();
    store.updateUi({ viewerPoseId: 'missing-pose-id' });
    await renderPosesApp(store);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
    expect(screen.getByTestId('screen-poses')).toBeTruthy();
    expect(store.getSnapshot().ui.viewerPoseId).toBeNull();
  });
});
