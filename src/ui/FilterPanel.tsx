// Bottom filter panel shell: a grabber on top, collapsible content below, and a slot for a floating action button that rides the panel's top edge.
// Shared by the screens that filter from the thumb zone (Poses and Checklist); collapsed state lives in FilterPanelStore, not here.
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { createCollapseMotion } from './FilterPanelMotion';
import { Grabber, GRABBER_ROW_HEIGHT, GRABBER_TOUCH } from './SheetFrameGrabber';
import { space, useTheme } from './theme';

// Gap between the floating slot and the panel's top edge; a screen's scroll content pads its bottom by the slot's size plus this.
export const FLOATING_GAP = space.m;

export function FilterPanel(props: {
  /** What the panel holds, for the grabber's VoiceOver label ("Filters" on Poses, "Lists" on Checklist). */
  label: string;
  collapsed: boolean;
  onCollapsedChange(collapsed: boolean): void;
  /** Rendered above the panel's top edge, right-aligned, and moves with the panel's height. */
  floating?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const { collapsed, onCollapsedChange } = props;
  const { t } = useTheme();

  const [motion] = useState(() => createCollapseMotion(collapsed));
  useEffect(() => {
    motion.setLatest({ collapsed, onCollapsedChange });
  }, [motion, collapsed, onCollapsedChange]);
  useEffect(() => motion.watchReduceMotion(), [motion]);
  // The stored state can change from outside a drag (a tap, or a restore), so the animation follows the prop.
  useEffect(() => {
    motion.animateTo(collapsed);
  }, [motion, collapsed]);

  // Natural height of the content, measured while it is laid out in flow. null until the first layout.
  const [contentHeight, setContentHeight] = useState<number | null>(null);

  // Before the first measurement an expanded panel is natural height and a collapsed one is 0, so a cold start in either state does not flash.
  const height =
    contentHeight === null ? (collapsed ? 0 : undefined) : motion.progress.interpolate({ inputRange: [0, 1], outputRange: [0, contentHeight] });

  return (
    <View testID="filter-panel" style={[styles.panel, { backgroundColor: t.chrome, borderTopColor: t.hairline, boxShadow: t.shadowChrome }]}>
      {props.floating === undefined ? null : <View style={styles.floating} pointerEvents="box-none">{props.floating}</View>}
      <View testID="filter-panel-grabber-row" style={styles.grabberRow} {...motion.panHandlers}>
        {/* The pill lives in the row so it centres on the row; the touch layer below only catches touches (its own centre is 2 pt into the row). */}
        <Grabber testID="filter-panel-grabber-pill" />
        <Pressable
          testID="filter-panel-grabber"
          accessibilityRole="button"
          accessibilityLabel={props.label}
          accessibilityHint={collapsed ? 'Shows the filters' : 'Hides the filters'}
          accessibilityState={{ expanded: !collapsed }}
          onPress={() => onCollapsedChange(!collapsed)}
          style={styles.grabberTouch}
        />
      </View>
      <Animated.View testID="filter-panel-clip" style={[styles.clip, height === undefined ? null : { height }]}>
        <View
          testID="filter-panel-content"
          accessibilityElementsHidden={collapsed}
          importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
          pointerEvents={collapsed ? 'none' : 'auto'}
          onLayout={(e) => {
            motion.setContentHeight(e.nativeEvent.layout.height);
            setContentHeight(e.nativeEvent.layout.height);
          }}
          // In flow only until the first measurement. After that it is absolute inside the clip, because an in-flow child of a clip squeezed to
          // 0 or a few points can report that squeezed height, which then became the "full" height (Checklist re-expanded to a 6 pt sliver).
          style={contentHeight === null && !collapsed ? styles.content : [styles.content, styles.measured]}>
          {props.children}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderTopWidth: 1 },
  // Absolute against the panel's top edge, so it follows the panel as the height animates; it sits over the content above, not in the layout.
  floating: { position: 'absolute', right: space.l, bottom: '100%', marginBottom: FLOATING_GAP },
  grabberRow: { height: GRABBER_ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  // Centered on the pill's x, overlapping the content above (see GRABBER_TOUCH); the row's pan handlers still see its touches by bubbling.
  grabberTouch: { position: 'absolute', ...GRABBER_TOUCH, alignSelf: 'center' },
  clip: { overflow: 'hidden' },
  measured: { position: 'absolute', left: 0, right: 0, top: 0 },
  content: { paddingBottom: space.s, gap: space.s },
});
