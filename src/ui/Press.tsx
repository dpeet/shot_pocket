// The one Pressable every button, chip, row and pill in the app is built on, so pressed feedback (F9) is decided in one place:
// surfaces go to `fill` (or `pressed` when already on fill), gold dims to 0.85, text-only buttons dim to 0.6, all in 100 ms ease-out.
// Under Reduce Motion the colour change is dropped and the press is opacity only, and instant.
import { useState, type ReactElement, type ReactNode } from 'react';
import { Animated, Easing, Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme, type Tokens } from './theme';
import { useReduceMotion } from './usePresence';

export const PRESS_MS = 100;
/** A disabled Press rests at this opacity (the Save button of a sheet with nothing to save). */
const DISABLED_OPACITY = 0.4;
/** Reduce Motion presses a surface by opacity alone, so the press is still visible without a colour change. */
const REDUCED_SURFACE_OPACITY = 0.7;

export type PressFeedback = 'surface' | 'gold' | 'dim';
export type Elevation = 'object' | 'fab';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** The resting and pressed colour and opacity of a feedback kind; exported for tests. */
export function pressedLook(
  feedback: PressFeedback,
  rest: string | undefined,
  t: Tokens,
  reduceMotion: boolean,
): { rest: string; pressed: string; restOpacity: number; pressedOpacity: number } {
  if (feedback === 'gold') {
    const colour = rest ?? t.accent;
    return { rest: colour, pressed: colour, restOpacity: 1, pressedOpacity: 0.85 };
  }
  if (feedback === 'dim') {
    return { rest: rest ?? 'transparent', pressed: rest ?? 'transparent', restOpacity: 1, pressedOpacity: 0.6 };
  }
  const pressedColour = rest === t.fill ? t.pressed : t.fill;
  // A transparent rest is the pressed colour at alpha 0, because interpolating from `transparent` (black at alpha 0) would pass through grey.
  const restColour = rest ?? `${pressedColour}00`;
  if (reduceMotion) return { rest: restColour, pressed: restColour, restOpacity: 1, pressedOpacity: REDUCED_SURFACE_OPACITY };
  return { rest: restColour, pressed: pressedColour, restOpacity: 1, pressedOpacity: 1 };
}

export function elevationShadow(t: Tokens, level: Elevation): string {
  return level === 'fab' ? t.shadowFab : t.shadowFloating;
}

export type PressProps = Omit<PressableProps, 'style' | 'children'> & {
  feedback: PressFeedback;
  /** Resting background; leave out for a transparent surface. Not part of `style`, because the press animates it. */
  rest?: string;
  elevation?: Elevation;
  /** Overrides the app theme, for the always-dark pose viewer. */
  tokens?: Tokens;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

export function Press({ feedback, rest, elevation, tokens, style, children, onPressIn, onPressOut, disabled, ...props }: PressProps): ReactElement {
  const theme = useTheme();
  const t = tokens ?? theme.t;
  const reduceMotion = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const look = pressedLook(feedback, rest, t, reduceMotion);
  const restOpacity = disabled === true ? DISABLED_OPACITY : look.restOpacity;
  const animateTo = (toValue: number): void => {
    Animated.timing(progress, { toValue, duration: reduceMotion ? 0 : PRESS_MS, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  };
  const animated: Record<string, unknown> = {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [restOpacity, disabled === true ? restOpacity : look.pressedOpacity] }),
  };
  if (feedback !== 'dim' || rest !== undefined) {
    animated.backgroundColor = progress.interpolate({ inputRange: [0, 1], outputRange: [look.rest, look.pressed] });
  }
  if (elevation !== undefined) animated.boxShadow = elevationShadow(t, elevation);
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(event: GestureResponderEvent) => {
        animateTo(1);
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        animateTo(0);
        onPressOut?.(event);
      }}
      style={[style, animated]}>
      {children}
    </AnimatedPressable>
  );
}
