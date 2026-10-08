// "◷ Waiting · N ↓": shows when the focused list has Waiting rows and their header is off screen; tap jumps to them.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TARGET, radii, useTheme } from '../../ui/theme';

/** `bottom` is measured from the screen root's bottom edge; the screen raises it when a toast shows. */
export function WaitingPill(props: { count: number; bottom: number; onPress(): void }): ReactElement {
  const { t } = useTheme();
  return (
    <View testID="waiting-pill-anchor" pointerEvents="box-none" style={[styles.wrap, { bottom: props.bottom }]}>
      <Pressable
        testID="waiting-pill"
        accessibilityRole="button"
        accessibilityLabel={`${props.count} waiting below. Jump to Waiting`}
        onPress={props.onPress}
        style={[styles.pill, { borderColor: t.later, backgroundColor: t.raised }]}>
        <SymbolView name="clock" tintColor={t.later} size={18} />
        <Text style={[styles.text, { color: t.later }]}>{`Waiting · ${props.count}`}</Text>
        <SymbolView name="arrow.down" tintColor={t.later} size={16} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    minHeight: MIN_TARGET,
    paddingLeft: 12,
    paddingRight: 16,
    borderRadius: radii.chip,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#000',
    shadowOpacity: 0.55,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 6 },
  },
  text: { fontSize: 15, fontWeight: '700' },
});
