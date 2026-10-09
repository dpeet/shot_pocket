// The one 44 pt pill button: primary is gold (Add shot), secondary is `fill` (Show used).
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Press } from './Press';
import { MIN_TARGET, radii, useTheme } from './theme';

export function PillButton(props: {
  label: string;
  variant: 'primary' | 'secondary';
  onPress(): void;
  testID?: string;
  accessibilityLabel?: string;
  /** An SF Symbol shown before the label. */
  icon?: string;
}): ReactElement {
  const { t } = useTheme();
  const primary = props.variant === 'primary';
  const ink = primary ? t.accentInk : t.text;
  return (
    <Press
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      onPress={props.onPress}
      feedback={primary ? 'gold' : 'surface'}
      rest={primary ? t.accent : t.fill}
      style={[styles.pill, props.icon === undefined ? styles.plain : styles.withIcon]}>
      {props.icon === undefined ? null : <SymbolView name={props.icon as never} tintColor={ink} size={18} />}
      <Text style={[styles.label, { color: ink }]}>{props.label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  pill: { minHeight: MIN_TARGET, borderRadius: radii.chip, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  plain: { paddingHorizontal: 20 },
  withIcon: { paddingLeft: 10, paddingRight: 14 },
  label: { fontSize: 15, fontWeight: '700' },
});
