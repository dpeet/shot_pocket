import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// moves to src/ui/theme.ts (P9)
const GROUND = '#0B0B0B';
const TITLE = '#F2F0EA';
const MUTED = '#ABA69C';

export default function ChecklistScreen() {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <Text style={styles.title}>Checklist</Text>
      <Text style={styles.subline}>Scaffold · built in P8</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: GROUND, paddingHorizontal: 20 },
  title: { color: TITLE, fontSize: 34, fontWeight: '700' },
  subline: { color: MUTED, fontSize: 15, marginTop: 8 },
});
