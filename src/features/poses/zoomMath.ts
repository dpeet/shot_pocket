// Pure maths for the viewer's pinch zoom. The image scales about its own centre, so every point here is measured from the view
// centre, and the on-screen position of content point `x` is `translate + scale * x`. All of it is 'worklet' because the gesture
// callbacks call it on the UI thread.

export const MIN_SCALE = 1;
// 4x is enough to check eyes and hands in a 1600 px pose photo on a phone; past it the pixels are visible.
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;
// A pinch that ends within this of 1x counts as unzoomed, so float dust never leaves the pager locked.
export const ZOOMED_ABOVE = 1.01;

export type Point = { x: number; y: number };

export function clampScale(scale: number): number {
  'worklet';
  return Math.min(Math.max(scale, MIN_SCALE), MAX_SCALE);
}

function clampAxis(value: number, limit: number): number {
  'worklet';
  if (limit === 0) return 0; // avoids returning -0
  return Math.min(Math.max(value, -limit), limit);
}

/** Keeps the zoomed image's edges from pulling past the view's edges: at scale s the image overhangs the view by (s-1)/2 of its size per side. */
export function clampTranslate(translate: Point, scale: number, viewWidth: number, viewHeight: number): Point {
  'worklet';
  return {
    x: clampAxis(translate.x, ((scale - 1) * viewWidth) / 2),
    y: clampAxis(translate.y, ((scale - 1) * viewHeight) / 2),
  };
}

/** The translate that keeps the content under `focal` (from the view centre) fixed on screen while the scale changes. */
export function zoomAbout(translate: Point, fromScale: number, toScale: number, focal: Point): Point {
  'worklet';
  const ratio = toScale / fromScale;
  return { x: focal.x - ratio * (focal.x - translate.x), y: focal.y - ratio * (focal.y - translate.y) };
}

/** Double tap toggles: zoomed (or nearly) goes back to 1x, 1x goes to 2.5x at `tap` (view coordinates, origin top-left). */
export function doubleTapTarget(scale: number, translate: Point, tap: Point, viewWidth: number, viewHeight: number): { scale: number; translate: Point } {
  'worklet';
  if (scale > ZOOMED_ABOVE) return { scale: MIN_SCALE, translate: { x: 0, y: 0 } };
  const focal = { x: tap.x - viewWidth / 2, y: tap.y - viewHeight / 2 };
  return {
    scale: DOUBLE_TAP_SCALE,
    translate: clampTranslate(zoomAbout(translate, scale, DOUBLE_TAP_SCALE, focal), DOUBLE_TAP_SCALE, viewWidth, viewHeight),
  };
}
