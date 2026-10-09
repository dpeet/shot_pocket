// Shuffle as a floating action button. Icon-only because the pose grid is the content and a labelled pill would cover ~70 pt more of it;
// the glyph is the common shuffle mark, VoiceOver reads "Shuffle", and `selected` tells VoiceOver a shuffle is active.
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { StyleSheet } from 'react-native';
import { Press } from '../../ui/Press';
import { useTheme } from '../../ui/theme';

// 56 pt is the Material FAB size, comfortably over the 44 pt minimum for a button used one-handed at the screen edge.
export const SHUFFLE_FAB_SIZE = 56;

export function ShuffleFab(props: { shuffled: boolean; onPress(): void }): ReactElement {
  const { t } = useTheme();
  return (
    <Press
      testID="btn-shuffle"
      accessibilityRole="button"
      accessibilityLabel="Shuffle"
      accessibilityState={{ selected: props.shuffled }}
      onPress={props.onPress}
      feedback="gold"
      rest={t.accent}
      // Floats over the thumbnails, so it needs the L4 shadow to separate from them in both schemes.
      elevation="fab"
      style={styles.fab}>
      <SymbolView name="shuffle" tintColor={t.accentInk} size={24} />
    </Press>
  );
}

const styles = StyleSheet.create({
  fab: {
    width: SHUFFLE_FAB_SIZE,
    height: SHUFFLE_FAB_SIZE,
    borderRadius: SHUFFLE_FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
