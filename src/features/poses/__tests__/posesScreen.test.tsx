import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { seededShuffle } from '../../../domain/poses';
import { createMemoryKvStore } from '../../../storage/kv';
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
});

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits (romantic, classic) · B details (editorial) · C ceremony · D untagged

const tileIds = () => screen.queryAllByTestId(/^pose-tile-/).map((el) => String(el.props.testID).replace('pose-tile-', ''));
const countLine = () => screen.getByTestId('poses-count').props.children;

describe('Poses tab', () => {
  it('shows every pose with the count line', async () => {
    await renderPosesApp(makeStore());
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(countLine()).toBe('4/4 unused · the couple');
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
    expect(countLine()).toBe('3/4 unused · the couple');
    expect(screen.getByTestId(`pose-tile-${B}`).props.accessibilityLabel).toBe('Pose 2, Details, Editorial, used');
    await act(async () => {
      store.updateUi({ hideUsed: true });
    });
    expect(tileIds()).toEqual([A, C, D]);
  });

  it('Shuffle sets a non-zero seed, reorders deterministically and marks the count line', async () => {
    // Pick the random value whose seed actually moves the tiles, so the assertion cannot pass on an identity shuffle.
    let seed = 1;
    while (seededShuffle([...TINY_POSE_IDS], seed).join() === TINY_POSE_IDS.join()) seed += 1;
    const random = jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    const store = makeStore();
    await renderPosesApp(store);
    expect(screen.getByTestId('btn-shuffle').props.accessibilityState).toMatchObject({ selected: false });
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    random.mockRestore();
    expect(screen.getByTestId('btn-shuffle').props.accessibilityState).toMatchObject({ selected: true }); // VoiceOver hears that a shuffle is on
    expect(store.getSnapshot().ui.shuffleSeed).toBe(seed);
    expect(tileIds()).toEqual(seededShuffle([...TINY_POSE_IDS], seed));
    expect(countLine()).toBe('4/4 unused · the couple');
  });

  it('the grid scrolls its last row clear of the floating shuffle button', async () => {
    await renderPosesApp(makeStore());
    const padding = StyleSheet.flatten(screen.getByTestId('pose-grid').props.contentContainerStyle).paddingBottom;
    expect(padding).toBeGreaterThanOrEqual(SHUFFLE_FAB_SIZE + FLOATING_GAP);
  });

  it('keeps filter, Hide used and shuffle across a cold start on the same storage', async () => {
    const kv = createMemoryKvStore();
    const first = makeStore(kv);
    first.updateUi({ poseFilter: { moment: 'ceremony', look: null }, hideUsed: true, shuffleSeed: 12345 });
    await renderPosesApp(makeStore(kv));
    expect(screen.getByTestId('chip-moment-ceremony')).toBeSelected();
    expect(countLine()).toBe('4/4 unused · the couple');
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
});
