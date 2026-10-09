// The one grabber drawing, shared by the bottom filter panel and the sheets (SheetFrame), so the two never drift apart (audit F5, pick G1).
import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { radii, useTheme } from './theme';

export const GRABBER = { width: 36, height: 5, opacity: 0.4 } as const;

// The panel's visible grabber row is 24 pt; its touch area is a 44x160 view that starts 20 pt above the row and overlaps the content, so the
// target is 44 pt without spending 44 pt of layout on a 5 pt pill. An overlapping view, not hitSlop, because Fabric does not hit-test a child
// outside its non-overflowing parent.
export const GRABBER_ROW_HEIGHT = 24;
export const GRABBER_TOUCH = { width: 160, height: 44, top: -20 } as const;

export function Grabber(props: { testID?: string }): ReactElement {
  const { t } = useTheme();
  return <View testID={props.testID} style={[styles.pill, { backgroundColor: t.textMuted }]} />;
}

const styles = StyleSheet.create({
  pill: { width: GRABBER.width, height: GRABBER.height, borderRadius: radii.chip, opacity: GRABBER.opacity },
});
