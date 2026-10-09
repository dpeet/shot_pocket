// "◷ Waiting · N ↓": shows when the focused list has Waiting rows and their header is off screen; tap jumps to them.
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactElement } from 'react';
import { Animated, Easing, StyleSheet, Text } from 'react-native';
import { Press } from '../../ui/Press';
import { MIN_TARGET, radii, useTheme } from '../../ui/theme';
import { ENTER_MS, EXIT_MS, usePresence, useReduceMotion } from '../../ui/usePresence';

/**
 * `bottom` is measured from the screen root's bottom edge. `lift` is how far the pill rides up while a toast shows;
 * it animates as translateY (native driver can't animate `bottom`). `visible` false fades it out, then unmounts.
 */
export function WaitingPill(props: { count: number; visible: boolean; bottom: number; lift: number; onPress(): void }): ReactElement | null {
  const { t } = useTheme();
  const reduceMotion = useReduceMotion();
  const { mounted, progress } = usePresence(props.visible);
  const [shift] = useState(() => new Animated.Value(0));
  // Keep the last count on screen while fading out (the screen's count is 0 by then).
  const [lastCount, setLastCount] = useState(props.count);
  if (props.visible && props.count !== lastCount) setLastCount(props.count);
  useEffect(() => {
    if (reduceMotion) {
      shift.setValue(-props.lift); // jump, don't travel: the pill must still clear the toast
      return;
    }
    const anim = Animated.timing(shift, {
      toValue: -props.lift,
      duration: props.lift > 0 ? ENTER_MS : EXIT_MS,
      easing: props.lift > 0 ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [props.lift, reduceMotion, shift]);
  if (!mounted) return null;
  return (
    <Animated.View
      testID="waiting-pill-anchor"
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: props.bottom, opacity: progress, transform: [{ translateY: shift }] }]}>
      <Press
        testID="waiting-pill"
        accessibilityRole="button"
        accessibilityLabel={`${lastCount} waiting below. Jump to Waiting`}
        onPress={props.onPress}
        feedback="surface"
        // `surface`, not the L3 tone: the pill's blue `later` text reaches Lc 61 on L1 but only 58 on L3 (design audit, elevation caveat).
        rest={t.surface}
        elevation="object"
        style={[styles.pill, { borderColor: t.later }]}>
        <SymbolView name="clock" tintColor={t.later} size={18} />
        <Text style={[styles.text, { color: t.later }]}>{`Waiting · ${lastCount}`}</Text>
        <SymbolView name="arrow.down" tintColor={t.later} size={16} />
      </Press>
    </Animated.View>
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
  },
  text: { fontSize: 15, fontWeight: '700' },
});
