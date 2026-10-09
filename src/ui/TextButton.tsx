// The one text-only button (Undo, New list, sheet Cancel and Save, Delete): 17/600, at least 44 pt tall, dims on press.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Press } from './Press';
import { MIN_TARGET, useTheme } from './theme';

/** The button's own horizontal padding: its ink sits this far in from its box, so a screen aligns the ink by subtracting it from the edge it wants. */
export const TEXT_BUTTON_INSET = 12;

export function TextButton(props: {
  label: string;
  /** `accent` is gold text (accentText, readable on light), `danger` red, `muted` for Cancel. */
  tone: 'accent' | 'danger' | 'muted';
  onPress(): void;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityState?: { disabled?: boolean };
  disabled?: boolean;
  /** An SF Symbol shown before the label. */
  icon?: string;
}): ReactElement {
  const { t } = useTheme();
  const colour = props.tone === 'accent' ? t.accentText : props.tone === 'danger' ? t.danger : t.textMuted;
  return (
    <Press
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={props.accessibilityState}
      disabled={props.disabled}
      onPress={props.onPress}
      feedback="dim"
      style={styles.button}>
      {props.icon === undefined ? null : <SymbolView name={props.icon as never} tintColor={colour} size={20} />}
      <Text style={[styles.label, { color: colour }]}>{props.label}</Text>
    </Press>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: MIN_TARGET, minWidth: MIN_TARGET, paddingHorizontal: TEXT_BUTTON_INSET, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { fontSize: 17, fontWeight: '600' },
});
