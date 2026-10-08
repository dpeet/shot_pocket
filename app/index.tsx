import { Redirect } from 'expo-router';

// Because only app/(tabs)/poses.tsx exists, '/' would be unmatched at launch.
// P9 may later read `ui.tab` here to restore the last tab.
export default function Index() {
  return <Redirect href="/poses" />;
}
