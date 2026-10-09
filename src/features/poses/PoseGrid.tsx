// 3-column thumbnail grid from Main.dc.html: 12 gutter, 6 gap, 3:4 tiles, label strip, gold check badge on used tiles.
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { PoseView } from '../../domain/poses';
import type { PackImageSources } from '../../pack';
import { FLOATING_GAP } from '../../ui/FilterPanel';
import { radii, useTheme } from '../../ui/theme';
import { SHUFFLE_FAB_SIZE } from './ShuffleFab';
import { tileAccessibilityLabel, tileLabel } from './posesModel';

const GUTTER = 12;
const GAP = 6;
const COLUMNS = 3;
const BADGE = 24;
// The strip sits over a photo, so it stays dark and its text stays light in both schemes.
const STRIP_BG = 'rgba(11,11,11,0.72)';
const STRIP_TEXT = '#F2F0EA';

export function PoseGrid(props: { poses: PoseView[]; images: PackImageSources; onOpen(id: string): void }): ReactElement {
  const { t } = useTheme();
  const { width } = useWindowDimensions();
  const tileWidth = Math.floor((width - GUTTER * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  return (
    <FlatList
      testID="pose-grid"
      data={props.poses}
      numColumns={COLUMNS}
      keyExtractor={(pose) => pose.id}
      contentContainerStyle={styles.content}
      columnWrapperStyle={styles.row}
      initialNumToRender={18}
      renderItem={({ item, index }) => (
        <Pressable
          testID={`pose-tile-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={tileAccessibilityLabel(index + 1, item)}
          onPress={() => props.onOpen(item.id)}
          style={[
            styles.tile,
            { width: tileWidth, backgroundColor: item.used ? t.surface : t.raised, opacity: item.used ? 0.45 : 1 },
          ]}>
          <Image
            source={props.images[item.id]?.thumb}
            contentFit="cover"
            transition={0}
            style={StyleSheet.absoluteFill}
            accessibilityIgnoresInvertColors
          />
          <Text numberOfLines={1} style={styles.strip}>
            {tileLabel(item.tag)}
          </Text>
          {item.used ? (
            <View style={[styles.badge, { backgroundColor: t.accent }]}>
              <SymbolView name="checkmark" tintColor={t.accentInk} size={14} weight="bold" />
            </View>
          ) : null}
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  // The shuffle button floats over the bottom of the grid (it rides the filter panel's top edge), so the last row needs room to scroll above it.
  content: { paddingHorizontal: GUTTER, paddingBottom: SHUFFLE_FAB_SIZE + FLOATING_GAP, gap: GAP },
  row: { gap: GAP },
  tile: { aspectRatio: 3 / 4, borderRadius: radii.tile, overflow: 'hidden', justifyContent: 'flex-end' },
  strip: { paddingVertical: 6, paddingHorizontal: 7, fontSize: 11, lineHeight: 14, color: STRIP_TEXT, backgroundColor: STRIP_BG },
  badge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
