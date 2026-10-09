// One grid tile's look (Main.dc.html): 3:4 photo, label strip, gold check badge when used. Shared by the FlatList PoseGrid and the SortablePoseGrid, which each wrap it in their own touch handler.
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { PoseView } from '../../domain/poses';
import { radii, useTheme } from '../../ui/theme';
import { tileLabel } from './posesModel';

export const GRID_GUTTER = 12;
export const GRID_GAP = 6;
export const GRID_COLUMNS = 3;
export const tileWidthFor = (windowWidth: number): number => Math.floor((windowWidth - GRID_GUTTER * 2 - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
const BADGE = 24;
// The strip sits over a photo, so it stays dark and its text stays light in both schemes.
const STRIP_BG = 'rgba(11,11,11,0.72)';
const STRIP_TEXT = '#F2F0EA';

export function PoseTile(props: { pose: PoseView; source: number | undefined; tileWidth: number }): ReactElement {
  const { t } = useTheme();
  const { pose, source, tileWidth } = props;
  return (
    <View style={[styles.tile, { width: tileWidth, backgroundColor: pose.used ? t.surface : t.raised, opacity: pose.used ? 0.45 : 1 }]}>
      <Image source={source} contentFit="cover" transition={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      <Text numberOfLines={1} style={styles.strip}>
        {tileLabel(pose.tag)}
      </Text>
      {pose.used ? (
        <View style={[styles.badge, { backgroundColor: t.accent }]}>
          <SymbolView name="checkmark" tintColor={t.accentInk} size={14} weight="bold" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
