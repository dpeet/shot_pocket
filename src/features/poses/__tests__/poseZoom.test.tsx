import { act, fireEvent, screen } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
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

const [A, B] = TINY_POSE_IDS;
// The worklets mock hands scheduleOnRN calls to queueMicrotask, which the router test harness's fake timers hold back until advanced.
const flushWorkletCallbacks = async () => {
  jest.advanceTimersByTime(0);
};
const pagerScrolls = () => screen.getByTestId('viewer-pager').props.scrollEnabled !== false;
const pinchTo = (scale: number) =>
  act(async () => {
    fireGestureHandler(getByGestureTestId('viewer-pinch'), [
      { state: State.BEGAN, scale: 1, focalX: 200, focalY: 300 },
      { state: State.ACTIVE, scale: 1, focalX: 200, focalY: 300 },
      { scale, focalX: 200, focalY: 300 },
      { state: State.END, scale, focalX: 200, focalY: 300 },
    ]);
    await flushWorkletCallbacks();
  });
const doubleTap = () =>
  act(async () => {
    fireGestureHandler(getByGestureTestId('viewer-double-tap'), [
      { state: State.BEGAN, x: 300, y: 200 },
      { state: State.ACTIVE, x: 300, y: 200 },
      { state: State.END, x: 300, y: 200 },
    ]);
    await flushWorkletCallbacks();
  });

async function openViewer() {
  await renderPosesApp(makeStore());
  await fireEvent.press(screen.getByTestId(`pose-tile-${A}`));
  // jest has no layout pass, so give the zoom area the size a phone would.
  await fireEvent(screen.getByTestId('viewer-area'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 600 } } });
}

describe('pose viewer zoom', () => {
  it('at 1x the pager swipes and the edge zones are there, exactly as before', async () => {
    await openViewer();
    expect(pagerScrolls()).toBe(true);
    expect(screen.getByTestId('viewer-next-zone')).toBeTruthy();
  });

  it('pinching in switches the swipe-between-poses scroll off and hides the edge zones, and pinching back out restores both', async () => {
    await openViewer();
    await pinchTo(2);
    expect(pagerScrolls()).toBe(false);
    expect(screen.queryByTestId('viewer-next-zone')).toBeNull();
    await pinchTo(0.4); // relative to the zoom it started from, so this ends clamped at 1x
    expect(pagerScrolls()).toBe(true);
    expect(screen.getByTestId('viewer-next-zone')).toBeTruthy();
  });

  it('double tap zooms in and a second double tap zooms back out', async () => {
    await openViewer();
    await doubleTap();
    expect(pagerScrolls()).toBe(false);
    await doubleTap();
    expect(pagerScrolls()).toBe(true);
  });

  it('closing the viewer while zoomed leaves the next pose unzoomed', async () => {
    await openViewer();
    await doubleTap();
    await fireEvent.press(screen.getByTestId('viewer-close'));
    await fireEvent.press(screen.getByTestId(`pose-tile-${B}`));
    expect(pagerScrolls()).toBe(true);
  });
});
