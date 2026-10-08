// One Undo toast per screen instance; a new `show` replaces the current one and restarts the 5 s timer.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import { MIN_TARGET, radii, type as typeScale, useTheme } from './theme';
import { TOAST_HEIGHT } from './toastLayout';
import { EXIT_MS, usePresence, useReduceMotion } from './usePresence';

export { EXIT_MS };

export type ToastSpec = { text: string; onUndo?: () => void };
export type ActiveToast = ToastSpec & { key: number };
export const TOAST_MS = 5000;

export function useUndoToast(ms: number = TOAST_MS): { toast: ActiveToast | null; show(spec: ToastSpec): void; clear(): void } {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const clear = useCallback(() => {
    stopTimer();
    setToast(null);
  }, [stopTimer]);

  const show = useCallback(
    (spec: ToastSpec) => {
      stopTimer();
      counter.current += 1;
      setToast({ ...spec, key: counter.current });
      timer.current = setTimeout(() => {
        timer.current = null;
        setToast(null);
      }, ms);
    },
    [ms, stopTimer],
  );

  useEffect(() => stopTimer, [stopTimer]);

  return useMemo(() => ({ toast, show, clear }), [toast, show, clear]);
}

/** `bottom` is the distance from the host's bottom edge; the host decides what sits below (switcher, filter bar, check button). */
export function UndoToast(props: { toast: ActiveToast | null; onDismiss(): void; bottom: number }): ReactElement | null {
  const { t } = useTheme();
  const { toast, onDismiss, bottom } = props;
  const reduceMotion = useReduceMotion();
  const { mounted, progress } = usePresence(toast !== null);
  // Keep the last toast's content on screen while it fades out.
  const [lastToast, setLastToast] = useState<ActiveToast | null>(toast);
  if (toast !== null && toast !== lastToast) setLastToast(toast);
  const shown = toast ?? lastToast;
  if (!mounted || shown === null) return null;
  const { onUndo } = shown;
  return (
    <Animated.View
      key={shown.key}
      testID="toast"
      accessibilityLiveRegion="polite"
      pointerEvents={toast === null ? 'none' : 'auto'}
      style={[
        styles.toast,
        {
          bottom,
          backgroundColor: t.raised,
          borderColor: t.line,
          opacity: progress,
          // Reduce Motion: opacity only, no travel.
          transform: reduceMotion ? [] : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        },
      ]}>
      <Text style={[styles.text, { color: t.text }]}>{shown.text}</Text>
      {onUndo ? (
        <Pressable
          testID="toast-undo"
          accessibilityRole="button"
          accessibilityLabel="Undo"
          onPress={() => {
            onUndo();
            onDismiss();
          }}
          style={styles.undo}>
          <Text style={[styles.undoText, { color: t.accentText }]}>Undo</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    minHeight: TOAST_HEIGHT,
    borderRadius: radii.card,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
    paddingRight: 6,
  },
  text: { flex: 1, fontSize: typeScale.body.fontSize, paddingVertical: 12 },
  undo: { minHeight: MIN_TARGET, paddingHorizontal: 16, justifyContent: 'center' },
  undoText: { fontSize: 17, fontWeight: '600' },
});
