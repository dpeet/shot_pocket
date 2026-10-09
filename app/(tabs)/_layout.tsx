import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../src/ui/theme';

export default function TabsLayout() {
  // Tokens follow iOS appearance, because a hard-coded dark bar showed under a light screen in the C3 simulator run.
  const { t } = useTheme();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accentText,
        tabBarInactiveTintColor: t.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        // Because expo-router's tab item pins its icon and label to the top of a fixed 49 pt bar (justifyContent flex-start, 5 pt padding),
        // so with our 11 pt label the content sat about 2 pt high. Centre it in the item. Only the props that matter on iOS are forwarded;
        // the rest (href, hoverEffect, android_ripple, pressColor) are the library button's web/Android extras.
        tabBarButton: (button) => (
          <Pressable
            testID={button.testID}
            onPress={button.onPress}
            onLongPress={button.onLongPress}
            role={button.role}
            aria-label={button['aria-label']}
            aria-selected={button['aria-selected']}
            accessibilityLargeContentTitle={button.accessibilityLargeContentTitle}
            accessibilityShowsLargeContentViewer={button.accessibilityShowsLargeContentViewer}
            style={[button.style, { justifyContent: 'center' }]}>
            {button.children}
          </Pressable>
        ),
        tabBarStyle: {
          backgroundColor: t.surface,
          borderTopColor: t.hairline,
          borderTopWidth: 1,
          // Half the home-indicator inset, because the library pads the whole inset below the items, which sit high in the bar (Devon D30b, 2026-10-09: halfway looks centred, full centring did not).
          paddingBottom: safeAreaBottom / 2,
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
