// Shuffle as a floating action button. Icon-only because the pose grid is the content and a labelled pill would cover ~70 pt more of it;
// the glyph is the common shuffle mark, VoiceOver reads "Shuffle", and the count line already says "shuffled" while a shuffle is active.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useTheme } from '../../ui/theme';

// 56 pt is the Material FAB size, comfortably over the 44 pt minimum for a button used one-handed at the screen edge.
export const SHUFFLE_FAB_SIZE = 56;

export function ShuffleFab(props: { shuffled: boolean; onPress(): void }): ReactElement {
  const { t } = useTheme();
  return (
    <Pressable
      testID="btn-shuffle"
      accessibilityRole="button"
      accessibilityLabel="Shuffle"
      accessibilityState={{ selected: props.shuffled }}
      onPress={props.onPress}
      style={({ pressed }) => [styles.fab, { backgroundColor: t.accent, opacity: pressed ? 0.85 : 1 }]}>
      <SymbolView name="shuffle" tintColor={t.accentInk} size={24} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fab: {
    width: SHUFFLE_FAB_SIZE,
    height: SHUFFLE_FAB_SIZE,
    borderRadius: SHUFFLE_FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    // Floats over the thumbnails, so it needs a shadow to separate from them in both schemes.
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
});
