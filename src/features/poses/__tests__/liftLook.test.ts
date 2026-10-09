// D4 (docs/todo/pose-grid-reorder.md): the lifted tile's gold ring and shadow, and the drop indicator, per scheme and Reduce Motion.
import { darkTokens, lightTokens, radii } from '../../../ui/theme';
import { GRID_GUTTER, tileWidthFor } from '../PoseTile';
import { LIFT_BLEED, LIFT_RING_WIDTH, liftLook, withAlpha } from '../liftLook';

describe('withAlpha', () => {
  it('turns a #RRGGBB hex into an rgba string', () => {
    expect(withAlpha('#D9B95B', 0.16)).toBe('rgba(217,185,91,0.16)');
  });
});

describe.each([
  ['dark', darkTokens],
  ['light', lightTokens],
])('liftLook on %s', (_name, t) => {
  it('rings the lifted tile in the accent at the same 2 pt as the other gold ring', () => {
    const look = liftLook(t, false);
    expect(LIFT_RING_WIDTH).toBe(2);
    expect(look.ringColor).toBe(t.accent);
  });

  it('lifts with the top elevation stack, which carries the dark rim, and a library shadow strong enough to see', () => {
    const look = liftLook(t, false);
    expect(look.ringShadow).toBe(t.shadowFab);
    expect(look.activeItemShadowOpacity).toBeGreaterThanOrEqual(0.4);
  });

  it('marks the landing slot with a dashed accent outline over a faint accent tint, in the tile radius', () => {
    const { dropIndicatorStyle: s } = liftLook(t, false);
    expect(s).toMatchObject({ borderStyle: 'dashed', borderColor: t.accent, borderWidth: 2, borderRadius: radii.tile, backgroundColor: withAlpha(t.accent, 0.16) });
  });

  it('scales the lifted tile 1.06, and not at all under Reduce Motion', () => {
    expect(liftLook(t, false).activeItemScale).toBe(1.06);
    expect(liftLook(t, true).activeItemScale).toBe(1);
  });
});

describe('LIFT_BLEED', () => {
  it.each([320, 402, 440])('covers half the 1.06 growth of a tile plus the ring on a %i pt wide screen', (width) => {
    const tileHeight = (tileWidthFor(width) * 4) / 3;
    expect(LIFT_BLEED).toBeGreaterThanOrEqual(((1.06 - 1) / 2) * tileHeight + LIFT_RING_WIDTH);
  });

  it('the side gutter already covers the growth of a column tile', () => {
    expect(GRID_GUTTER).toBeGreaterThanOrEqual(((1.06 - 1) / 2) * tileWidthFor(440) + LIFT_RING_WIDTH);
  });
});
