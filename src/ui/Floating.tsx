// A floating object (toast): an L3 surface carrying the per-scheme shadow stack. Pressable floating objects (Waiting pill, Shuffle FAB, circle buttons)
// get the same stack from `Press`'s `elevation` prop; presence (fade in and out) is the shared `usePresence` hook the host calls.
import type { ComponentProps, ReactElement } from 'react';
import { Animated, type ViewProps } from 'react-native';
import { elevationShadow, type Elevation } from './Press';
import { useTheme } from './theme';

export function Floating({ level, style, ...props }: Omit<ViewProps, 'style'> & { level: Elevation; style?: ComponentProps<typeof Animated.View>['style'] }): ReactElement {
  const { t } = useTheme();
  return <Animated.View {...props} style={[{ backgroundColor: t.floating, boxShadow: elevationShadow(t, level) }, style]} />;
}
