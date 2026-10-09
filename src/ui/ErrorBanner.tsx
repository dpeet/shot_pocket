// Storage-failure banner (A: "Not saving"). Each screen renders it in flow under its header (D9), so only the middle
// content shrinks and the tab bar and thumb-zone controls never move. It never auto-dismisses: a failing store stays failing.
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useStorageHealth } from '../storage/useDocs';
import { useStorageBannerPreview } from './storageBannerPreview';
import { useTheme } from './theme';

export function ErrorBanner(): ReactElement | null {
  const health = useStorageHealth();
  const { t } = useTheme();
  const preview = useStorageBannerPreview();
  if (health.ok && !preview) return null;
  return (
    <View testID="error-banner" accessibilityRole="alert" style={[styles.card, { backgroundColor: t.dangerFill }]}>
      <SymbolView name="exclamationmark.triangle.fill" tintColor={t.dangerText} size={22} style={styles.icon} />
      <View style={styles.copy}>
        <Text style={[styles.title, { color: t.dangerText }]}>Not saving — screenshot this</Text>
        <Text style={[styles.body, { color: t.dangerText }]}>
          Checks still show on screen but won’t survive a restart. Keep shooting; screenshot the checklist.
        </Text>
      </View>
    </View>
  );
}

/** Root layout only: both tabs stay mounted, so a per-banner haptic would fire once per mounted screen. */
export function useStorageAlertHaptic(): void {
  const { ok } = useStorageHealth();
  // Starts true, so a store that is already failing at mount counts as a transition to not-ok.
  const wasOk = useRef(true);
  useEffect(() => {
    if (wasOk.current && !ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    }
    wasOk.current = ok;
  }, [ok]);
}

const styles = StyleSheet.create({
  card: { marginHorizontal: 16, marginBottom: 8, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  icon: { width: 22, height: 22, marginTop: 1 },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 20 },
});
