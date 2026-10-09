// 3-column thumbnail grid: 16 gutter, 8 gap, 3:4 tiles with a moment caption (hidden under a moment filter), gold check badge on used tiles. The tile look is PoseTile.
import type { ReactElement } from 'react';
import { FlatList, StyleSheet, useWindowDimensions } from 'react-native';
import type { PoseView } from '../../domain/poses';
import type { PackImageSources } from '../../pack';
import { FLOATING_GAP } from '../../ui/FilterPanel';
import { GRID_COLUMNS, GRID_GAP, GRID_GUTTER, PoseTile, PressableTile, tileWidthFor } from './PoseTile';
import { SHUFFLE_FAB_SIZE } from './ShuffleFab';
import { tileAccessibilityLabel } from './posesModel';

export function PoseGrid(props: { poses: PoseView[]; images: PackImageSources; showCaptions: boolean; onOpen(id: string): void }): ReactElement {
  const { width } = useWindowDimensions();
  const tileWidth = tileWidthFor(width);
  return (
    <FlatList
      testID="pose-grid"
      data={props.poses}
      numColumns={GRID_COLUMNS}
      keyExtractor={(pose) => pose.id}
      contentContainerStyle={styles.content}
      columnWrapperStyle={styles.row}
      initialNumToRender={18}
      renderItem={({ item, index }) => (
        <PressableTile testID={`pose-tile-${item.id}`} accessibilityLabel={tileAccessibilityLabel(index + 1, item)} onPress={() => props.onOpen(item.id)}>
          {(press) => <PoseTile pose={item} source={props.images[item.id]?.thumb} tileWidth={tileWidth} press={press} showCaption={props.showCaptions} />}
        </PressableTile>
      )}
    />
  );
}

const styles = StyleSheet.create({
  // The shuffle button floats over the bottom of the grid (it rides the filter panel's top edge), so the last row needs room to scroll above it.
  content: { paddingHorizontal: GRID_GUTTER, paddingBottom: SHUFFLE_FAB_SIZE + FLOATING_GAP, gap: GRID_GAP },
  row: { gap: GRID_GAP },
});
