// D4 look of the pose grid's drag (docs/todo/pose-grid-reorder.md): what the lifted tile and the landing slot look like.
// Prior art: iOS lifts the item (bigger, with a shadow) and the neighbours move aside live (Apple HIG drag and drop; MacStories iOS 11 review, "The Four Stages of Drag and Drop"); sortables' own `insert` strategy shifts neighbours, so the slot is marked with a placeholder outline.
import type { ViewStyle } from 'react-native';
import { radii, type Tokens } from '../../ui/theme';

/** 2 pt, the same gold ring width the D4 alternative named; the checklist's native list has no lift ring to copy (@expo/ui exposes no lift event, docs/complete/checklist-ui-2026-10.md). */
export const LIFT_RING_WIDTH = 2;

/** `#RRGGBB` plus an alpha to `rgba(...)`, for tinting a theme colour without a second token. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Room above the first row for the lifted tile: half its 1.06 growth (~5 pt on a 163 pt tile) plus the ring and some shadow. The grid's ScrollView clips at its edge, and it is
 * moved up by this much (negative margin) so the first row stays where it was. Sides need none: the 16 pt gutter already holds ~4 pt growth plus the ring.
 */
export const LIFT_BLEED = 12;

export type LiftLook = {
  activeItemScale: number;
  /** The library's own shadow (black, radius 5, no offset). Its colour cannot change, so on dark the ring shadow below carries the rim. */
  activeItemShadowOpacity: number;
  ringColor: string;
  /** L4 stack from the tokens: a soft drop shadow on light, a 0.5 pt white rim plus shadow on dark, because a black shadow is invisible on a near-black ground. */
  ringShadow: string;
  dropIndicatorStyle: ViewStyle;
};

export function liftLook(t: Tokens, reduceMotion: boolean): LiftLook {
  return {
    // Under Reduce Motion the tile does not grow; the ring and shadow still show the lift (motion is never the only cue).
    activeItemScale: reduceMotion ? 1 : 1.06,
    activeItemShadowOpacity: 0.45,
    ringColor: t.accent,
    ringShadow: t.shadowFab,
    dropIndicatorStyle: {
      backgroundColor: withAlpha(t.accent, 0.16),
      borderColor: t.accent,
      borderRadius: radii.tile,
      borderStyle: 'dashed',
      borderWidth: LIFT_RING_WIDTH,
      flex: 1,
    },
  };
}
