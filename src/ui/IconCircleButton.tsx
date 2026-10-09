// The one round icon button (header gear, viewer close and tag): 44 pt, `circle` fill plus the L3 shadow, so it reads as a button in both schemes.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { Press } from './Press';
import { MIN_TARGET, useTheme, type Tokens } from './theme';

export function IconCircleButton(props: {
  /** SF Symbol name. */
  symbol: string;
  /** Accessibility label. */
  label: string;
  onPress(): void;
  testID?: string;
  size?: number;
  weight?: 'regular' | 'semibold';
  /** The pose viewer is a black photo ground in both schemes, so it passes the dark tokens. */
  tokens?: Tokens;
}): ReactElement {
  const theme = useTheme();
  const t = props.tokens ?? theme.t;
  return (
    <Press
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      feedback="surface"
      rest={t.circle}
      tokens={t}
      elevation="object"
      style={styles.circle}>
      <SymbolView name={props.symbol as never} tintColor={t.text} size={props.size ?? 22} weight={props.weight ?? 'regular'} />
    </Press>
  );
}

const styles = StyleSheet.create({
  circle: { width: MIN_TARGET, height: MIN_TARGET, borderRadius: MIN_TARGET / 2, alignItems: 'center', justifyContent: 'center' },
});
