// Fade-in/out presence for a conditionally shown element: stays mounted through the exit, unmounts when it ends.
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

export const ENTER_MS = 200; // ease-out: arrives fast, settles gently
export const EXIT_MS = 150; // ease-in: leaves quicker than it came

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => live && setReduce(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** `progress` runs 0 (hidden) to 1 (shown); `mounted` is true from show until the exit finishes. */
export function usePresence(visible: boolean): { mounted: boolean; progress: Animated.Value } {
  const [mounted, setMounted] = useState(visible);
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));
  if (visible && !mounted) setMounted(true); // render-time update, not in the effect, so the first shown frame is already mounted
  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? ENTER_MS : EXIT_MS,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, progress]);
  return { mounted, progress };
}
