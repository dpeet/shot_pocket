import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { effectiveTag } from '../../../domain/poses';
import { pack } from '../__fixtures__/fixturePack';
import type { DocsStore } from '../../../storage/docsStore';
import { createMemoryKvStore } from '../../../storage/kv';
import { getDefaultPoseDragModeStore } from '../../../storage/poseDragMode';
import { makeStore, renderPosesApp } from '../__fixtures__/renderPoses';

jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'));
// The pose order, drag switch and filter panel stores open the sqlite kv, which Jest cannot; a memory kv keeps their reads quiet.
jest.mock('../../../storage/kv', () => {
  const actual = jest.requireActual('../../../storage/kv');
  return { ...actual, createSqliteKvStore: () => actual.createMemoryKvStore() };
});

// These suites test the viewer, so they open it from the FlatList grid, whose tap opens at once; the sortable grid defers the open (poseReorder.test.tsx).
beforeEach(() => getDefaultPoseDragModeStore().set(false));

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits · B details · C ceremony · D untagged
// Hide used lives on the Event screen now, so the tests set the UiState field the Poses tab reads.
const hideUsed = (store: DocsStore) =>
  act(async () => {
    store.updateUi({ hideUsed: true });
  });
const text = (testID: string) => screen.getByTestId(testID).props.children;
const tileIds = () => screen.queryAllByTestId(/^pose-tile-/).map((el) => String(el.props.testID).replace('pose-tile-', ''));


describe('pose viewer', () => {
  it('opens on the tapped pose with "<i> / <n>" and "<moment> · unused"', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${C}`));
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
    expect(text('viewer-position')).toBe('3 / 4');
    expect(text('viewer-meta')).toBe('Ceremony · unused');
    expect(screen.queryByTestId('viewer-cue')?.props.children).toBe('walk slowly toward the camera');
    expect(store.getSnapshot().ui.viewerPoseId).toBe(C);
  });

  it('hides the cue when the pose has none', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${B}`));
    expect(screen.queryByTestId('viewer-cue')).toBeNull();
  });

  it('pages with the edge zones and by swiping, writing viewerPoseId on each change and clearing it on close', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-next-zone'));
    expect(text('viewer-position')).toBe('2 / 4');
    expect(store.getSnapshot().ui.viewerPoseId).toBe(B);
    await fireEvent.press(screen.getByTestId('viewer-prev-zone'));
    expect(text('viewer-position')).toBe('1 / 4');
    await fireEvent(screen.getByTestId('viewer-pager'), 'momentumScrollEnd', {
      nativeEvent: { contentOffset: { x: Dimensions.get('window').width * 3, y: 0 } },
    });
    expect(text('viewer-position')).toBe('4 / 4');
    expect(text('viewer-meta')).toBe('Untagged · unused');
    expect(store.getSnapshot().ui.viewerPoseId).toBe(D);
    await fireEvent.press(screen.getByTestId('viewer-close'));
    expect(store.getSnapshot().ui.viewerPoseId).toBeNull();
    expect(tileIds()).toEqual([A, B, C, D]);
  });

  it('the check marks the pose used and returns to the grid, where the "Marked used" toast Undo un-uses it', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-check'));
    expect(store.getSnapshot().event.usedPoseIds.has(A)).toBe(true);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
    expect(store.getSnapshot().ui.viewerPoseId).toBeNull();
    expect(screen.getByTestId('screen-poses')).toBeTruthy();
    expect(screen.getByText('Marked used')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(store.getSnapshot().event.usedPoseIds.has(A)).toBe(false);
    await waitFor(() => expect(screen.queryByTestId('toast')).toBeNull()); // after the exit fade
  });

  it('under Hide used the tile leaves the grid at once, and the grid Undo brings it back', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await hideUsed(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-check'));
    expect(tileIds()).toEqual([B, C, D]);
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(tileIds()).toEqual([A, B, C, D]);
  });

  it('D18: the check on a used pose marks it unused and stays in the viewer, with a "Marked unused" toast whose Undo marks it used again', async () => {
    const store = makeStore();
    store.actions.setPoseUsed(A, true);
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    expect(screen.getByTestId('viewer-check').props.accessibilityLabel).toBe('Used. Tap to unmark');
    await fireEvent.press(screen.getByTestId('viewer-check'));
    expect(store.getSnapshot().event.usedPoseIds.has(A)).toBe(false);
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
    expect(store.getSnapshot().ui.viewerPoseId).toBe(A);
    expect(screen.getByText('Marked unused')).toBeTruthy();
    expect(screen.getByTestId('viewer-check').props.accessibilityLabel).toBe('Mark used');
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(store.getSnapshot().event.usedPoseIds.has(A)).toBe(true);
  });

  it('the toast does not reappear when the grid regains focus later', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-check'));
    await fireEvent.press(screen.getByTestId('toast-undo'));
    await waitFor(() => expect(screen.queryByTestId('toast')).toBeNull());
    await fireEvent.press(screen.getByTestId(`pose-tile-${B}`));
    await fireEvent.press(screen.getByTestId('viewer-close'));
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('reopens at the stored pose after a cold start', async () => {
    const kv = createMemoryKvStore();
    makeStore(kv).updateUi({ viewerPoseId: C });
    await renderPosesApp(makeStore(kv));
    expect(screen.getByTestId('screen-viewer')).toBeTruthy();
    expect(text('viewer-position')).toBe('3 / 4');
  });

  it('falls back to the full manifest order when the stored pose is no longer in the filtered list', async () => {
    const kv = createMemoryKvStore();
    const before = makeStore(kv);
    before.actions.setPoseUsed(C, true);
    before.updateUi({ hideUsed: true, viewerPoseId: C });
    await renderPosesApp(makeStore(kv));
    expect(text('viewer-position')).toBe('3 / 4');
  });

  it('closes itself when the stored pose is not in the pack', async () => {
    const kv = createMemoryKvStore();
    const before = makeStore(kv);
    before.updateUi({ viewerPoseId: 'ffffffffffff' });
    const store = makeStore(kv);
    await renderPosesApp(store);
    expect(screen.queryByTestId('screen-viewer')).toBeNull();
    expect(store.getSnapshot().ui.viewerPoseId).toBeNull();
  });
});

describe('tag edit sheet', () => {
  it('a tag edit moves the pose to the new moment chip, and the toast Undo reverts it', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    expect(screen.getByTestId('sheet-tags')).toBeTruthy();
    expect(screen.getByTestId('tag-moment-couple-portraits')).toBeSelected();
    await fireEvent.press(screen.getByTestId('tag-moment-reception'));
    await fireEvent.press(screen.getByTestId('sheet-save'));
    expect(screen.queryByTestId('sheet-tags')).toBeNull();
    expect(effectiveTag(A, pack.tags, store.getSnapshot().posesDoc).moment).toBe('reception');
    expect(text('viewer-meta')).toBe('Reception · unused');
    expect(screen.getByText('Tags saved')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('viewer-close'));
    await fireEvent.press(screen.getByTestId('chip-moment-reception'));
    expect(tileIds()).toEqual([A]);
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    expect(tileIds()).toEqual([]);

    await fireEvent.press(screen.getByTestId('chip-moment-all'));
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    await fireEvent.press(screen.getByTestId('tag-moment-details'));
    await fireEvent.press(screen.getByTestId('sheet-save'));
    expect(text('viewer-meta')).toBe('Details · unused');
    await fireEvent.press(screen.getByTestId('toast-undo'));
    expect(text('viewer-meta')).toBe('Reception · unused');
  });

  it('caps looks at three and shows the cap in the label', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    expect(screen.getByText('LOOKS · up to 3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tag-look-playful')); // now romantic, classic, playful
    await fireEvent.press(screen.getByTestId('tag-look-editorial')); // a 4th does nothing
    expect(screen.getByTestId('tag-look-playful')).toBeSelected();
    expect(screen.getByTestId('tag-look-editorial')).not.toBeSelected();
    await fireEvent.press(screen.getByTestId('tag-look-romantic')); // deselect frees a slot
    await fireEvent.press(screen.getByTestId('tag-look-editorial'));
    expect(screen.getByTestId('tag-look-editorial')).toBeSelected();
  });

  it('Save writes only the changed fields, Cancel writes nothing', async () => {
    const store = makeStore();
    await renderPosesApp(store);
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    await fireEvent.changeText(screen.getByTestId('tag-cue'), 'new cue');
    await fireEvent.press(screen.getByTestId('sheet-save'));
    expect(Object.keys(store.getSnapshot().posesDoc.registers)).toEqual([`pose/${A}/cue`]);
    expect(text('viewer-cue')).toBe('new cue');

    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    await fireEvent.press(screen.getByTestId('tag-moment-reception'));
    await fireEvent.press(screen.getByTestId('sheet-cancel'));
    expect(Object.keys(store.getSnapshot().posesDoc.registers)).toEqual([`pose/${A}/cue`]);
    expect(text('viewer-meta')).toBe('Couple portraits · unused');
  });

  it('Save with no changes closes without a toast', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
    await fireEvent.press(screen.getByTestId('viewer-edit-tags'));
    await fireEvent.press(screen.getByTestId('sheet-save'));
    expect(screen.queryByTestId('sheet-tags')).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
  });
});
