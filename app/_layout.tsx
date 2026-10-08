import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { DEFAULT_EVENT_ID } from '../src/domain/eventDoc';
import { useDeviceNamePrompt } from '../src/features/event/useDeviceNamePrompt';
import { ACTIVE_EVENT_KEY } from '../src/storage/docsStore';
import { createSqliteKvStore } from '../src/storage/kv';
import { useAutoSync } from '../src/sync/useAutoSync';
import { useStorageAlertHaptic } from '../src/ui/ErrorBanner';
import { useTheme } from '../src/ui/theme';

export default function RootLayout() {
  const { t, scheme } = useTheme();
  useAutoSync();
  useStorageAlertHaptic();
  useDeviceNamePrompt();

  // D21: write the active event once when absent. The store already falls back to the default event, so a failure
  // here only warns and must not raise the storage banner.
  useEffect(() => {
    try {
      const kv = createSqliteKvStore();
      if (kv.getItem(ACTIVE_EVENT_KEY) === null) kv.setItem(ACTIVE_EVENT_KEY, DEFAULT_EVENT_ID);
    } catch (error) {
      console.warn('active event key not written', error);
    }
  }, []);

  // Navigation colours come from the tokens (D20), so the native stack/modals never flash the stock theme colours.
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: { ...base.colors, background: t.bg, card: t.surface, text: t.text, primary: t.accent, border: t.hairline },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={navTheme}>
        <Stack screenOptions={{ contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="pose/[id]" options={{ presentation: 'fullScreenModal', headerShown: false }} />
        </Stack>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
