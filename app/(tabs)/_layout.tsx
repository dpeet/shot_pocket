import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { useTheme } from '../../src/ui/theme';

export default function TabsLayout() {
  // Tokens follow iOS appearance, because a hard-coded dark bar showed under a light screen in the C3 simulator run.
  const { t } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accentText,
        tabBarInactiveTintColor: t.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: {
          backgroundColor: t.surface,
          borderTopColor: t.hairline,
          borderTopWidth: 1,
        },
      }}>
      <Tabs.Screen
        name="poses"
        options={{
          title: 'Poses',
          tabBarIcon: ({ color, size }) => (
            <SymbolView name="square.grid.2x2" tintColor={color} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="checklist"
        options={{
          title: 'Checklist',
          tabBarIcon: ({ color, size }) => (
            <SymbolView name="checklist" tintColor={color} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
