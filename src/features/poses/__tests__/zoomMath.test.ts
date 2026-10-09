import { DOUBLE_TAP_SCALE, MAX_SCALE, clampScale, clampTranslate, doubleTapTarget, zoomAbout } from '../zoomMath';

const W = 400;
const H = 600;

describe('clampScale', () => {
  it.each([
    [0.4, 1],
    [1, 1],
    [2.2, 2.2],
    [9, MAX_SCALE],
  ])('clampScale(%s) is %s', (input, expected) => {
    expect(clampScale(input)).toBe(expected);
  });
});

describe('clampTranslate', () => {
  it('allows no pan at 1x', () => {
    expect(clampTranslate({ x: 50, y: -30 }, 1, W, H)).toEqual({ x: 0, y: 0 });
  });

  it('limits a 2x image to half a view of travel each way, so its edge stops at the view edge', () => {
    expect(clampTranslate({ x: 500, y: -900 }, 2, W, H)).toEqual({ x: W / 2, y: -H / 2 });
  });

  it('leaves a pan inside the limit alone', () => {
    expect(clampTranslate({ x: 20, y: -40 }, 2, W, H)).toEqual({ x: 20, y: -40 });
  });
});

describe('zoomAbout', () => {
  // `focal` is measured from the view centre, because the image scales about its centre.
  it('keeps the point under the focal point fixed on screen', () => {
    const before = { x: 30, y: -20 };
    const focal = { x: 100, y: 80 };
    const after = zoomAbout(before, 1.5, 3, focal);
    // The content point under the focal point: (focal - translate) / scale must be unchanged.
    expect((focal.x - after.x) / 3).toBeCloseTo((focal.x - before.x) / 1.5);
    expect((focal.y - after.y) / 3).toBeCloseTo((focal.y - before.y) / 1.5);
  });

  it('zooming about the centre from the centre needs no translate', () => {
    expect(zoomAbout({ x: 0, y: 0 }, 1, 2, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('doubleTapTarget', () => {
  it('zooms in to 2.5x at the tap point from 1x, pulling the tapped point toward the centre', () => {
    const target = doubleTapTarget(1, { x: 0, y: 0 }, { x: W / 2 + 100, y: H / 2 }, W, H);
    expect(target.scale).toBe(DOUBLE_TAP_SCALE);
    expect(DOUBLE_TAP_SCALE).toBe(2.5);
    expect(target.translate.x).toBeCloseTo(-150); // 100 - 2.5 * 100
    expect(target.translate.y).toBeCloseTo(0);
  });

  it('clamps the translate when the tap is near an edge', () => {
    const target = doubleTapTarget(1, { x: 0, y: 0 }, { x: W, y: H }, W, H);
    expect(target.translate.x).toBe(-((DOUBLE_TAP_SCALE - 1) * W) / 2);
    expect(target.translate.y).toBe(-((DOUBLE_TAP_SCALE - 1) * H) / 2);
  });

  it('resets to 1x at the origin from any zoomed state', () => {
    expect(doubleTapTarget(2.5, { x: 40, y: 10 }, { x: 10, y: 10 }, W, H)).toEqual({ scale: 1, translate: { x: 0, y: 0 } });
    expect(doubleTapTarget(1.2, { x: 4, y: 1 }, { x: 10, y: 10 }, W, H).scale).toBe(1);
  });
});
