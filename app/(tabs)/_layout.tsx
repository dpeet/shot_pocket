import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';

// moves to src/ui/theme.ts (P9)
const BAR = '#161616';
const HAIRLINE = '#2A2A2A';
const ACTIVE = '#D9B95B';
const INACTIVE = '#ABA69C';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: ACTIVE,
        tabBarInactiveTintColor: INACTIVE,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: {
          backgroundColor: BAR,
          borderTopColor: HAIRLINE,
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
