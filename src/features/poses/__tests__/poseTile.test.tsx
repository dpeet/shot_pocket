// P1 on the pose tile (docs/todo/design-pass-2026-10.md 5.1): moment caption on a scrim, hairline outline, 8 / 16 spacing, press look. Both grids render PoseTile, so each is covered.
import { fireEvent, screen } from '@testing-library/react-native';

import { TINY_POSE_IDS } from '../../../domain/__fixtures__/domainFixtures';
import { getDefaultPoseDragModeStore } from '../../../storage/poseDragMode';
import { getDefaultPoseOrderStore } from '../../../storage/poseOrderStore';
import { makeStore, renderPosesApp } from '../__fixtures__/renderPoses';
import { GRID_GAP, GRID_GUTTER, tileOutline, tilePressLook, tileWidthFor } from '../PoseTile';

jest.mock('../../../pack', () => jest.requireActual('../__fixtures__/fixturePack'));
const mockKv = jest.requireActual('../../../storage/kv').createMemoryKvStore();
jest.mock('../../../storage/kv', () => ({ ...jest.requireActual('../../../storage/kv'), createSqliteKvStore: () => mockKv }));

const [A, B, C, D] = TINY_POSE_IDS; // A couple portraits (romantic, classic) · B details · C ceremony · D untagged

const caption = (id: string) => screen.queryByTestId(`tile-caption-${id}`);

describe.each([
  ['sortable grid', true],
  ['FlatList grid', false],
])('tile caption on the %s', (_name, dragOn) => {
  beforeEach(() => {
    getDefaultPoseOrderStore().set([]);
    getDefaultPoseDragModeStore().set(dragOn);
  });

  it('shows the moment alone on every tile while no moment filter is active', async () => {
    await renderPosesApp(makeStore());
    expect(caption(A)?.props.children).toBe('Couple portraits');
    expect(caption(B)?.props.children).toBe('Details');
    expect(caption(D)?.props.children).toBe('Untagged');
  });

  it('hides the captions while a moment filter is active and brings them back on All', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('chip-moment-couple-portraits'));
    expect(screen.getByTestId(`pose-tile-${A}`)).toBeTruthy();
    expect(caption(A)).toBeNull();
    await fireEvent.press(screen.getByTestId('chip-moment-all'));
    expect(caption(A)).not.toBeNull();
  });

  it('keeps the captions under a look filter alone, because the moment is still mixed', async () => {
    await renderPosesApp(makeStore());
    await fireEvent.press(screen.getByTestId('chip-look-editorial'));
    expect(caption(B)?.props.children).toBe('Details');
  });

  it('keeps the tile label and the used state', async () => {
    await renderPosesApp(makeStore());
    expect(screen.getByTestId(`pose-tile-${C}`).props.accessibilityLabel).toBe('Pose 3, Ceremony');
  });
});

describe('tile metrics', () => {
  it('uses a 16 pt gutter and an 8 pt gap', () => {
    expect([GRID_GUTTER, GRID_GAP]).toEqual([16, 8]);
    expect(tileWidthFor(402)).toBe(Math.floor((402 - 32 - 16) / 3));
  });

  it('outlines the tile 8% white on dark and 8% black on light', () => {
    expect(tileOutline('dark')).toBe('rgba(255,255,255,0.08)');
    expect(tileOutline('light')).toBe('rgba(0,0,0,0.08)');
  });

  it('presses to scale 0.97 and opacity 0.9, and by opacity alone under Reduce Motion', () => {
    expect(tilePressLook(false)).toEqual({ scale: 0.97, opacity: 0.9 });
    expect(tilePressLook(true)).toEqual({ scale: 1, opacity: 0.9 });
  });
});
