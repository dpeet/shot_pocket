// The one filter/tag chip: 44 pt, fully round, `fill` when unselected (no border) and gold with ink when selected.
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Press } from './Press';
import { MIN_TARGET, radii, useTheme } from './theme';

export function Chip(props: {
  label: string;
  selected: boolean;
  onPress(): void;
  testID?: string;
  /** Moment chips are bolder and wider than look chips, to read as the primary filter row. */
  strong?: boolean;
}): ReactElement {
  const { t } = useTheme();
  const { selected, strong = false } = props;
  return (
    <Press
      testID={props.testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={props.onPress}
      feedback={selected ? 'gold' : 'surface'}
      rest={selected ? t.accent : t.fill}
      style={[styles.chip, strong ? styles.strong : styles.regular]}>
      <Text style={[styles.label, { fontWeight: strong ? '600' : '500', color: selected ? t.accentInk : t.text }]}>{props.label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: MIN_TARGET, borderRadius: radii.chip, justifyContent: 'center' },
  strong: { paddingHorizontal: 16 },
  regular: { paddingHorizontal: 14 },
  label: { fontSize: 15 },
});
