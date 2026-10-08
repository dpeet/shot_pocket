// Motion state for FilterPanel: the 0..1 progress value, the drag-to-collapse responder and the Reduce Motion rule.
// A plain closure instead of refs in the component, because the React Compiler lint forbids reading refs while rendering.
import { AccessibilityInfo, Animated, Easing, PanResponder, type PanResponderInstance } from 'react-native';

// Motion-design table: 200-300 ms for an enter, ease-out when it arrives and ease-in when it leaves.
// Collapsing is the leaving direction and is a bit quicker, because the user is dismissing it.
const EXPAND_MS = 250;
const COLLAPSE_MS = 200;
// px/ms; above this a drag is a flick and decides the direction whatever the position. 0.5 px/ms is about 500 px/s.
const FLICK_VELOCITY = 0.5;
const DRAG_START_PX = 8;

/** Where a released drag ends: `progress` is 1 expanded .. 0 collapsed, `vy` is px/ms with positive = downwards. */
export function settleCollapsed(progress: number, vy: number): boolean {
  if (vy > FLICK_VELOCITY) return true;
  if (vy < -FLICK_VELOCITY) return false;
  return progress < 0.5;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export type CollapseMotion = {
  /** 1 = fully expanded, 0 = grabber only. Driven from JS (not the native driver) because the layout, and the FAB riding on it, must follow. */
  progress: Animated.Value;
  panHandlers: PanResponderInstance['panHandlers'];
  /** Latest props, set from an effect so the responder never sees a stale callback. */
  setLatest(latest: { collapsed: boolean; onCollapsedChange(collapsed: boolean): void }): void;
  setContentHeight(height: number): void;
  animateTo(collapsed: boolean): void;
  /** Subscribes to the Reduce Motion setting; returns the unsubscribe. */
  watchReduceMotion(): () => void;
};

export function createCollapseMotion(initiallyCollapsed: boolean): CollapseMotion {
  const progress = new Animated.Value(initiallyCollapsed ? 0 : 1);
  let value = initiallyCollapsed ? 0 : 1;
  progress.addListener((state) => {
    value = state.value;
  });
  let reduceMotion = false;
  let contentHeight = 0;
  let dragStart = 1;
  let latest = { collapsed: initiallyCollapsed, onCollapsedChange: (_collapsed: boolean): void => {} };

  const animateTo = (collapsed: boolean): void => {
    progress.stopAnimation();
    const to = collapsed ? 0 : 1;
    if (value === to) return;
    if (reduceMotion) {
      // Reduce Motion removes the travel: the panel jumps to its end state.
      progress.setValue(to);
      return;
    }
    Animated.timing(progress, {
      toValue: to,
      duration: collapsed ? COLLAPSE_MS : EXPAND_MS,
      easing: collapsed ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };

  const responder = PanResponder.create({
    // Only a vertical move past a small slop takes over, so a tap still reaches the grabber's Pressable.
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > DRAG_START_PX && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderGrant: () => {
      progress.stopAnimation();
      dragStart = value;
    },
    onPanResponderMove: (_e, g) => {
      if (contentHeight > 0) progress.setValue(clamp01(dragStart - g.dy / contentHeight));
    },
    onPanResponderRelease: (_e, g) => {
      const collapsed = settleCollapsed(value, g.vy);
      latest.onCollapsedChange(collapsed);
      // When the state did not change the panel's effect does not run, so settle it back here.
      animateTo(collapsed);
    },
    onPanResponderTerminate: () => animateTo(latest.collapsed),
  });

  return {
    progress,
    panHandlers: responder.panHandlers,
    setLatest(next) {
      latest = next;
    },
    setContentHeight(height) {
      contentHeight = height;
    },
    animateTo,
    watchReduceMotion() {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((on) => {
          reduceMotion = on;
        })
        .catch(() => {});
      const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
        reduceMotion = on;
      });
      return () => subscription.remove();
    },
  };
}
