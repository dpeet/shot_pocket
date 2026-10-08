// One Undo toast per screen instance; a new `show` replaces the current one and restarts the 5 s timer.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MIN_TARGET, radii, type as typeScale, useTheme } from './theme';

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
  if (toast === null) return null;
  const { onUndo } = toast;
  return (
    <View
      key={toast.key}
      testID="toast"
      accessibilityLiveRegion="polite"
      style={[styles.toast, { bottom, backgroundColor: t.raised, borderColor: t.line }]}>
      <Text style={[styles.text, { color: t.text }]}>{toast.text}</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    minHeight: 52,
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
