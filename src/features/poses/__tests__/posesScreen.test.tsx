import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { seededShuffle } from '../../../domain/poses';
import { createMemoryKvStore } from '../../../storage/kv';
import { makeStore, renderPosesApp } from '../__fixtures__/renderPoses';

jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'));

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits (romantic, classic) · B details (editorial) · C ceremony · D untagged

const tileIds = () => screen.queryAllByTestId(/^pose-tile-/).map((el) => String(el.props.testID).replace('pose-tile-', ''));
const countLine = () => screen.getByTestId('poses-count').props.children;

describe('Poses tab', () => {
  it('shows every pose with the count line', async () => {
    await renderPosesApp(makeStore());
    expect(tileIds()).toEqual([A, B, C, D]);
    expect(countLine()).toBe('4 of 4 unused · the couple');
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

  it('centres the Hide used switch in its row, because RN Switch defaults to alignSelf flex-start and ignores the row alignItems', async () => {
    await renderPosesApp(makeStore());
    expect(StyleSheet.flatten(screen.getByTestId('toggle-hide-used').props.style).alignSelf).toBe('center');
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
    await fireEvent(screen.getByTestId('toggle-hide-used'), 'valueChange', true);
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
    expect(countLine()).toBe('3 of 4 unused · the couple');
    expect(screen.getByTestId(`pose-tile-${B}`).props.accessibilityLabel).toBe('Pose 2, Details, Editorial, used');
    await fireEvent(screen.getByTestId('toggle-hide-used'), 'valueChange', true);
    expect(tileIds()).toEqual([A, C, D]);
  });

  it('Shuffle sets a non-zero seed, reorders deterministically and marks the count line', async () => {
    // Pick the random value whose seed actually moves the tiles, so the assertion cannot pass on an identity shuffle.
    let seed = 1;
    while (seededShuffle([...TINY_POSE_IDS], seed).join() === TINY_POSE_IDS.join()) seed += 1;
    const random = jest.spyOn(Math, 'random').mockReturnValue((seed - 1) / 2 ** 31);
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId('btn-shuffle'));
    random.mockRestore();
    expect(store.getSnapshot().ui.shuffleSeed).toBe(seed);
    expect(tileIds()).toEqual(seededShuffle([...TINY_POSE_IDS], seed));
    expect(countLine()).toBe('4 of 4 unused · the couple · shuffled');
  });

  it('keeps filter, Hide used and shuffle across a cold start on the same storage', async () => {
    const kv = createMemoryKvStore();
    const first = makeStore(kv);
    first.updateUi({ poseFilter: { moment: 'ceremony', look: null }, hideUsed: true, shuffleSeed: 12345 });
    await renderPosesApp(makeStore(kv));
    expect(screen.getByTestId('chip-moment-ceremony')).toBeSelected();
    expect(screen.getByTestId('toggle-hide-used').props.value).toBe(true);
    expect(countLine()).toBe('4 of 4 unused · the couple · shuffled');
    expect(tileIds()).toEqual([C]);
  });

  it('records the tab on focus', async () => {
    const store = makeStore();
    store.updateUi({ tab: 'checklist' });
    await renderPosesApp(store);
    expect(store.getSnapshot().ui.tab).toBe('poses');
  });
});
