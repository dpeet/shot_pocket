// Bottom filter panel shell: a grabber on top, collapsible content below, and a slot for a floating action button that rides the panel's top edge.
// Shared by the screens that filter from the thumb zone (Poses now, Checklist later); collapsed state lives in FilterPanelStore, not here.
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { radii, space, useTheme } from './theme';

// Motion-design table: 200-300 ms for an enter, ease-out when it arrives and ease-in when it leaves.
// Collapsing is the leaving direction and is a bit quicker, because the user is dismissing it.
const EXPAND_MS = 250;
const COLLAPSE_MS = 200;
// px/ms; above this a drag is a flick and decides the direction whatever the position. 0.5 px/ms is about 500 px/s.
const FLICK_VELOCITY = 0.5;
const DRAG_START_PX = 8;
const GRABBER_ROW_HEIGHT = 28;
// 28 pt visible row + 16 pt of hit slop above it = the 44 pt minimum target; below the row the chips take the touches.
const GRABBER_HIT_SLOP = { top: 16, left: 40, right: 40, bottom: 0 };

/** Where a released drag ends: `progress` is 1 expanded .. 0 collapsed, `vy` is px/ms with positive = downwards. */
export function settleCollapsed(progress: number, vy: number): boolean {
  if (vy > FLICK_VELOCITY) return true;
  if (vy < -FLICK_VELOCITY) return false;
  return progress < 0.5;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

export function FilterPanel(props: {
  collapsed: boolean;
  onCollapsedChange(collapsed: boolean): void;
  /** Rendered above the panel's top edge, right-aligned, and moves with the panel's height. */
  floating?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const { collapsed, onCollapsedChange } = props;
  const { t } = useTheme();

  // Reduce Motion removes the travel: the panel jumps to its end state.
  const reduceMotion = useRef(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => {
        reduceMotion.current = on;
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
      reduceMotion.current = on;
    });
    return () => sub.remove();
  }, []);

  // 1 = fully expanded, 0 = grabber only. Height is JS-driven (not the native driver) because the layout, and the FAB riding on it, must follow.
  const progress = useRef(new Animated.Value(collapsed ? 0 : 1)).current;
  const current = useRef(collapsed ? 0 : 1);
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      current.current = value;
    });
    return () => progress.removeListener(id);
  }, [progress]);

  // Natural height of the content, measured while it is laid out in flow. null until the first layout.
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const contentHeightRef = useRef(0);

  const animateTo = (toCollapsed: boolean): void => {
    progress.stopAnimation();
    const to = toCollapsed ? 0 : 1;
    if (current.current === to) return;
    if (reduceMotion.current) {
      progress.setValue(to);
      return;
    }
    Animated.timing(progress, {
      toValue: to,
      duration: toCollapsed ? COLLAPSE_MS : EXPAND_MS,
      easing: toCollapsed ? Easing.in(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };
  const animateToRef = useRef(animateTo);
  animateToRef.current = animateTo;

  // The stored state can change from outside a drag (tap, or a restore), so the animation follows the prop.
  useEffect(() => {
    animateToRef.current(collapsed);
  }, [collapsed]);

  const drag = useRef({ start: 1 });
  const responder = useMemo(
    () =>
      PanResponder.create({
        // Only a vertical move past a small slop takes over, so a tap still reaches the Pressable.
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > DRAG_START_PX && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => {
          progress.stopAnimation();
          drag.current.start = current.current;
        },
        onPanResponderMove: (_e, g) => {
          const h = contentHeightRef.current;
          if (h > 0) progress.setValue(clamp01(drag.current.start - g.dy / h));
        },
        onPanResponderRelease: (_e, g) => {
          const toCollapsed = settleCollapsed(current.current, g.vy);
          onCollapsedChangeRef.current(toCollapsed);
          // Same state as before means the effect above does not run, so settle the panel back here.
          animateToRef.current(toCollapsed);
        },
        onPanResponderTerminate: () => animateToRef.current(collapsedRef.current),
      }),
    [progress],
  );
  const onCollapsedChangeRef = useRef(onCollapsedChange);
  onCollapsedChangeRef.current = onCollapsedChange;
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;

  // Before the first measurement an expanded panel is natural height and a collapsed one is 0, so a cold start in either state does not flash.
  const height = contentHeight === null ? (collapsed ? 0 : undefined) : progress.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] });

  return (
    <View testID="filter-panel" style={[styles.panel, { backgroundColor: t.surface, borderTopColor: t.hairline }]}>
      {props.floating === undefined ? null : <View style={styles.floating} pointerEvents="box-none">{props.floating}</View>}
      <View style={styles.grabberRow} {...responder.panHandlers}>
        <Pressable
          testID="filter-panel-grabber"
          accessibilityRole="button"
          accessibilityLabel="Filters"
          accessibilityHint={collapsed ? 'Shows the filters' : 'Hides the filters'}
          accessibilityState={{ expanded: !collapsed }}
          hitSlop={GRABBER_HIT_SLOP}
          onPress={() => onCollapsedChange(!collapsed)}
          style={styles.grabberTouch}>
          <View style={[styles.grabber, { backgroundColor: t.textMuted }]} />
        </Pressable>
      </View>
      <Animated.View style={[styles.clip, height === undefined ? null : { height }]}>
        <View
          testID="filter-panel-content"
          accessibilityElementsHidden={collapsed}
          importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
          pointerEvents={collapsed ? 'none' : 'auto'}
          onLayout={(e) => {
            contentHeightRef.current = e.nativeEvent.layout.height;
            setContentHeight(e.nativeEvent.layout.height);
          }}
          style={styles.content}>
          {props.children}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopWidth: 1 },
  // Absolute against the panel's top edge, so it follows the panel as the height animates; it sits over the content above, not in the layout.
  floating: { position: 'absolute', right: space.l, bottom: '100%', marginBottom: space.m },
  grabberRow: { height: GRABBER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  grabberTouch: { width: 80, height: GRABBER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  grabber: { width: 36, height: 5, borderRadius: radii.chip },
  clip: { overflow: 'hidden' },
  content: { paddingBottom: space.s, gap: space.s },
});
